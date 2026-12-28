// Run as a standalone process after build and speech setup. Only the client
// below can use real fetch, and only to the ephemeral loopback HTTPS host.
// The Stripe SDK still serializes requests and verifies raw webhook bytes.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import Stripe from "stripe";
import { createAccounts } from "../server/accounts.ts";
import { generateBackupKey } from "../server/backup-envelope.ts";
import { startHost } from "../server/host.ts";
import {
	backupWorkspace,
	restoreWorkspace,
} from "../server/workspace-backup.ts";
import { testTls } from "./test-tls.mjs";

const localFetch = globalThis.fetch;
const secret = `whsec_${randomBytes(16).toString("hex")}`;
const pro = process.argv[2] === "pro";
const tier = pro ? "pro" : "starter";
const cents = pro ? 2999 : 1499;
const price = {
	id: pro ? "price_proFixture" : "price_fixture",
	livemode: false,
	active: true,
	currency: "usd",
	unit_amount: cents,
	tax_behavior: "exclusive",
	type: "recurring",
	billing_scheme: "per_unit",
	recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
};
const checkout = {
	object: "checkout.session",
	id: "cs_test_fixture",
	mode: "subscription",
	url: "https://checkout.stripe.com/c/pay/cs_test_fixture",
	status: "open",
	payment_status: "unpaid",
	customer: null,
	subscription: null,
	livemode: false,
};
const customer = "cus_fixture",
	subscription = "sub_fixture";
const period = {
	start: Math.floor(Date.now() / 1000) - 1,
	end: Math.floor(Date.now() / 1000) + 30 * 86400,
};
const invoice = {
	lines: {
		has_more: false,
		data: [
			{
				period,
				amount: cents,
				parent: {
					subscription_item_details: {
						subscription_item: "si_test",
						proration: false,
					},
				},
				pricing: { price_details: { price: price.id } },
			},
		],
	},
	object: "invoice",
	id: "in_first",
	customer,
	livemode: false,
	automatic_tax: { enabled: true, status: "complete" },
	total_excluding_tax: cents,
	total: cents,
	parent: { subscription_details: { subscription } },
	status: "open",
	currency: "usd",
	amount_paid: 0,
	amount_remaining: cents,
};
const item = {
	id: "si_test",
	current_period_start: period.start,
	price,
	quantity: 1,
	current_period_end: period.end,
};
const sub = {
	object: "subscription",
	id: subscription,
	customer,
	livemode: false,
	items: { has_more: false, data: [item] },
	latest_invoice: invoice,
	status: "incomplete",
	cancel_at_period_end: false,
};
const charge = {
	object: "charge",
	id: "ch_first",
	payment_intent: "pi_first",
	customer,
	livemode: false,
	currency: "usd",
	paid: true,
	amount: cents,
	amount_captured: cents,
	refunded: false,
	disputed: false,
	amount_refunded: 0,
};
let requests = 0,
	creations = 0;
const changes = new Set();
async function simulateStripe(input, init) {
	requests++;
	const target = new URL(String(input));
	assert.equal(target.origin, "https://api.stripe.com");
	const params = init.body
		? new URLSearchParams(String(init.body))
		: target.searchParams;
	const key = new Headers(init.headers).get("idempotency-key");
	switch (`${init.method} ${target.pathname}`) {
		case `GET /v1/prices/${price.id}`:
			return Response.json(price);
		case "POST /v1/checkout/sessions": {
			creations++;
			assert.equal(params.get("managed_payments[enabled]"), "false");
			assert.equal(params.get("automatic_tax[enabled]"), "true");
			const owner = params.get("metadata[owner]");
			const attempt = params.get("metadata[attempt]");
			assert.ok(owner && attempt);
			assert.equal(key, `firstcut-checkout-${attempt}`);
			assert.equal(params.get("line_items[0][price]"), price.id);
			checkout.client_reference_id = params.get("client_reference_id");
			checkout.metadata = { owner, attempt };
			sub.metadata = {
				owner: params.get("subscription_data[metadata][owner]"),
				attempt: params.get("subscription_data[metadata][attempt]"),
			};
			return Response.json(checkout);
		}
		case `GET /v1/checkout/sessions/${checkout.id}`:
			return Response.json(checkout);
		case `POST /v1/subscriptions/${subscription}`:
			assert.match(key, /^firstcut-cancel-/);
			assert.ok(!changes.has(key));
			changes.add(key);
			sub.cancel_at_period_end = params.get("cancel_at_period_end") === "true";
			return Response.json(sub);
		case `GET /v1/subscriptions/${subscription}`:
			return Response.json(sub);
		case "GET /v1/invoice_payments":
			assert.equal(params.get("invoice"), invoice.id);
			return Response.json({
				object: "list",
				has_more: false,
				data: [
					{
						invoice: invoice.id,
						livemode: false,
						currency: "usd",
						amount_paid: cents,
						status: "paid",
						payment: {
							type: "payment_intent",
							payment_intent: charge.payment_intent,
						},
					},
				],
			});
		case `GET /v1/charges/${charge.id}`:
			return Response.json(charge);
		case `GET /v1/payment_intents/${charge.payment_intent}`:
			return Response.json({
				id: charge.payment_intent,
				customer,
				livemode: false,
				status: "succeeded",
				latest_charge: charge,
			});
		default:
			throw Error("Unexpected request to simulated provider");
	}
}

