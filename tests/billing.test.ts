import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { createAccounts } from "../server/accounts.ts";
import { billingStore } from "../server/billing.ts";
import type { StripeState } from "../server/stripe-test.ts";

const origin = "https://localhost:44174";
const allow = () => {};
function fixture(t: TestContext) {
	const dir = mkdtempSync(join(tmpdir(), "firstcut-plans-"));
	let time = Date.UTC(2026, 0, 31, 10);
	const before = process.env.FIRSTCUT_BILLING;
	process.env.FIRSTCUT_BILLING = "local";
	const api = createAccounts(dir, () => time);
	if (before === undefined) delete process.env.FIRSTCUT_BILLING;
	else process.env.FIRSTCUT_BILLING = before;
	const db = new DatabaseSync(join(dir, "accounts.sqlite"));
	const user = randomUUID();
	db.prepare("INSERT INTO users VALUES(?,?,?,?)").run(
		user,
		"plan@example.invalid",
		"fixture",
		"test",
	);
	const transaction = <T>(fn: () => T) => {
		db.exec("BEGIN IMMEDIATE");
		try {
			const result = fn();
			db.exec("COMMIT");
			return result;
		} catch (e) {
			db.exec("ROLLBACK");
			throw e;
		}
	};
	t.after(() => {
		api.close();
		db.close();
		rmSync(dir, { force: true, recursive: true });
	});
	return {
		api,
		db,
		user,
		transaction,
		now: () => time,
		advance: (days: number) => {
			time += days * 86400000;
		},
	};
}
test("local plan enforces actual queue reservations, expiry and calendar boundaries", async (t) => {
	const { api, user, advance } = fixture(t);
	const change = (action: string, revision: number) =>
		api.billing.change(user, { action, revision }, origin, allow);
	const job = api.beginTranscription(user, randomUUID());
	assert.throws(() => job.reserve(1801), /limit/);
	await assert.rejects(change("decline", 0), /declined/);
	await assert.rejects(
		api.billing.change(
			user,
			{ action: "checkout", revision: 0, price: 0 },
			origin,
			allow,
		),
		/unavailable/,
	);
	const result = await change("checkout", 0);
	assert.equal(result.endsAt, Date.UTC(2026, 1, 28, 10));
	assert.throws(() => job.reserve(5401), /limit/);
	for (let n = 0; n < 6; n++) {
		const prior = api.beginTranscription(user, randomUUID());
		prior.reserve(5400);
		prior.finish("succeeded");
	}
	assert.throws(() => job.reserve(3601), /Monthly transcription limit/);
	job.reserve(3600);
	job.finish("succeeded");
	const cancel = await change("cancel", 1);
	assert.equal(cancel.plan, "starter");
	await assert.rejects(change("refund", 1), /changed/);
	advance(28);
	assert.equal(api.billing.view(user).plan, "trial");
	assert.equal(api.billing.view(user).status, "expired");
	const next = api.beginTranscription(user, randomUUID());
	assert.throws(() => next.reserve(1801), /limit/);
	next.reserve(1800);
	next.finish("succeeded");
});
test("refund rechecks waiting uploads, preserves a running reservation and blocks a second long job", async (t) => {
	const { api, user } = fixture(t);
	await api.billing.change(
		user,
		{ action: "checkout", revision: 0 },
		origin,
		allow,
	);
	const running = api.beginTranscription(user, randomUUID());
	running.reserve(5400);
	const pending = api.beginTranscription(user, randomUUID());
	await api.billing.change(
		user,
		{ action: "refund", revision: 1 },
		origin,
		allow,
	);
	assert.equal(running.recordingMinutes(), 90);
	running.reserve(5400);
	assert.equal(pending.recordingMinutes(), 30);
	assert.throws(
		() => pending.enqueue("Workshop", "wav", 1800.001, () => assert.fail()),
		/limit is 30/,
	);
	assert.throws(() => pending.reserve(1800.001), /limit is 30/);
	running.finish("succeeded");
	pending.reserve(1800);
	pending.finish("succeeded");
});
test("v4 accounts migrate with no paid access or usage loss", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "firstcut-upgrade-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	createAccounts(dir).close();
	const db = new DatabaseSync(join(dir, "accounts.sqlite"));
	db.exec(
		"DROP TABLE desktop_usage; DROP TABLE owner_feedback; DROP TABLE publications; DROP TABLE tester_grants; DROP TABLE tester_codes; DROP TABLE subscriptions; DROP TABLE billing_events; PRAGMA user_version=4; INSERT INTO users VALUES('test','test@example.invalid','x','y');INSERT INTO usage VALUES('test','2026-11',321);",
	);
	const api = createAccounts(dir);
	try {
		assert.equal(api.billing.maxSeconds("test"), 7200);
		assert.equal(db.prepare("SELECT seconds FROM usage").get()?.seconds, 321);
		assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 7);
	} finally {
		api.close();
		db.close();
	}
});
test("reconciles provider state, retries safely and scopes simulated and provider entitlements", async (t) => {
	const { api, db, user, now, transaction } = fixture(t);
	let reads = 0;
	let failed = false;
	const state: StripeState = {
		status: "active",
		customer: "cus_demo",
		subscription: "sub_demo",
		endsAt: now() + 86400000,
	};
	const svc = billingStore(db, transaction, now, "stripe-test", {
		checkout: async () => ({
			id: "cs_test_123",
			url: "https://checkout.stripe.com/checkout",
		}),
		event: (raw, signature) => {
			if (signature !== "valid") throw Error();
			return {
				id: raw.toString(),
				session: "cs_test_123",
				customer: "cus_demo",
			};
		},
		read: async () => {
			reads++;
			if (failed) throw Error();
			return { ...state };
		},
		setCancellation: async (_sub, cancel) => {
			state.status = cancel ? "canceling" : "active";
			// Emulate real Stripe delivery beating the button response.
			assert.equal(await webhook(cancel ? "evt_cancel" : "evt_resume"), 200);
		},
	});
	const webhook = (event: string, signature = "valid") =>
		svc.webhook(
			Object.assign(Readable.from([Buffer.from(event)]), {
				method: "POST",
				headers: { "stripe-signature": signature },
			}) as unknown as IncomingMessage,
		);
	const change = (action: string) =>
		svc.change(
			user,
			{ action, revision: svc.view(user).revision },
			origin,
			allow,
		);
	assert.equal((await change("checkout")).status, "pending");
	assert.equal(svc.maxSeconds(user), 7200);
	assert.equal(await webhook("evt_1", "invalid"), 400);
	assert.equal(await webhook("evt_1"), 200);
	assert.equal(await webhook("evt_1"), 200);
	assert.equal(reads, 1);
	assert.equal(svc.maxSeconds(user), 36000);
	assert.equal(api.billing.maxSeconds(user), 7200);
	assert.equal((await change("cancel")).status, "canceling");
	assert.equal((await change("resume")).status, "active");
	state.status = "past_due";
	failed = true;
	await assert.rejects(webhook("evt_2"));
	failed = false;
	assert.equal(await webhook("evt_2"), 200);
	assert.equal(svc.maxSeconds(user), 7200);
	state.status = "refunded";
	await webhook("evt_old");
	assert.equal(svc.view(user).status, "refunded");
	await assert.rejects(change("checkout"), /unavailable/);
	db.exec("PRAGMA foreign_keys=ON; DELETE FROM users;");
	for (const table of ["subscriptions", "billing_events"])
		assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0);
});

