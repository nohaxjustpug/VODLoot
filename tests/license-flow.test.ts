import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { TLSSocket } from "node:tls";
import Stripe from "stripe";
import { createAccounts } from "../server/accounts.ts";
import { type StripeState, stripeProvider } from "../server/stripe-test.ts";

const day = 24 * 60 * 60 * 1000;
const secret = () => randomBytes(32).toString("hex");
const password = "private fixture password";
type Auth = { cookie: string; "x-firstcut-account": string };

function fixture(t: TestContext) {
	const dir = mkdtempSync(join(tmpdir(), "vodloot-license-"));
	const { publicKey, privateKey: signingKey } = generateKeyPairSync("ed25519");
	let time = Date.now();
	const now = () => time;
	const previous = process.env.FIRSTCUT_BILLING;
	process.env.FIRSTCUT_BILLING = "stripe-test";
	// No Stripe connection. The SDK only verifies signatures on our own test events.
	const webhookKey = `whsec_${secret()}`;
	const { event } = stripeProvider(
		{
			FIRSTCUT_STRIPE_SECRET_KEY: `sk_test_${secret()}`,
			FIRSTCUT_STRIPE_PRICE_ID: "price_fixture",
			FIRSTCUT_STRIPE_WEBHOOK_SECRET: webhookKey,
		},
		async () => assert.fail("Unexpected provider request"),
	);
	const session = "cs_test_fixture";
	const state: StripeState = {
		status: "active",
		endsAt: time + 7 * day,
		customer: "cus_fixture",
		subscription: "sub_fixture",
	};
	const checkouts: string[] = [];
	const api = createAccounts(
		dir,
		now,
		{
			event,
			async checkout(_owner, _attempt, _origin, tier = "starter") {
				checkouts.push(tier);
				return {
					id: session,
					url: `https://checkout.stripe.com/c/pay/${session}`,
				};
			},
			async read() {
				return { ...state };
			},
			async setCancellation(_subscription, cancel) {
				state.status = cancel ? "canceling" : "active";
			},
		},
		{ signingKey },
	);
	t.after(() => {
		api.close();
		if (previous === undefined) delete process.env.FIRSTCUT_BILLING;
		else process.env.FIRSTCUT_BILLING = previous;
		rmSync(dir, { recursive: true, force: true });
	});
	function webhook(id: string, invalid = false) {
		const payload = JSON.stringify({
			id: `evt_${id}`,
			livemode: false,
			data: {
				object: {
					object: "checkout.session",
					id: session,
					customer: state.customer,
				},
			},
		});
		const signature = Stripe.webhooks.generateTestHeaderString({
			payload,
			secret: invalid ? secret() : webhookKey,
		});
		return api.billing.webhook(
			Object.assign(Readable.from([Buffer.from(payload)]), {
				method: "POST",
				headers: { "stripe-signature": signature },
			}) as unknown as IncomingMessage,
		);
	}
	async function request(
		path: string,
		body?: unknown,
		headers: Record<string, string> = {},
	) {
		const socket = Object.create(TLSSocket.prototype, {
			encrypted: { value: true },
			remoteAddress: { value: "127.0.0.1" },
		});
		const req = Object.assign(
			Readable.from(
				body === undefined ? [] : [Buffer.from(JSON.stringify(body))],
			),
			{
				socket,
				method: body === undefined ? "GET" : "POST",
				url: `/api/account/${path}`,
				headers: {
					host: "localhost:44174",
					origin: "https://localhost:44174",
					"content-type": "application/json",
					...headers,
				},
			},
		) as unknown as IncomingMessage;
		const out: Record<string, string> = {};
		let contents = "";
		const response = {
			statusCode: 200,
			setHeader(name: string, value: string) {
				out[name.toLowerCase()] = value;
			},
			end(value: string) {
				contents = value;
			},
		};
		await api.handle(req, response as unknown as ServerResponse);
		assert.equal(out["cache-control"], "no-store");
		return {
			status: response.statusCode,
			body: JSON.parse(contents),
			cookie: out["set-cookie"]?.split(";")[0],
		};
	}
	async function signIn(email: string, code?: string): Promise<Auth> {
		const res = await request(code ? "register" : "login", {
			email,
			password,
			code,
		});
		assert.equal(res.status, 200);
		assert.ok(res.cookie);
		return { cookie: res.cookie, "x-firstcut-account": res.body.account.id };
	}
	const account = (email = "trial@example.invalid") =>
		signIn(email, api.issueCode("invite", email));
	async function start() {
		const token = secret();
		const res = await request("device/start", { token });
		assert.equal(res.status, 200);
		assert.ok(res.body.code && res.body.expiresAt > time);
		return {
			token,
			code: res.body.code as string,
			expiresAt: res.body.expiresAt as number,
		};
	}
	const approve = (auth: Auth, code: string) =>
		request("devices", { action: "approve", code }, auth);
	const revoke = (auth: Auth, id: string) =>
		request("devices", { action: "revoke", id }, auth);
	const refresh = (token: string) => request("device/refresh", { token });
	async function link(auth: Auth) {
		const { token, code } = await start();
		const res = await approve(auth, code);
		assert.equal(res.status, 200);
		const list = await request("devices", undefined, auth);
		assert.equal(list.status, 200);
		assert.equal(list.body.devices.length, 1);
		assert.ok(!JSON.stringify(list.body).includes(token));
		return { token, id: list.body.devices[0].id as string };
	}
	async function lease(
		auth: Auth,
		device: { token: string; id: string },
		plan: string,
		source: string,
	) {
		const res = await refresh(device.token);
		assert.equal(res.status, 200);
		assert.match(res.body.license, /^[\w-]+\.[\w-]+$/);
		const [payload, signature] = res.body.license.split(".");
		assert.ok(
			verify(
				null,
				Buffer.from(payload),
				publicKey,
				Buffer.from(signature, "base64url"),
			),
		);
		const text = Buffer.from(payload, "base64url").toString();
		assert.ok(!text.includes(device.token));
		assert.ok(!text.includes("@example.invalid"));
		const claims = JSON.parse(text);
		assert.equal(claims.account, auth["x-firstcut-account"]);
		assert.equal(claims.device, device.id);
		assert.equal(claims.plan, plan);
		assert.equal(claims.source, source);
		assert.equal(claims.issuedAt, time);
		assert.ok(claims.expiresAt > time && claims.expiresAt <= time + day);
		return claims;
	}
	const checkout = (auth: Auth, tier: string) =>
		request("billing", { action: "checkout", tier, revision: 0 }, auth);
	return {
		api,
		request,
		signIn,
		account,
		link,
		lease,
		start,
		approve,
		revoke,
		refresh,
		checkout,
		webhook,
		state,
		checkouts,
		now,
		advance: (ms: number) => {
			time += ms;
		},
	};
}

