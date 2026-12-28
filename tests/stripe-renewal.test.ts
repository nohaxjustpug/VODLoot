import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { rehearseRenewal } from "../scripts/stripe-renewal.ts";

const env = {
	FIRSTCUT_BILLING: "stripe-test",
	FIRSTCUT_STRIPE_PRICE_ID: "price_fixture",
	FIRSTCUT_STRIPE_DRILL_KEY: `rk_test_${randomBytes(12).toString("hex")}`,
};
type Failure =
	| "live"
	| "wrong-tax"
	| "clock"
	| "mismatch"
	| "unauthorized"
	| "cleanup"
	| "auto-retry";
function fixture(failure?: Failure) {
	const calls: string[] = [];
	const clock = "clock_fixture";
	const customer = "cus_fixture";
	const sub = "sub_fixture";
	const until = Math.floor(Date.now() / 1000) + 30 * 86400;
	let now = 0;
	let recovered = false;
	let selected = "";
	function record() {
		const renewed = now >= until;
		const failed = renewed && !recovered;
		return {
			id: sub,
			customer,
			test_clock: clock,
			status: failed ? "past_due" : "active",
			default_payment_method: selected,
			items: {
				data: [
					{
						price: { id: env.FIRSTCUT_STRIPE_PRICE_ID },
						current_period_end: renewed ? until + 30 * 86400 : until,
						current_period_start: renewed ? until : now,
					},
				],
			},
			latest_invoice: {
				livemode: false,
				id: renewed ? "in_renewal" : "in_initial",
				customer: failure === "mismatch" && renewed ? "cus_other" : customer,
				test_clock: clock,
				parent: { subscription_details: { subscription: sub } },
				billing_reason: renewed ? "subscription_cycle" : "subscription_create",
				currency: "usd",
				automatic_tax: { enabled: true, status: "complete" },
				total_excluding_tax: 1499,
				total: 1600,
				amount_paid: failed ? 0 : 1600,
				amount_remaining: failed ? 1600 : 0,
				attempt_count: 1,
				status: failed ? "open" : "paid",
			},
		};
	}
	const transport: typeof fetch = async (input, init) => {
		const url = new URL(String(input));
		assert.equal(url.origin, "https://api.stripe.com");
		const fields = new URLSearchParams(String(init?.body ?? ""));
		const path = `${init?.method} ${url.pathname}`;
		calls.push(path);
		const response = (body: object) =>
			Response.json({ livemode: false, ...body });
		switch (path) {
			case "GET /v1/prices/price_fixture":
				return response({
					livemode: failure === "live",
					id: env.FIRSTCUT_STRIPE_PRICE_ID,
					active: true,
					currency: "usd",
					tax_behavior: failure === "wrong-tax" ? "inclusive" : "exclusive",
					unit_amount: 1499,
					type: "recurring",
					billing_scheme: "per_unit",
					recurring: {
						interval: "month",
						interval_count: 1,
						usage_type: "licensed",
					},
				});
			case "GET /v1/tax/settings":
				return response({ status: "active" });
			case "POST /v1/test_helpers/test_clocks":
				now = Number(fields.get("frozen_time"));
				return response({
					id: clock,
					name: fields.get("name"),
					status: "ready",
				});
			case "POST /v1/customers":
				assert.equal(fields.get("test_clock"), clock);
				assert.equal(fields.has("email"), false);
				if (failure === "unauthorized")
					return Response.json(
						{
							error: {
								type: "invalid_request_error",
								message: env.FIRSTCUT_STRIPE_DRILL_KEY,
							},
						},
						{ status: 403 },
					);
				return response({ id: customer, test_clock: clock });
			case "POST /v1/payment_methods/pm_card_visa/attach":
			case "POST /v1/payment_methods/pm_card_chargeCustomerFail/attach":
				assert.equal(fields.get("customer"), customer);
				return response({
					id: path.includes("chargeCustomerFail") ? "pm_bad" : "pm_good",
					customer,
					type: "card",
				});
			case "POST /v1/subscriptions":
				assert.equal(fields.get("customer"), customer);
				assert.equal(
					fields.get("items[0][price]"),
					env.FIRSTCUT_STRIPE_PRICE_ID,
				);
				assert.equal(fields.get("automatic_tax[enabled]"), "true");
				assert.equal(fields.get("default_payment_method"), "pm_good");
				return response(record());
			case "POST /v1/subscriptions/sub_fixture":
				selected = fields.get("default_payment_method") ?? "";
				if (failure === "auto-retry" && selected === "pm_good")
					recovered = true;
				return response(record());
			case "POST /v1/test_helpers/test_clocks/clock_fixture/advance":
				assert.equal(selected, "pm_bad");
				now = Number(fields.get("frozen_time"));
				return response({ id: clock, status: "advancing" });
			case "GET /v1/test_helpers/test_clocks/clock_fixture":
				return response({
					id: clock,
					frozen_time: now,
					status: failure === "clock" ? "internal_failure" : "ready",
				});
			case "GET /v1/subscriptions/sub_fixture":
				assert.equal(now, until + 7200);
				return response(record());
			case "POST /v1/invoices/in_renewal/pay":
				assert.equal(selected, "pm_good");
				assert.equal(fields.get("payment_method"), "pm_good");
				recovered = true;
				return response(record().latest_invoice);
			case "DELETE /v1/test_helpers/test_clocks/clock_fixture":
				return response({ id: clock, deleted: failure !== "cleanup" });
			default:
				throw Error("Unexpected drill request");
		}
	};
	return { calls, run: () => rehearseRenewal(env, transport) };
}

