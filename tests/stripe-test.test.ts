import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import Stripe from "stripe";
import { stripeProvider } from "../server/stripe-test.ts";

const env = {
	FIRSTCUT_STRIPE_SECRET_KEY: `sk_test_${randomBytes(12).toString("hex")}`,
	FIRSTCUT_STRIPE_PRICE_ID: "price_fixture",
	FIRSTCUT_STRIPE_WEBHOOK_SECRET: `whsec_${randomBytes(12).toString("hex")}`,
};
const owner = "user-test",
	attempt = "attempt-test",
	customer = "cus_fixture",
	subscription = "sub_fixture";
const sessionId = "cs_test_fixture";
const url = "https://checkout.stripe.com/c/pay/cs_test_fixture";
const origin = "https://127.0.0.1:44174";
const periodEnd = Math.floor(Date.now() / 1000) + 86400;

function setup(pro = false) {
	const cents = pro ? 2999 : 1499;
	const proID = "price_proFixture";
	const price = {
		id: pro ? proID : env.FIRSTCUT_STRIPE_PRICE_ID,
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
		id: sessionId,
		payment_status: "paid",
		url,
		mode: "subscription",
		client_reference_id: owner,
		metadata: { owner, attempt },
		customer,
		subscription,
		status: "complete",
		livemode: false,
	};
	const period = { start: Math.floor(Date.now() / 1000) - 1, end: periodEnd };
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
		id: "in_fixture",
		livemode: false,
		customer,
		automatic_tax: { enabled: true, status: "complete" },
		total_excluding_tax: cents,
		total: cents,
		parent: { subscription_details: { subscription } },
		status: "paid",
		currency: "usd",
		amount_paid: cents,
		amount_remaining: 0,
	};
	const item = {
		id: "si_test",
		current_period_start: period.start,
		price,
		quantity: 1,
		current_period_end: periodEnd,
	};
	const sub = {
		id: subscription,
		livemode: false,
		customer,
		metadata: { owner, attempt },
		items: { has_more: false, data: [item] },
		latest_invoice: invoice,
		status: "active",
		cancel_at_period_end: false,
	};
	const paid = {
		invoice: invoice.id,
		livemode: false,
		currency: "usd",
		amount_paid: cents,
		status: "paid",
		payment: { type: "payment_intent", payment_intent: "pi_fixture" },
	};
	const charge = {
		id: "ch_fixture",
		payment_intent: "pi_fixture",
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
	const intent = {
		id: "pi_fixture",
		customer,
		status: "succeeded",
		latest_charge: charge,
		livemode: false,
	};
	const fixtures: Record<string, unknown> = {
		[`/v1/prices/${price.id}`]: price,
		"/v1/checkout/sessions": checkout,
		"/v1/checkout/sessions/cs_test_fixture": checkout,
		"/v1/checkout/sessions/cs_test_fixture/expire": checkout,
		"/v1/subscriptions/sub_fixture": sub,
		"/v1/invoice_payments": { object: "list", has_more: false, data: [paid] },
		"/v1/payment_intents/pi_fixture": intent,
	};
	const calls: Array<{
		path: string;
		method: string | undefined;
		params: URLSearchParams;
		key: string | null;
	}> = [];
	const provider = stripeProvider(
		pro ? { ...env, FIRSTCUT_STRIPE_PRO_PRICE_ID: proID } : env,
		async (input, init) => {
			const target = new URL(String(input));
			const path = target.pathname;
			const params = init?.body
				? new URLSearchParams(String(init.body))
				: target.searchParams;
			calls.push({
				path,
				method: init?.method,
				params,
				key: new Headers(init?.headers).get("idempotency-key"),
			});
			if (
				target.origin !== "https://api.stripe.com" ||
				!Object.hasOwn(fixtures, path)
			)
				throw Error("Unexpected fixture path");
			if (init?.method === "POST" && path === "/v1/subscriptions/sub_fixture")
				sub.cancel_at_period_end =
					params.get("cancel_at_period_end") === "true";
			return Response.json(fixtures[path]);
		},
	);
	return {
		provider,
		calls,
		checkout,
		sub,
		price,
		invoice,
		item,
		charge,
		paid,
		intent,
		read: () =>
			provider.read(sessionId, owner, attempt, pro ? "pro" : "starter"),
	};
}

