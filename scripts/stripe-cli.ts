// Local test harness only. Stripe authenticates the CLI profile. No credentials
// are exported from the CLI to the app, argv, the browser or this repository.
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import Stripe from "stripe";
import { starterCents, proCents } from "../src/recording-limits.ts";

export const binary = resolve(".tools/stripe");
// The existing Stripe test profile and price lookup key predate the VODLoot name.
export const profile = ["--project-name", "firstcut", "--color", "off"];
export const cliEnv = {
	HOME: process.env.HOME,
	PATH: "/usr/bin:/bin",
	LANG: "en_US.UTF-8",
};
const execute = promisify(execFile);
async function cli(args: string[]) {
	try {
		const result = await execute(binary, [...args, ...profile], {
			timeout: 25000,
			env: cliEnv,
			maxBuffer: 2 * 1024 ** 2,
		});
		return JSON.parse(result.stdout);
	} catch {
		throw Error(
			"Stripe CLI request failed. Check sandbox sign-in and permissions.",
		);
	}
}
export function checkProfile(identity: {
	authorized?: boolean;
	mode?: string;
	account_id?: string;
}) {
	if (
		identity.authorized !== true ||
		identity.mode !== "test" ||
		!/^acct_[a-zA-Z0-9]+$/.test(identity.account_id ?? "")
	)
		throw Error(
			"Approve the firstcut Stripe CLI profile for the First Cut sandbox only.",
		);
	return identity.account_id;
}

const appPaths = [
	/^GET \/v1\/(prices|invoice_payments)$/,
	/^GET \/v1\/(prices\/price_|charges\/ch_|subscriptions\/sub_|checkout\/sessions\/cs_test_|payment_intents\/pi_)[A-Za-z0-9]+$/,
	/^POST \/v1\/(checkout\/sessions|subscriptions\/sub_[A-Za-z0-9]+)$/,
];
const clockPaths = [
	/^GET \/v1\/(tax\/settings|test_helpers\/test_clocks\/clock_[A-Za-z0-9]+)$/,
	/^POST \/v1\/(test_helpers\/test_clocks(\/clock_[A-Za-z0-9]+\/advance)?|customers|payment_methods\/pm_card_(visa|chargeCustomerFail)\/attach|subscriptions|invoices\/in_[A-Za-z0-9]+\/pay)$/,
	/^DELETE \/v1\/test_helpers\/test_clocks\/clock_[A-Za-z0-9]+$/,
];
export function cliArguments(
	input: string,
	init: RequestInit,
	scope: "app" | "clock" | "probe" | "checkout",
) {
	const target = new URL(input);
	const method = init.method ?? "GET";
	const path = `${method} ${target.pathname}`;
	if (
		target.origin !== "https://api.stripe.com" ||
		target.username ||
		target.password ||
		target.hash ||
		!(
			appPaths.some((rule) => rule.test(path)) ||
			(scope === "clock" && clockPaths.some((rule) => rule.test(path))) ||
			(scope === "checkout" &&
				/^(POST \/v1\/refunds|DELETE \/v1\/subscriptions\/sub_[A-Za-z0-9]+)$/.test(
					path,
				)) ||
			((scope === "probe" || scope === "checkout" || scope === "app") &&
				/^POST \/v1\/checkout\/sessions\/cs_test_[A-Za-z0-9]+\/expire$/.test(
					path,
				))
		)
	)
		throw Error("Unsupported Stripe sandbox request.");
	const headers = new Headers(init.headers);
	const args = [
		method.toLowerCase(),
		target.pathname,
		"--confirm",
		"--stripe-version",
		headers.get("stripe-version") ?? Stripe.API_VERSION,
	];
	const key = headers.get("idempotency-key");
	if (key) args.push("--idempotency", key);
	// Carry only structured fields from the SDK, never its auth headers.
	for (const fields of [
		target.searchParams,
		new URLSearchParams(String(init.body ?? "")),
	])
		for (const [name, value] of fields) {
			if (!/^[a-z_0-9[\]]+$/i.test(name) || /[\r\n\0]/.test(value))
				throw Error("Invalid sandbox field.");
			args.push("-d", `${name}=${value}`);
		}
	return args;
}
export async function sandboxClient(
	scope: "app" | "clock" | "probe" | "checkout",
) {
	const identify = async () =>
		checkProfile(await cli(["whoami", "--format", "json"]));
	const selected = await identify();
	const transport: typeof fetch = async (input, init = {}) => {
		const args = cliArguments(String(input), init, scope);
		if ((await identify()) !== selected)
			throw Error("Sandbox profile changed.");
		const data = await cli(args);
		if (data.livemode === true || data.error)
			throw Error("Unexpected Stripe response.");
		return Response.json(data);
	};
	const stripe = new Stripe("", {
		authenticator: async () => {},
		maxNetworkRetries: 0,
		telemetry: false,
		httpClient: Stripe.createFetchHttpClient(transport),
	});
	const starterKey = "firstcut_starter_usd_monthly_v1";
	const proKey = "vodloot_pro_usd_monthly_v1";
	const prices = await stripe.prices.list({
		lookup_keys: [starterKey, proKey],
		active: true,
		limit: 3,
	});
	const price = prices.data.find((p) => p.lookup_key === starterKey);
	const proPrice = prices.data.find((p) => p.lookup_key === proKey);
	function valid(p: Stripe.Price, cents: number) {
		return (
			p.active &&
			p.livemode === false &&
			p.currency === "usd" &&
			p.unit_amount === cents &&
			p.tax_behavior === "exclusive" &&
			p.recurring?.interval === "month" &&
			p.recurring.interval_count === 1
		);
	}
	if (
		prices.has_more ||
		prices.data.length !== (proPrice ? 2 : 1) ||
		!price ||
		!valid(price, starterCents) ||
		(proPrice && !valid(proPrice, proCents)) ||
		(process.env.FIRSTCUT_STRIPE_PRICE_ID &&
			process.env.FIRSTCUT_STRIPE_PRICE_ID !== price.id) ||
		(process.env.FIRSTCUT_STRIPE_PRO_PRICE_ID &&
			process.env.FIRSTCUT_STRIPE_PRO_PRICE_ID !== proPrice?.id)
	)
		throw Error("This sandbox does not have the expected subscription prices.");
	return { stripe, price: price.id, proPrice: proPrice?.id };
}