test("test billing rejects live mode and masks changes when off", async (t) => {
	const { db, user, now, transaction } = fixture(t);
	assert.throws(
		() => billingStore(db, transaction, now, "live"),
		/FIRSTCUT_BILLING/,
	);
	const service = billingStore(db, transaction, now, "off");
	assert.equal(service.enabled, false);
	await assert.rejects(
		service.change(user, { action: "checkout", revision: 0 }, origin, allow),
		/disabled/,
	);
	assert.equal(service.maxSeconds(user), 7200);
});

test("Pro limits depend on active access and untrusted tier fields cannot unlock tester access", async (t) => {
	const { api, user, advance } = fixture(t);
	const change = (input: Record<string, unknown>) =>
		api.billing.change(user, input, origin, allow);
	for (const tier of ["tester", "", null, true, {}, ["pro"]])
		await assert.rejects(
			change({ action: "checkout", revision: 0, tier }),
			/unavailable/,
		);
	await assert.rejects(
		change({ action: "checkout", revision: 0, tier: "pro", tester: true }),
		/unavailable/,
	);
	const active = await change({ action: "checkout", revision: 0, tier: "pro" });
	assert.equal(active.plan, "pro");
	assert.equal(api.billing.maxSeconds(user), 72000);
	assert.equal(api.billing.recordingMinutes(user), 90);
	await assert.rejects(
		change({ action: "checkout", revision: 1 }),
		/unavailable/,
	);
	await assert.rejects(
		change({ action: "cancel", revision: 1, tier: "starter" }),
		/unavailable/,
	);
	const scheduled = await change({ action: "cancel", revision: 1 });
	assert.equal(scheduled.plan, "pro");
	advance(28);
	assert.equal(api.billing.maxSeconds(user), 7200);
	assert.equal(api.billing.view(user).plan, "trial");
	const starter = await change({ action: "checkout", revision: 2 });
	assert.equal(starter.plan, "starter");
	assert.equal(api.billing.maxSeconds(user), 36000);
});