test("Stripe sandbox checkout binds an idempotent attempt to the signed-in account and fixed monthly price", async () => {
	const { provider, calls } = setup();
	assert.deepEqual(await provider.checkout(owner, attempt, origin), {
		id: sessionId,
		url,
	});
	assert.equal(calls.length, 2);
	const { params, key } = calls[1];
	assert.equal(key, `firstcut-checkout-${attempt}`);
	assert.equal(params.get("managed_payments[enabled]"), "false");
	assert.equal(params.get("automatic_tax[enabled]"), "true");
	assert.equal(params.get("mode"), "subscription");
	assert.equal(params.get("branding_settings[display_name]"), "VODLoot");
	assert.match(
		params.get("integration_identifier") ?? "",
		/^firstcut_starter_[a-z]{8}$/,
	);
	await provider.checkout(owner, attempt, origin);
	assert.equal(
		calls.at(-1)?.params.get("integration_identifier"),
		params.get("integration_identifier"),
	);
	assert.equal(
		params.get("line_items[0][price]"),
		env.FIRSTCUT_STRIPE_PRICE_ID,
	);
	assert.equal(params.get("line_items[0][quantity]"), "1");
	assert.equal(params.get("client_reference_id"), owner);
	assert.equal(params.get("subscription_data[metadata][attempt]"), attempt);
	assert.equal(params.get("success_url"), `${origin}/#plans/return`);
	assert.equal(params.get("cancel_url"), `${origin}/#plans/cancel`);
});

test("Stripe rejects live keys, external return addresses, invalid prices and untrusted redirects", async () => {
	assert.throws(() =>
		stripeProvider({ ...env, FIRSTCUT_STRIPE_SECRET_KEY: "sk_live_invalid" }),
	);
	assert.throws(() =>
		stripeProvider({ ...env, FIRSTCUT_STRIPE_WEBHOOK_SECRET: "" }),
	);
	assert.throws(() =>
		stripeProvider({ ...env, FIRSTCUT_STRIPE_SECRET_KEY: "rk_live_invalid" }),
	);
	const { provider, calls, checkout, price } = setup();
	await assert.rejects(
		provider.checkout(owner, attempt, "https://example.invalid"),
	);
	assert.equal(calls.length, 0);
	price.livemode = true;
	await assert.rejects(provider.checkout(owner, attempt, origin));
	price.livemode = false;
	price.unit_amount = 1500;
	await assert.rejects(provider.checkout(owner, attempt, origin));
	assert.ok(calls.every((c) => c.method === "GET"));
	price.unit_amount = 1499;
	checkout.url = url.replace("cs_test_fixture", "cs_test_other");
	await assert.rejects(provider.checkout(owner, attempt, origin));
	checkout.url = url.replace("cs_test_fixture", "cs_live_fixture");
	await assert.rejects(provider.checkout(owner, attempt, origin));
	checkout.url = "https://example.invalid/";
	await assert.rejects(provider.checkout(owner, attempt, origin));
});

test("Stripe verifies owner, attempt, customer, subscription, current payment and cancellation", async () => {
	const { provider, calls, checkout, sub, read } = setup();
	await assert.rejects(provider.read(sessionId, "other", attempt));
	await assert.rejects(provider.read(sessionId, owner, "other"));
	checkout.status = "open";
	assert.equal((await read()).url, url);
	checkout.status = "expired";
	assert.equal((await read()).status, "expired");
	checkout.status = "complete";
	sub.customer = "other";
	await assert.rejects(read());
	sub.customer = customer;
	sub.metadata.attempt = "other";
	await assert.rejects(read());
	sub.metadata.attempt = attempt;
	assert.deepEqual(await read(), {
		customer,
		subscription,
		status: "active",
		endsAt: periodEnd * 1000,
	});
	assert.equal(
		calls.find((c) => c.path === "/v1/invoice_payments")?.params.get("invoice"),
		"in_fixture",
	);
	await provider.setCancellation(subscription, true, "unique1");
	assert.equal(calls.at(-1)?.key, "firstcut-cancel-unique1");
	assert.equal((await read()).status, "canceling");
	await provider.setCancellation(subscription, false, "unique2");
	assert.equal((await read()).status, "active");
});

test("Stripe withholds access on failed renewal, mismatched price, dispute and full refund", async () => {
	const { sub, invoice, charge, read, price, item } = setup();
	sub.status = "past_due";
	assert.equal((await read()).status, "past_due");
	sub.status = "active";
	item.current_period_end = 1;
	assert.equal((await read()).status, "past_due");
	item.current_period_end = periodEnd;
	invoice.status = "open";
	assert.equal((await read()).status, "past_due");
	invoice.status = "paid";
	price.recurring.interval = "year";
	assert.equal((await read()).status, "past_due");
	price.recurring.interval = "month";
	charge.disputed = true;
	assert.equal((await read()).status, "past_due");
	charge.disputed = false;
	charge.amount_refunded = 400;
	assert.equal((await read()).status, "active");
	charge.amount_refunded = 1499;
	assert.equal((await read()).status, "refunded");
	charge.refunded = true;
	assert.equal((await read()).status, "refunded");
	sub.status = "canceled";
	assert.equal((await read()).status, "canceled");
});

