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
		"DROP TABLE subscriptions; DROP TABLE billing_events; PRAGMA user_version=4; INSERT INTO users VALUES('test','test@example.invalid','x','y');INSERT INTO usage VALUES('test','2026-11',321);",
	);
	const api = createAccounts(dir);
	try {
		assert.equal(api.billing.maxSeconds("test"), 7200);
		assert.equal(db.prepare("SELECT seconds FROM usage").get()?.seconds, 321);
		assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 5);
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
