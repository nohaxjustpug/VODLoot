import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { TLSSocket } from "node:tls";
import { createAccounts } from "../server/accounts.ts";
import { markOperatorConnection } from "../server/local-origin.ts";

test("a verified operator can reset only a current tester, preserving Pro and revoking sessions and devices", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "vodloot-tester-reset-"));
	const previousOrigin = process.env.VODLOOT_PRIVATE_ORIGIN;
	const previousBilling = process.env.FIRSTCUT_BILLING;
	process.env.VODLOOT_PRIVATE_ORIGIN = "https://app.vodloot.com";
	process.env.FIRSTCUT_BILLING = "off";
	let now = Date.now();
	const api = createAccounts(dir, () => now, undefined, {
		signingKey: generateKeyPairSync("ed25519").privateKey,
	});
	t.after(() => {
		api.close();
		if (previousOrigin === undefined) delete process.env.VODLOOT_PRIVATE_ORIGIN;
		else process.env.VODLOOT_PRIVATE_ORIGIN = previousOrigin;
		if (previousBilling === undefined) delete process.env.FIRSTCUT_BILLING;
		else process.env.FIRSTCUT_BILLING = previousBilling;
		rmSync(dir, { recursive: true, force: true });
	});

	// Exercise both listeners in-process, without opening a socket.
	async function request(
		path: string,
		body?: unknown,
		headers: Record<string, string> = {},
		operator = false,
	) {
		const host = operator ? "localhost:44240" : "app.vodloot.com";
		const req = Object.assign(
			Readable.from(
				body === undefined ? [] : [Buffer.from(JSON.stringify(body))],
			),
			{
				socket: Object.create(TLSSocket.prototype, {
					encrypted: { value: true },
					remoteAddress: { value: "127.0.0.1" },
				}),
				method: body === undefined ? "GET" : "POST",
				url: `/api/account/${path}`,
				headers: {
					host,
					origin: `https://${host}`,
					"content-type": "application/json",
					...headers,
				},
			},
		) as unknown as IncomingMessage;
		if (operator) markOperatorConnection(req);
		let cookie = "",
			contents = "";
		const response = {
			statusCode: 200,
			setHeader(name: string, value: string) {
				if (name.toLowerCase() === "set-cookie") cookie = value.split(";")[0];
			},
			end(value: string) {
				contents = value;
			},
		};
		await api.handle(req, response as unknown as ServerResponse);
		return { status: response.statusCode, body: JSON.parse(contents), cookie };
	}
	const owner = "owner@example.invalid";
	const tester = "tester@example.invalid";
	const ordinary = "ordinary@example.invalid";
	const pending = "pending@example.invalid";
	const password = "old synthetic password";
	const next = "replacement synthetic password";
	const register = (email: string, kind: "tester" | "invite") =>
		request(
			"register",
			{ email, password, code: api.issueCode(kind, email) },
			{},
			kind === "invite",
		);
	const reset = (code: string, email = tester, operator = false) =>
		request("recover", { email, password: next, code }, {}, operator);
	assert.equal((await register(owner, "tester")).status, 200);
	assert.equal((await register(ordinary, "invite")).status, 200);
	const signedIn = await register(tester, "tester");
	assert.equal(signedIn.status, 200);
	api.issueCode("tester", pending);
	assert.throws(() => api.recoverTester(tester), /active tester/);
	api.designateOwner(owner);
	for (const email of [ordinary, pending, owner, "unknown@example.invalid"])
		assert.throws(() => api.recoverTester(email), /active tester/);
	assert.throws(() => api.recoverOwner(tester), /designated owner/);
	assert.throws(() => api.issueCode("recover", owner), /verified owner/);
	const ownerCode = api.recoverOwner(owner);
	assert.equal(api.endTest(owner), true);
	assert.equal((await reset(ownerCode, owner)).status, 403);
	assert.equal((await reset(ownerCode, owner, true)).status, 200);

	const auth = {
		cookie: signedIn.cookie,
		"x-firstcut-account": signedIn.body.account.id,
	};
	const token = randomBytes(32).toString("hex");
	const start = await request("device/start", { token });
	assert.equal(start.status, 200);
	assert.equal(
		(
			await request(
				"devices",
				{ action: "approve", code: start.body.code },
				auth,
			)
		).status,
		200,
	);
	const refresh = () => request("device/refresh", { token });
	assert.equal((await refresh()).status, 200);

	const expired = api.recoverTester(tester);
	now += 30 * 60 * 1000;
	assert.equal((await reset(expired)).status, 403);
	const replaced = api.recoverTester(tester);
	const code = api.recoverTester(" TESTER@EXAMPLE.INVALID ");
	assert.match(code, /^[a-zA-Z0-9_-]{43}$/);
	assert.equal((await reset(replaced)).status, 403);
	assert.equal((await reset(code, ordinary)).status, 403);
	assert.equal((await reset(code)).status, 200);
	assert.equal((await reset(code)).status, 403);
	assert.equal((await request("session", undefined, auth)).body.account, null);
	assert.equal((await refresh()).status, 403);
	const login = (value: string) =>
		request("login", { email: tester, password: value });
	assert.equal((await login(password)).status, 401);
	const restored = await login(next);
	assert.equal(restored.status, 200);
	assert.equal(restored.body.account.id, signedIn.body.account.id);
	assert.equal(restored.body.usage.plan, "pro");
	assert.equal(restored.body.usage.tester, true);
	const revoked = api.recoverTester(tester);
	assert.equal(api.endTest(tester), true);
	assert.equal((await reset(revoked)).status, 403);
	assert.throws(() => api.recoverTester(tester), /active tester/);
});