test("tester grants include Pro without checkout even when billing is disabled", async (t) => {
	const { api, user, db, transaction, now, advance } = fixture(t);
	db.prepare("INSERT INTO tester_grants(user_id) VALUES(?)").run(user);
	const disabled = billingStore(db, transaction, now, "off");
	for (const service of [disabled, api.billing]) {
		assert.equal(service.view(user).plan, "pro");
		assert.equal(service.view(user).tester, true);
		assert.equal(service.view(user).endsAt, null);
		assert.equal(service.maxSeconds(user), 72000);
		await assert.rejects(
			service.change(
				user,
				{ action: "checkout", tier: "pro", revision: 0 },
				origin,
				allow,
			),
		);
	}
	assert.equal(
		db.prepare("SELECT count(*) AS n FROM subscriptions").get()?.n,
		0,
	);
	advance(90);
	assert.equal(api.billing.view(user).plan, "pro");
	db.prepare("DELETE FROM tester_grants WHERE user_id=?").run(user);
	assert.equal(api.billing.view(user).plan, "trial");
});

test("pending checkout switch requires provider confirmation and a fresh revision, even if payment races expiration", async (t) => {
	const { db, user, now, transaction } = fixture(t);
	let outcome: "pending" | "expired" | "active" = "pending";
	let state: StripeState = {
		status: "pending",
		url: "https://checkout.stripe.com/c/pay/cs_test_first",
		customer: null,
		subscription: null,
		endsAt: null,
	};
	let attempt = "";
	let expirations = 0;
	let retry = true;
	const tiers: string[] = [];
	const svc = billingStore(db, transaction, now, "stripe-test", {
		checkout: async (owner, next, _origin, tier = "starter") => {
			assert.equal(owner, user);
			if (retry) {
				retry = false;
				attempt = next;
				throw Error("Create response lost");
			}
			if (!tiers.length) assert.equal(next, attempt);
			attempt = next;
			tiers.push(tier);
			const id = tier === "pro" ? "cs_test_second" : "cs_test_first";
			state = {
				status: "pending",
				url: `https://checkout.stripe.com/c/pay/${id}`,
				customer: null,
				subscription: null,
				endsAt: null,
			};
			assert.ok(state.url);
			return { id, url: state.url };
		},
		read: async (_, owner, checkout) => {
			assert.equal(owner, user);
			assert.equal(checkout, attempt);
			return { ...state };
		},
		expireCheckout: async (session, key) => {
			assert.equal(key, attempt);
			assert.equal(
				session,
				tiers.length === 1 ? "cs_test_first" : "cs_test_second",
			);
			expirations++;
			if (outcome === "expired") {
				state = {
					status: "expired",
					customer: null,
					subscription: null,
					endsAt: null,
				};
				return;
			}
			if (outcome === "active")
				state = {
					status: "active",
					customer: "cus_demo",
					subscription: "sub_demo",
					endsAt: now() + 86400000,
				};
			throw Error("Lost response or payment completed");
		},
		event() {
			throw Error("Unexpected event");
		},
		setCancellation: async () => {
			throw Error("Unexpected cancellation");
		},
	});
	const change = (action: string, options: Record<string, unknown> = {}) =>
		svc.change(
			user,
			{ action, revision: svc.view(user).revision, ...options },
			origin,
			allow,
		);
	await assert.rejects(change("checkout"), /unavailable/);
	await assert.rejects(change("expire"), /Refresh status/);
	assert.equal((await change("refresh")).status, "pending");
	await assert.rejects(change("checkout", { tier: "pro" }), /changed/);
	await assert.rejects(change("expire", { revision: 0 }), /changed/);
	await assert.rejects(change("expire", { tier: "pro" }), /unavailable/);
	assert.equal(expirations, 0);
	await assert.rejects(change("expire"), /not confirmed/);
	assert.equal(svc.view(user).status, "pending");
	outcome = "expired";
	assert.equal((await change("expire")).status, "expired");
	await change("checkout", { tier: "pro" });
	assert.deepEqual(tiers, ["starter", "pro"]);
	outcome = "active";
	assert.equal((await change("expire")).plan, "pro");
	assert.equal(svc.view(user).status, "active");
	await assert.rejects(change("expire"), /unavailable/);
	await assert.rejects(change("checkout"), /unavailable/);
	assert.equal(expirations, 3);
});