const root = await mkdtemp(join(tmpdir(), "firstcut-stripe-lifecycle-"));
const directory = join(root, "private");
let server, operator;
try {
	const { cert, key } = testTls(root);
	setDefaultCACertificates([
		...getCACertificates(),
		await readFile(cert, "utf8"),
	]);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_BILLING: "stripe-test",
		FIRSTCUT_STRIPE_SECRET_KEY: `rk_test_${randomBytes(16).toString("hex")}`,
		FIRSTCUT_STRIPE_PRICE_ID: "price_fixture",
		FIRSTCUT_STRIPE_PRO_PRICE_ID: "price_proFixture",
		FIRSTCUT_STRIPE_WEBHOOK_SECRET: secret,
	});
	globalThis.fetch = simulateStripe;
	server = await startHost();
	operator = createAccounts(directory);
	let base = `https://127.0.0.1:${server.httpServer.address().port}`;
	async function request(path, headers, body, status = 200) {
		const response = await localFetch(base + path, {
			method: body ? "POST" : "GET",
			redirect: "error",
			signal: AbortSignal.timeout(15000),
			headers: { "Content-Type": "application/json", ...headers },
			body,
		});
		assert.equal(
			response.status,
			status,
			`${path} returned ${response.status}, expected ${status}`,
		);
		return response;
	}
	const billing = "/api/account/billing";
	async function register(email) {
		const password = randomUUID();
		const response = await request(
			"/api/account/register",
			{ Origin: base },
			JSON.stringify({
				email,
				password,
				code: operator.issueCode("invite", email),
			}),
		);
		const id = (await response.json()).account.id;
		const headers = {
			Origin: base,
			Cookie: response.headers.getSetCookie()[0].split(";")[0],
			"X-Firstcut-Account": id,
		};
		async function change(action, revision, status = 200, owner = id) {
			return (
				await request(
					billing,
					{ ...headers, "X-Firstcut-Account": owner },
					JSON.stringify({
						action,
						revision,
						...(pro && action === "checkout" ? { tier } : {}),
					}),
					status,
				)
			).json();
		}
		async function check(status) {
			const state = await (await request(billing, headers)).json();
			assert.equal(state.mode, "stripe-test");
			assert.equal(state.status, status);
			const paidPlan = ["active", "canceling"].includes(status);
			assert.equal(state.plan, paidPlan ? tier : "trial");
			if (paidPlan) assert.equal(state.endsAt, item.current_period_end * 1000);
			assert.doesNotMatch(
				JSON.stringify(state),
				/cs_test_|cus_fixture|sub_fixture|whsec_|[sr]k_test_/,
			);
			const { usage } = await (
				await request("/api/account/session", headers)
			).json();
			assert.equal(usage.maxSeconds, paidPlan ? (pro ? 72000 : 36000) : 7200);
			assert.equal(usage.maxRecordingMinutes, paidPlan ? 90 : 30);
			return state.revision;
		}
		async function signInAfterRestore() {
			headers.Origin = base;
			await request(billing, headers, undefined, 401);
			const response = await request(
				"/api/account/login",
				{ Origin: base },
				JSON.stringify({ email, password }),
			);
			assert.equal((await response.json()).account.id, id);
			headers.Cookie = response.headers.getSetCookie()[0].split(";")[0];
			assert.match(headers.Cookie, /^firstcut_test_session=/);
		}
		return { id, change, check, signInAfterRestore };
	}

	function event(type, object, { age = 0, live = false } = {}) {
		const payload = JSON.stringify({
			id: `evt_${randomBytes(8).toString("hex")}`,
			object: "event",
			type,
			livemode: live,
			data: { object },
		});
		const signature = Stripe.webhooks.generateTestHeaderString({
			payload,
			secret,
			timestamp: Math.floor(Date.now() / 1000) - age,
		});
		return async (status = 200, body = payload) => {
			const res = await request(
				"/api/billing/webhook",
				{ "Stripe-Signature": signature },
				body,
				status,
			);
			assert.deepEqual(await res.json(), { received: status === 200 });
		};
	}

	const first = await register("first@example.invalid"),
		other = await register("other@example.invalid");
	await request(billing, { Origin: base }, undefined, 401);
	const initial = await first.check("trial");
	const untouched = await other.check("trial");
	const pending = await first.change("checkout", initial);
	assert.equal(checkout.metadata.owner, first.id);
	assert.equal(pending.url, checkout.url);
	assert.equal(await first.check("pending"), pending.revision);
	assert.deepEqual(await first.change("checkout", pending.revision), pending);
	assert.equal(
		(await first.change("refresh", pending.revision)).status,
		"pending",
	);
	assert.equal(creations, 1);
	await first.change("checkout", initial, 409);

	Object.assign(checkout, {
		status: "complete",
		customer,
		subscription,
		url: null,
	});
	const completed = event("checkout.session.completed", checkout);
	const before = requests;
	await completed(400, "{}");
	await event("checkout.session.completed", checkout, { age: 600 })(400);
	await event("checkout.session.completed", checkout, { live: true })(400);
	assert.equal(requests, before);
	await completed();
	await first.check("pending");

	sub.status = "active";
	Object.assign(invoice, {
		status: "paid",
		amount_paid: cents,
		amount_remaining: 0,
	});
	await event("checkout.session.completed", checkout)();
	await first.check("pending");
	checkout.payment_status = "paid";
	const paid = event("checkout.session.async_payment_succeeded", checkout);
	sub.metadata.owner = other.id;
	await paid(503);
	await first.check("pending");
	sub.metadata.owner = first.id;
	await paid();
	const active = await first.check("active");
	const reads = requests;
	await paid();
	assert.equal(requests, reads);
	assert.equal(await first.check("active"), active);
	await other.change("cancel", active, 412, first.id);
	await other.change("cancel", untouched, 400);
	await first.change("cancel", active);
	const canceling = await first.check("canceling");
	await first.change("resume", active, 409);
	await first.change("resume", canceling);
	assert.equal(changes.size, 2);
	await first.check("active");

	item.current_period_end += 30 * 86400;
	period.end = item.current_period_end;
	sub.status = "past_due";
	Object.assign(invoice, {
		id: "in_renewal",
		status: "open",
		amount_paid: 0,
		amount_remaining: cents,
	});
	const delayed = event("invoice.payment_failed", invoice);
	await event("invoice.payment_failed", invoice)();
	await first.check("past_due");
	sub.status = "active";
	Object.assign(invoice, {
		status: "paid",
		amount_paid: cents,
		amount_remaining: 0,
	});
	Object.assign(charge, { id: "ch_renewal", payment_intent: "pi_renewal" });
	await event("invoice.paid", invoice)();
	const renewed = await first.check("active");
	await delayed();
	assert.equal(await first.check("active"), renewed);
	// A fresh restore must withhold paid access, reject old sessions and
	// reconcile the current provider record even if its events were already seen.
	const restored = join(root, "restored");
	const archive = join(root, "archives", "point.fcb");
	for (const name of ["keys", "archives"])
		await mkdir(join(root, name), { mode: 0o700 });
	process.env.FIRSTCUT_BACKUP_KEY_FILE = join(root, "keys", "workspace.key");
	generateBackupKey(process.cwd(), [directory]);
	await backupWorkspace(process.cwd(), directory, archive);
	await restoreWorkspace(process.cwd(), archive, restored, directory, {
		legacy: false,
	});
	operator.close();
	operator = undefined;
	await server.close();
	server = undefined;
	process.env.FIRSTCUT_ACCOUNT_DIR = restored;
	server = await startHost();
	base = `https://127.0.0.1:${server.httpServer.address().port}`;
	await first.signInAfterRestore();
	await other.signInAfterRestore();
	const suspended = await first.check("pending");
	assert.ok(suspended > renewed);
	sub.status = "past_due";
	await first.change("refresh", suspended);
	const overdue = await first.check("past_due");
	sub.status = "active";
	await first.change("refresh", overdue);
	await first.check("active");
	assert.equal(creations, 1);
	const dispute = { object: "dispute", id: "dp_example", charge: charge.id };
	charge.disputed = true;
	await event("charge.dispute.created", dispute)();
	await first.check("past_due");
	charge.disputed = false;
	await event("charge.dispute.closed", dispute)();
	await first.check("active");
	charge.amount_refunded = 400;
	await event("charge.refunded", charge)();
	await first.check("active");
	charge.amount_refunded = cents;
	charge.refunded = true;
	await event("charge.refunded", charge)();
	await first.check("refunded");
	sub.status = "canceled";
	await event("customer.subscription.deleted", sub)();
	await first.check("canceled");
	await paid();
	await first.check("canceled");
	assert.equal(await other.check("trial"), untouched);
	console.log(
		`PASS offline Stripe ${tier} HTTPS rehearsal with simulated checkout, signed delivery, retry, replay, cancel/resume, failed renewal, encrypted restore, reconciliation, refund, downgrade and account isolation. No Stripe connection.`,
	);
} finally {
	globalThis.fetch = localFetch;
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