test("Stripe authenticates raw webhook bytes and rejects stale, tampered and live event fixtures", () => {
	const { provider } = setup();
	function webhook(livemode = false, age = 0) {
		const payload = JSON.stringify({
			id: "evt_fixture",
			object: "event",
			type: "checkout.session.completed",
			livemode,
			data: { object: { object: "checkout.session", id: sessionId, customer } },
		});
		const signature = Stripe.webhooks.generateTestHeaderString({
			payload,
			secret: env.FIRSTCUT_STRIPE_WEBHOOK_SECRET,
			timestamp: Math.floor(Date.now() / 1000) - age,
		});
		return [Buffer.from(payload), signature] as const;
	}
	const [body, signature] = webhook();
	assert.deepEqual(provider.event(body, signature), {
		id: "evt_fixture",
		session: sessionId,
		customer,
	});
	assert.throws(() =>
		provider.event(Buffer.concat([body, Buffer.from(" ")]), signature),
	);
	assert.throws(() => provider.event(...webhook(true)));
	assert.throws(() => provider.event(...webhook(false, 600)));
	assert.throws(() => provider.event(...webhook(false, -600)));
});

test("sandbox readiness uses only a read, rejects an inactive or live price", async () => {
	const { provider, calls, price } = setup();
	await provider.verifyOffer();
	price.active = false;
	await assert.rejects(provider.verifyOffer());
	price.active = true;
	price.livemode = true;
	await assert.rejects(provider.verifyOffer());
	assert.equal(calls.length, 3);
	assert.ok(
		calls.every(
			(c) => c.method === "GET" && c.path === "/v1/prices/price_fixture",
		),
	);
});

test("tax is additional to the exact base price and every payment must match the invoice total", async () => {
	const { read, invoice, charge, paid, price } = setup();
	invoice.total = 1600;
	invoice.amount_paid = 1600;
	assert.equal((await read()).status, "past_due");
	paid.amount_paid = 1600;
	assert.equal((await read()).status, "past_due");
	charge.amount = charge.amount_captured = 1600;
	assert.equal((await read()).status, "active");
	invoice.automatic_tax.status = "failed";
	assert.equal((await read()).status, "past_due");
	invoice.automatic_tax.status = "complete";
	invoice.total_excluding_tax = 1500;
	assert.equal((await read()).status, "past_due");
	invoice.total_excluding_tax = 1499;
	price.tax_behavior = "inclusive";
	assert.equal((await read()).status, "past_due");
});

test("moving a billing date cannot extend the term on a previous invoice", async () => {
	const { item, invoice, read } = setup();
	item.current_period_end += 120;
	assert.equal((await read()).status, "past_due");
	invoice.lines.data[0].period.end = item.current_period_end;
	assert.equal((await read()).status, "active");
	invoice.lines.data[0].parent.subscription_item_details.proration = true;
	assert.equal((await read()).status, "past_due");
});

test("an unpaid completed Checkout cannot grant access on the basis of the invoice alone", async () => {
	const { checkout, read } = setup();
	checkout.payment_status = "unpaid";
	assert.equal((await read()).status, "pending");
	checkout.payment_status = "paid";
	assert.equal((await read()).status, "active");
});

test("Pro Checkout uses the configured recurring price and verifies paid invoice and subscription against the selected tier", async () => {
	const { provider, calls, price, read, invoice, charge } = setup(true);
	await provider.checkout(owner, attempt, origin, "pro");
	assert.equal(calls[1].params.get("line_items[0][price]"), price.id);
	assert.equal((await read()).status, "active");
	assert.equal(
		(await provider.read(sessionId, owner, attempt, "starter")).status,
		"past_due",
	);
	invoice.lines.data[0].pricing.price_details.price =
		env.FIRSTCUT_STRIPE_PRICE_ID;
	assert.equal((await read()).status, "past_due");
	invoice.lines.data[0].pricing.price_details.price = price.id;
	price.unit_amount = 1499;
	assert.equal((await read()).status, "past_due");
	await assert.rejects(provider.checkout(owner, attempt, origin, "pro"));
	price.unit_amount = 2999;
	charge.amount_refunded = 2999;
	assert.equal((await read()).status, "refunded");
	const starter = setup();
	assert.equal(
		(await starter.provider.read(sessionId, owner, attempt)).status,
		"active",
	);
	await assert.rejects(
		starter.provider.checkout(owner, attempt, origin, "pro"),
	);
	assert.throws(() =>
		stripeProvider({
			...env,
			FIRSTCUT_STRIPE_PRO_PRICE_ID: env.FIRSTCUT_STRIPE_PRICE_ID,
		}),
	);
});

test("expiration targets only a test Checkout with an attempt-bound idempotency key", async () => {
	const { provider, calls } = setup();
	await assert.rejects(provider.expireCheckout("cs_live_example", attempt));
	assert.equal(calls.length, 0);
	await provider.expireCheckout(sessionId, attempt);
	assert.equal(calls[0].method, "POST");
	assert.equal(calls[0].path, "/v1/checkout/sessions/cs_test_fixture/expire");
	assert.equal(calls[0].key, `firstcut-expire-${attempt}`);
});