test("only the designated owner has complimentary Pro across billing modes, with no checkout or billing record", async (t) => {
	const { db, user, transaction, now } = fixture(t);
	let owner: string | undefined = user;
	for (const mode of ["local", "off"]) {
		owner = user;
		const plans = billingStore(
			db,
			transaction,
			now,
			mode,
			undefined,
			(id) => id === owner,
		);
		assert.equal(plans.view(user).plan, "pro");
		assert.equal(plans.view(user).tester, false);
		assert.equal(plans.maxSeconds(user), 72000);
		assert.equal(plans.recordingMinutes(user), 90);
		assert.equal(plans.view("someone-else").plan, "trial");
		await assert.rejects(
			plans.change(
				user,
				{ action: "checkout", revision: 0, tier: "pro" },
				origin,
				allow,
			),
		);
		assert.equal(db.prepare("SELECT * FROM subscriptions").get(), undefined);
		owner = undefined;
		assert.equal(plans.view(user).plan, "trial");
	}
});

test("owner designation cannot hide an unresolved Stripe checkout", (t) => {
	const { db, api, user } = fixture(t);
	db.prepare(
		"INSERT INTO subscriptions(user_id,mode,status,revision,attempt,checkout) VALUES(?,'stripe-test','pending',1,'attempt','cs_test_incomplete')",
	).run(user);
	assert.throws(
		() => api.designateOwner("plan@example.invalid"),
		/Close any test checkout/,
	);
	assert.equal(api.hasOwner(), false);
	db.exec("UPDATE subscriptions SET status='expired'");
	api.designateOwner("plan@example.invalid");
	assert.equal(api.billing.view(user).plan, "pro");
	api.revokeOwner();
	assert.equal(api.billing.view(user).plan, "trial");
});