function denied(res: { status: number; body: unknown }) {
	assert.ok(
		res.status >= 400 && res.status < 500,
		`expected refusal, got ${res.status}`,
	);
	assert.ok(!JSON.stringify(res.body).includes('"license":'));
}

test("only the designated owner gets owner Pro, with no Stripe checkout", async (t) => {
	const f = fixture(t);
	const email = "owner@example.invalid";
	await f.account(email);
	f.api.designateOwner(email);
	const owner = await f.signIn(email);
	const device = await f.link(owner);
	await f.lease(owner, device, "pro", "owner");
	assert.equal((await f.checkout(owner, "pro")).status, 403);
	assert.deepEqual(f.checkouts, []);
	const ordinary = await f.account();
	await f.lease(ordinary, await f.link(ordinary), "trial", "trial");
	f.api.revokeOwner();
	await f.lease(owner, device, "trial", "trial");
});

test("email-bound tester signup grants free Pro to linked Macs and revocation downgrades the next lease", async (t) => {
	const f = fixture(t);
	const email = "tester@example.invalid";
	const code = f.api.issueCode("tester", email);
	denied(
		await f.request("register", {
			email: "other@example.invalid",
			password,
			code,
		}),
	);
	const tester = await f.signIn(email, code);
	denied(await f.request("register", { email, password, code }));
	const device = await f.link(tester);
	await f.lease(tester, device, "pro", "tester");
	for (const tier of ["starter", "pro"])
		assert.equal((await f.checkout(tester, tier)).status, 403);
	assert.deepEqual(f.checkouts, []);
	assert.equal(f.api.endTest(email), true);
	await f.lease(tester, device, "trial", "trial");
});

for (const tier of ["starter", "pro"])
	test(`verified Stripe event grants ${tier}, bounds the lease and honors a later full refund`, async (t) => {
		const f = fixture(t);
		const auth = await f.account();
		const device = await f.link(auth);
		const pending = await f.checkout(auth, tier);
		assert.equal(pending.status, 200);
		assert.equal(pending.body.status, "pending");
		assert.deepEqual(f.checkouts, [tier]);
		assert.equal(await f.webhook("paid", true), 400);
		await f.lease(auth, device, "trial", "trial");
		assert.equal(await f.webhook("paid"), 200);
		await f.lease(auth, device, tier, "subscription");
		f.state.status = "canceling";
		f.state.endsAt = f.now() + 60_000;
		assert.equal(await f.webhook("canceling"), 200);
		const ending = await f.lease(auth, device, tier, "subscription");
		assert.ok(ending.expiresAt <= f.state.endsAt);
		f.advance(60_000);
		await f.lease(auth, device, "trial", "trial");
		f.state.status = "active";
		f.state.endsAt = f.now() + day;
		assert.equal(await f.webhook("renewed"), 200);
		await f.lease(auth, device, tier, "subscription");
		f.state.status = "refunded";
		f.state.endsAt = null;
		assert.equal(await f.webhook("refunded"), 200);
		assert.equal(await f.webhook("paid"), 200);
		await f.lease(auth, device, "trial", "trial");
	});

test("linking requires a session, matching account, same origin and fresh one-time code", async (t) => {
	const f = fixture(t);
	const first = await f.account();
	const second = await f.account("other@example.invalid");
	const challenge = await f.start();
	const approval = { action: "approve", code: challenge.code };
	denied(await f.refresh(challenge.token));
	denied(await f.refresh(secret()));
	denied(await f.request("devices", approval));
	denied(
		await f.request("devices", approval, {
			...first,
			origin: "https://other.example.invalid",
		}),
	);
	denied(await f.approve({ ...second, cookie: first.cookie }, challenge.code));
	assert.equal((await f.approve(first, challenge.code)).status, 200);
	denied(await f.approve(second, challenge.code));
	const { devices } = (await f.request("devices", undefined, second)).body;
	assert.deepEqual(devices, []);
	const expired = await f.start();
	f.advance(expired.expiresAt - f.now() + 1);
	denied(await f.approve(second, expired.code));
	denied(await f.refresh(expired.token));
});

test("only the account holder may revoke a device and the old token stops refreshing", async (t) => {
	const f = fixture(t);
	const first = await f.account();
	const second = await f.account("other@example.invalid");
	const device = await f.link(first);
	denied(await f.revoke(second, device.id));
	await f.lease(first, device, "trial", "trial");
	assert.equal((await f.revoke(first, device.id)).status, 200);
	denied(await f.refresh(device.token));
	const replacement = await f.link(first);
	assert.notEqual(replacement.id, device.id);
	await f.lease(first, replacement, "trial", "trial");
	denied(await f.refresh(device.token));
});
