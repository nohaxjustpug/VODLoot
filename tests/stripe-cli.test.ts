import assert from "node:assert/strict";
import { test } from "node:test";
import { checkProfile, cliArguments } from "../scripts/stripe-cli.ts";

const api = "https://api.stripe.com/v1/";

test("require authenticated test profile and reject live, missing and malformed accounts", () => {
	const valid = { mode: "test", authorized: true, account_id: "acct_test123" };
	assert.equal(checkProfile(valid), valid.account_id);
	for (const field of [
		{ mode: "live" },
		{ authorized: false },
		{ account_id: "" },
		{ account_id: "acct_" },
	])
		assert.throws(() => checkProfile({ ...valid, ...field }));
});

test("only transfer Stripe SDK data, version and idempotency through CLI arguments", () => {
	const args = cliArguments(
		`${api}checkout/sessions`,
		{
			method: "POST",
			headers: {
				Authorization: "Bearer example",
				"Idempotency-Key": "checkout-test",
				"Stripe-Version": "fixture",
			},
			body: "metadata%5Bowner%5D=one&success_url=https%3A%2F%2Flocalhost%2F%23settings",
		},
		"app",
	);
	assert.deepEqual(args, [
		"post",
		"/v1/checkout/sessions",
		"--confirm",
		"--stripe-version",
		"fixture",
		"--idempotency",
		"checkout-test",
		"-d",
		"metadata[owner]=one",
		"-d",
		"success_url=https://localhost/#settings",
	]);
	assert.equal(
		cliArguments(`${api}invoice_payments?status=paid`, {}, "app").at(-1),
		"status=paid",
	);
});

test("normal server cannot run cleanup, clocks, arbitrary endpoints or other hosts", () => {
	for (const [scope, method, path] of [
		["clock", "DELETE", "test_helpers/test_clocks/clock_example"],
		["checkout", "DELETE", "subscriptions/sub_example"],
		["checkout", "POST", "refunds"],
	] as const) {
		assert.throws(() => cliArguments(api + path, { method }, "app"));
		assert.doesNotThrow(() => cliArguments(api + path, { method }, scope));
	}
	for (const scope of ["app", "probe", "checkout"] as const) {
		assert.doesNotThrow(() =>
			cliArguments(
				`${api}checkout/sessions/cs_test_example/expire`,
				{ method: "POST" },
				scope,
			),
		);
		for (const endpoint of [
			"cs_live_example/expire",
			"cs_test_example/refund",
		]) {
			assert.throws(() =>
				cliArguments(
					`${api}checkout/sessions/${endpoint}`,
					{ method: "POST" },
					scope,
				),
			);
		}
	}
	for (const target of [
		`${api}checkout/sessions/cs_live_example`,
		`${api}customers`,
		`${api}prices?--live=true`,
		`${api}prices?field=%0a`,
		`${api.replace("stripe.com", "example.org")}prices`,
		`${api.replace("api.", "a@api.")}prices`,
	])
		assert.throws(() => cliArguments(target, {}, "app"));
});