test("only a separate restricted test key can start a clock drill", async () => {
	let contacted = false;
	for (const overrides of [
		{ FIRSTCUT_BILLING: "local" },
		{ FIRSTCUT_STRIPE_DRILL_KEY: "rk_live_invalid" },
		{ FIRSTCUT_STRIPE_DRILL_KEY: "sk_test_invalid" },
		{ FIRSTCUT_STRIPE_SECRET_KEY: env.FIRSTCUT_STRIPE_DRILL_KEY },
		{ FIRSTCUT_STRIPE_PRICE_ID: "" },
	]) {
		await assert.rejects(
			rehearseRenewal({ ...env, ...overrides }, async () => {
				contacted = true;
				throw Error();
			}),
			/restricted/,
		);
	}
	assert.equal(contacted, false);
	for (const mode of ["live", "wrong-tax"] as const) {
		const { calls, run } = fixture(mode);
		await assert.rejects(run(), /price verification/);
		assert.deepEqual(calls, ["GET /v1/prices/price_fixture"]);
	}
});
test("clock drill observes payment failure, retries only the same unpaid invoice and deletes its isolated clock", async () => {
	for (const mode of [undefined, "auto-retry"] as const) {
		const { calls, run } = fixture(mode);
		assert.deepEqual(await run(), {
			initial: "paid",
			renewal: "past_due",
			retry: "active",
		});
		assert.equal(
			calls.filter((path) => path.endsWith("/pay")).length,
			mode ? 0 : 1,
		);
		assert.equal(
			calls.at(-1),
			"DELETE /v1/test_helpers/test_clocks/clock_fixture",
		);
	}
});
test("clock errors, foreign invoices, failed cleanup and sensitive provider errors fail closed", async () => {
	for (const mode of [
		"clock",
		"mismatch",
		"cleanup",
		"unauthorized",
	] as const) {
		const { calls, run } = fixture(mode);
		await assert.rejects(run(), (error: Error) => {
			assert.doesNotMatch(error.message, /rk_test/);
			assert.match(
				error.message,
				mode === "cleanup" ? /cleanup unconfirmed/ : /drill stopped/,
			);
			return true;
		});
		if (mode !== "cleanup")
			assert.ok(!calls.some((path) => path.endsWith("/pay")));
		assert.equal(
			calls.at(-1),
			"DELETE /v1/test_helpers/test_clocks/clock_fixture",
		);
	}
});
