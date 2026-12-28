import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { TLSSocket } from "node:tls";
import { createAccounts } from "../server/accounts.ts";
import {
	checkoutOriginAllowed,
	localOrigin,
	privateOrigin,
} from "../server/local-origin.ts";
import { startHost } from "../server/host.ts";
import { sandboxProvider } from "../server/stripe-test.ts";

const host = "beta.example.invalid";
const origin = `https://${host}`;
function configure(t: TestContext, value?: string) {
	const previous = process.env.VODLOOT_PRIVATE_ORIGIN;
	function set(current?: string) {
		if (current === undefined) delete process.env.VODLOOT_PRIVATE_ORIGIN;
		else process.env.VODLOOT_PRIVATE_ORIGIN = current;
	}
	set(value);
	t.after(() => set(previous));
}

function request(name: string, address = "127.0.0.1", secure = true) {
	const socket = Object.create(secure ? TLSSocket.prototype : null, {
		encrypted: { value: true },
		remoteAddress: { value: address },
	});
	return {
		url: "/api/account/session",
		method: "GET",
		headers: {
			host: name,
			origin,
			"x-forwarded-host": host,
			"x-forwarded-proto": "https",
			"x-forwarded-for": "127.0.0.1",
		},
		socket,
	} as unknown as IncomingMessage;
}

test("private host fails closed before binding on an invalid HTTPS DNS origin", async (t) => {
	configure(t);
	for (const value of [
		"",
		"https://",
		"http://beta.example.org",
		"https://localhost",
		"https://beta.localhost",
		"https://127.0.0.1",
		"https://0x7f000001",
		"https://[::1]",
		"https://*.example.org",
		"https://-a.example.org",
		"https://a..example.org",
		"https://user@example.org",
		`${origin}:443`,
		`${origin}:8080`,
		`${origin}/`,
		`${origin}/path`,
		`${origin}?query`,
		`${origin}#fragment`,
		`${origin}.`,
		`${origin},https://second.example.org`,
	]) {
		process.env.VODLOOT_PRIVATE_ORIGIN = value;
		assert.throws(privateOrigin, /VODLOOT_PRIVATE_ORIGIN/, value);
	}
	await assert.rejects(startHost(), /VODLOOT_PRIVATE_ORIGIN/);
});

test("absent configuration keeps only the local workspace and local HTTPS returns", (t) => {
	configure(t);
	assert.equal(localOrigin(request(host)), null);
	assert.equal(checkoutOriginAllowed(origin), false);
	assert.equal(
		localOrigin(request("localhost:44175")),
		"https://localhost:44175",
	);
	assert.equal(checkoutOriginAllowed("https://127.0.0.1:44175"), true);
	assert.equal(checkoutOriginAllowed("http://127.0.0.1:44175"), false);
});

test("configured workspace accepts only its exact host over loopback TLS", (t) => {
	configure(t, origin);
	assert.equal(localOrigin(request(host)), origin);
	assert.equal(localOrigin(request(host, "192.0.2.1")), null);
	assert.equal(localOrigin(request(host, "127.0.0.1", false)), null);
	for (const name of [
		"localhost:44175",
		"127.0.0.1",
		`${host}.other.invalid`,
		`${host}:443`,
		"example.invalid",
	]) {
		assert.equal(localOrigin(request(name)), null);
		assert.equal(checkoutOriginAllowed(`https://${name}`), false);
	}
	const duplicate = request(host);
	duplicate.headersDistinct = { host: [host, "other.invalid"] };
	assert.equal(localOrigin(duplicate), null);
});

test("private account requests still enforce browser origin and method checks", async (t) => {
	configure(t, origin);
	const dir = mkdtempSync(join(tmpdir(), "vodloot-origin-"));
	const api = createAccounts(dir);
	t.after(() => {
		api.close();
		rmSync(dir, { recursive: true, force: true });
	});
	async function status(method: string, source?: string) {
		const req = request(host);
		req.method = method;
		req.headers.origin = source;
		req.headers["sec-fetch-site"] = "same-origin";
		const res = {
			statusCode: 200,
			setHeader() {},
			end() {},
		} as unknown as ServerResponse;
		await api.handle(req, res);
		return res.statusCode;
	}
	assert.equal(await status("GET", origin), 200);
	assert.equal(await status("GET"), 200);
	assert.equal(await status("GET", "https://different.example.invalid"), 403);
	assert.equal(await status("POST"), 403);
	assert.equal(await status("POST", "https://localhost:44175"), 403);
});

test("test Checkout returns to the configured private origin only", async (t) => {
	configure(t, origin);
	let calls = 0;
	const provider = sandboxProvider(
		{
			prices: {
				retrieve: async () => ({
					active: true,
					livemode: false,
					id: "price_Pro",
					currency: "usd",
					tax_behavior: "exclusive",
					unit_amount: 2999,
					billing_scheme: "per_unit",
					type: "recurring",
					recurring: {
						interval: "month",
						interval_count: 1,
						usage_type: "licensed",
					},
				}),
			},
			checkout: {
				sessions: {
					create: async (params: Record<string, unknown>) => {
						calls++;
						assert.equal(params.success_url, `${origin}/#plans/return`);
						assert.equal(params.cancel_url, `${origin}/#plans/cancel`);
						return {
							...params,
							livemode: false,
							id: "cs_test_beta",
							url: "https://checkout.stripe.com/c/pay/cs_test_beta",
						};
					},
				},
			},
		} as unknown as Parameters<typeof sandboxProvider>[0],
		"price_Starter",
		"whsec_synthetic",
		"price_Pro",
	);
	await assert.rejects(
		provider.checkout("user", "attempt", "https://127.0.0.1:44175", "pro"),
	);
	await assert.rejects(
		provider.checkout("user", "attempt", `${origin}.other.invalid`, "pro"),
	);
	await provider.checkout("user", "attempt", origin, "pro");
	assert.equal(calls, 1);
});
