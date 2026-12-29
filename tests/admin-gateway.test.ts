import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { openForms } from "../deploy/admin-forms.ts";
import { createAdmin } from "../deploy/admin-gateway.ts";
import { openPasskeys } from "../deploy/admin-passkeys.ts";
import type { InviteSender, MailJob } from "../deploy/invite-mail.ts";

const host = "admin.vodloot.com";
const owner = "/api/account/owner";
const inbox = `${owner}/requests`;
const login = "/api/account/login";
const logout = "/api/account/logout";
const account = {
	id: randomUUID(),
	email: "owner@example.invalid",
	owner: true,
};
const credentials = {
	email: account.email,
	password: randomBytes(24).toString("hex"),
};
const submission = {
	id: "synthetic-tester",
	form_id: "6b31d7d1d8797993a89a9e03",
	created_at: "2025-03-02T12:00:00Z",
	data: {
		email: "applicant@example.invalid",
		consent: "Email me about testing VODLoot and my invitation.",
	},
};
type Response = { status: number; headers: IncomingHttpHeaders; text: string };
type Options = {
	cookie?: string;
	body?: object | string;
	headers?: Record<string, string | string[] | undefined>;
};

function cookie(res: Response) {
	assert.equal(res.status, 200);
	const header = res.headers["set-cookie"]?.[0] ?? "";
	assert.match(
		header,
		/^__Host-vl_admin=[0-9a-f]{64}; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=\d+$/,
	);
	return header.split(";")[0];
}

// Exercise the real HTTP handler, parser, cookies and inbox on loopback. Only
// passkey verification, mail and the private upstream are test doubles.
async function fixture(t: TestContext, sendInvite?: InviteSender) {
	const dir = mkdtempSync(join(tmpdir(), "admin-gateway-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	for (const asset of ["index.html", "admin.js", "admin.css", "vodloot.svg"])
		writeFileSync(join(dir, asset), "fixture");
	const secret = randomBytes(32).toString("hex");
	const forms = openForms(join(dir, "requests.db"), secret);
	t.after(forms.close);
	const keys = openPasskeys(":memory:", null);
	t.after(keys.close);
	const challenges = new Set<string>();
	keys.begin = async (sid) => {
		challenges.add(sid);
		return {
			mode: "authenticate",
			options: { rpId: host, challenge: randomBytes(32).toString("base64url") },
		};
	};
	keys.finish = async (sid, reply) => {
		if (
			!challenges.delete(sid) ||
			(reply as { fixture?: boolean } | null)?.fixture !== true
		)
			throw Error("Synthetic passkey rejected");
	};
	const state = {
		isOwner: true as boolean | string,
		status: 200,
		ready: true,
		issueStatus: 200,
		link: `https://app.vodloot.com/#tester/${randomBytes(32).toString("base64url")}`,
		changes: [] as { action: string; email: string; ref?: string }[],
		testers: [] as {
			email: string;
			status: string;
			ref: string;
			expiresAt: number | null;
		}[],
		onCheck: () => {},
		calls: [] as string[],
		upstream: `vodloot_license_session=${randomBytes(32).toString("hex")}`,
	};
	const handler = createAdmin({
		forms,
		keys,
		sendInvite,
		assets: dir,
		call: async (path, method, body, session, id) => {
			state.calls.push(`${method} ${path}`);
			if (path === login)
				return {
					status: 200,
					cookie: state.upstream,
					data: { account: { ...account, owner: state.isOwner }, usage: null },
				};
			if (session !== state.upstream || id !== account.id)
				return { status: 401, data: {} };
			if (path === logout) return { status: 200, data: {} };
			if (path === `${owner}/testers` && method === "GET") {
				state.onCheck();
				return {
					status: state.status,
					data:
						state.status === 200
							? { ready: state.ready, testers: state.testers }
							: {
									error: "Private service detail.",
									contact: submission.data.email,
								},
				};
			}
			if (path === `${owner}/testers` && method === "POST") {
				const change = JSON.parse(body.toString());
				state.changes.push(change);
				if (change.action === "create" && state.testers.length === 0) {
					if (state.issueStatus !== 200)
						return {
							status: state.issueStatus,
							data: { error: "Private issue detail." },
						};
					const expiresAt = Date.now() + 86_400_000;
					state.testers.push({
						email: change.email,
						expiresAt,
						status: "pending",
						ref: "private-ref",
					});
					return {
						status: 200,
						data: { ok: true, link: state.link, expiresAt },
					};
				}
				if (
					change.action === "cancel" &&
					change.ref === state.testers[0]?.ref
				) {
					state.testers = [];
					return { status: 200, data: { ok: true } };
				}
				return { status: 409, data: {} };
			}
			return { status: 404, data: {} };
		},
	});
	const server = createServer(handler);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	t.after(async () => {
		server.close();
		await once(server, "close");
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const { port } = address;
	function send(
		path: string,
		{ cookie, body, headers }: Options = {},
	): Promise<Response> {
		return new Promise((resolve, reject) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					port,
					path,
					agent: false,
					method: body === undefined ? "GET" : "POST",
					headers: {
						host,
						origin: `https://${host}`,
						"sec-fetch-site": "same-origin",
						"x-vodloot-peer": "127.0.0.1",
						"x-firstcut-account": account.id,
						"content-type": "application/json",
						...(cookie ? { cookie } : {}),
						...headers,
					},
				},
				(res) => {
					let text = "";
					res.setEncoding("utf8");
					res.on("data", (chunk) => {
						text += chunk;
					});
					res.on("error", reject);
					res.on("end", () =>
						resolve({
							status: res.statusCode ?? 0,
							headers: res.headers,
							text,
						}),
					);
				},
			);
			req.on("error", reject);
			req.end(typeof body === "string" ? body : JSON.stringify(body));
		});
	}
	async function passkey() {
		const initial = cookie(await send("/auth/options", { body: {} }));
		const next = cookie(
			await send("/auth/finish", { cookie: initial, body: { fixture: true } }),
		);
		assert.notEqual(next, initial);
		return next;
	}
	async function signIn() {
		const pre = await passkey();
		const res = await send(login, { cookie: pre, body: credentials });
		const session = cookie(res);
		assert.notEqual(session, pre);
		assert.ok(!res.text.includes(state.upstream));
		assert.equal((await send(inbox, { cookie: pre })).status, 401);
		return session;
	}
	return { send, signIn, passkey, state, forms, secret };
}

async function approval(t: TestContext, mail?: InviteSender) {
	const gateway = await fixture(t, mail);
	const { forms, signIn, send } = gateway;
	forms.seed([submission]);
	const cookie = await signIn();
	const row = () => forms.list().requests[0];
	const body = () => ({
		id: row().id,
		version: row().version,
		review: "approved",
		sentAt: null,
		followedUp: false,
		notes: "private note",
		invite: true,
	});
	const submit = (changes: object = body()) =>
		send(inbox, { cookie, body: changes });
	return { ...gateway, cookie, row, body, submit };
}

test("only one concurrent owner approval creates a link and acceptance marks the request sent", async (t) => {
	const jobs: MailJob[] = [];
	let release!: () => void;
	const pending = new Promise<void>((resolve) => {
		release = resolve;
	});
	const { send, state, cookie, submit, row, body, forms } = await approval(
		t,
		async (job) => {
			jobs.push(job);
			await pending;
			return "sent";
		},
	);
	const initial = body();
	const first = submit(initial);
	const second = submit(initial);
	const timeout = setTimeout(release, 5000);
	let blocked: Response;
	try {
		blocked = await Promise.race([first, second]);
		assert.equal(blocked.status, 409);
		assert.equal(row().delivery, "sending");
		assert.equal(row().sentAt, null);
		assert.equal((await submit()).status, 409);
		assert.equal(
			(await submit({ id: row().id, version: row().version, remove: true }))
				.status,
			409,
		);
	} finally {
		clearTimeout(timeout);
		release();
	}
	const responses = await Promise.all([first, second]);
	const success = responses.find((response) => response !== blocked);
	assert.equal(success?.status, 200);
	assert.ok(success);
	const result = JSON.parse(success.text);
	assert.equal(result.emailEnabled, true);
	assert.equal(result.emailReady, true);
	assert.equal(result.requests[0].access, "pending");
	assert.equal(row().review, "approved");
	assert.equal(row().delivery, "sent");
	assert.ok(row().sentAt);
	assert.equal(result.requests[0].sentAt, row().sentAt);
	assert.equal(jobs.length, 1);
	const { attempt, ...mail } = jobs[0];
	assert.match(attempt, /^[a-f0-9-]{36}$/);
	assert.deepEqual(mail, {
		email: submission.data.email,
		link: state.link,
		expiresAt: state.testers[0].expiresAt,
	});
	for (const contents of [
		success.text,
		JSON.stringify(forms.list()),
		(await send(inbox, { cookie })).text,
	]) {
		for (const hidden of [state.link, attempt, "private-ref"])
			assert.ok(!contents.includes(hidden));
	}
	state.testers = [];
	assert.equal((await submit()).status, 409);
	assert.deepEqual(state.changes, [
		{ action: "create", email: submission.data.email },
	]);
	assert.equal(jobs.length, 1);
});

test("signed-in approval cannot email affiliates, unconfirmed applicants or existing pending testers", async (t) => {
	let calls = 0;
	const { state, send, forms, signIn } = await fixture(t, async () => {
		calls++;
		return "sent";
	});
	forms.seed([
		submission,
		{
			...submission,
			id: "missing",
			data: { email: "missing@example.invalid" },
		},
		{
			...submission,
			id: "affiliate",
			form_id: "6b31d7d1d8797993a89a9dfc",
			data: {
				email: "affiliate@example.invalid",
				consent: "Email me about the VODLoot affiliate program.",
			},
		},
	]);
	const cookie = await signIn();
	state.testers = [
		{
			email: submission.data.email,
			status: "pending",
			ref: "original",
			expiresAt: Date.now() + 10000,
		},
	];
	const before = forms.list();
	assert.equal(before.requests.length, 3);
	for (const { id, version } of before.requests) {
		const body = {
			id,
			version,
			invite: true,
			review: "approved",
			followedUp: false,
			sentAt: null,
			notes: "",
		};
		assert.equal((await send(inbox, { cookie, body })).status, 409);
	}
	assert.equal(calls, 0);
	assert.deepEqual(state.changes, []);
	assert.deepEqual(forms.list(), before);
});

test("definitive provider rejection cancels only the new link and permits a deliberate retry", async (t) => {
	const jobs: MailJob[] = [];
	const { submit, row, state } = await approval(t, async (job) => {
		jobs.push(job);
		return jobs.length === 1 ? "failed" : "sent";
	});
	assert.equal((await submit()).status, 200);
	assert.equal(row().delivery, "failed");
	assert.equal(row().sentAt, null);
	const email = submission.data.email;
	assert.deepEqual(state.changes, [
		{ action: "create", email },
		{ action: "cancel", email, ref: "private-ref" },
	]);
	assert.equal(state.testers.length, 0);
	assert.equal((await submit()).status, 200);
	assert.equal(row().delivery, "sent");
	assert.ok(row().sentAt);
	assert.notEqual(jobs[0].attempt, jobs[1].attempt);
});

test("a rejection cannot cancel a replacement or revoke a tester who redeemed the invite", async (t) => {
	for (const status of ["pending", "active"]) {
		const { submit, row, state } = await approval(t, async (job) => {
			state.testers[0] = {
				email: job.email,
				status,
				ref: "changed",
				expiresAt: status === "pending" ? job.expiresAt + 1000 : null,
			};
			return "failed";
		});
		assert.equal((await submit()).status, 200);
		assert.equal(row().delivery, "failed");
		assert.equal(row().sentAt, null);
		assert.equal((await submit()).status, 409);
		assert.deepEqual(state.changes, [
			{ action: "create", email: submission.data.email },
		]);
	}
});

test("uncertain delivery preserves the link and prevents a second send even after the roster changes", async (t) => {
	for (const outcome of ["unknown", "network error"]) {
		let calls = 0;
		const { submit, body, row, state } = await approval(t, async () => {
			calls++;
			if (outcome === "network error") throw Error("Private diagnostics.");
			return "unknown";
		});
		const response = await submit();
		assert.equal(response.status, 200);
		assert.ok(!response.text.includes("Private diagnostics."));
		assert.equal(row().delivery, "unknown");
		const { invite: _, ...edits } = body();
		assert.equal((await submit({ ...edits, sentAt: Date.now() })).status, 409);
		assert.equal(
			(await submit({ id: row().id, version: row().version, remove: true }))
				.status,
			409,
		);
		assert.equal(row().sentAt, null);
		assert.equal(state.testers[0].status, "pending");
		state.testers = [];
		assert.equal((await submit()).status, 409);
		assert.equal(state.changes.length, 1);
		assert.equal(calls, 1);
	}
});

test("a current owner grant, sender, eligible request and healthy account service are required", async (t) => {
	const disabled = await approval(t);
	assert.equal((await disabled.submit()).status, 503);
	assert.deepEqual(disabled.state.changes, []);
	let calls = 0;
	const { submit, state, send, cookie, body, row } = await approval(
		t,
		async () => {
			calls++;
			return "sent";
		},
	);
	const before = row();
	assert.equal((await send(inbox, { body: body() })).status, 401);
	assert.equal(
		(
			await send(inbox, {
				cookie,
				body: body(),
				headers: { "x-firstcut-account": randomUUID() },
			})
		).status,
		412,
	);
	state.status = 428;
	assert.equal((await submit()).status, 428);
	state.status = 200;
	state.ready = false;
	assert.equal((await submit()).status, 503);
	state.ready = true;
	assert.equal(
		(await submit({ ...body(), email: "other@example.invalid" })).status,
		400,
	);
	assert.equal((await submit({ ...body(), review: "waitlist" })).status, 409);
	assert.equal((await submit({ ...body(), sentAt: Date.now() })).status, 409);
	assert.deepEqual(row(), before);
	assert.deepEqual(state.changes, []);
	state.issueStatus = 428;
	const denied = await submit();
	assert.equal(denied.status, 428);
	assert.ok(!denied.text.includes("Private issue detail."));
	assert.equal(row().delivery, "failed");
	assert.equal(row().sentAt, null);
	state.issueStatus = 200;
	state.link = "https://other.example.invalid/unsafe";
	assert.equal((await submit()).status, 502);
	assert.equal(row().sentAt, null);
	assert.equal(calls, 0);
});

test("owner verification expiring during delivery hides the inbox but preserves the actual receipt", async (t) => {
	const { state, row, submit } = await approval(t, async () => {
		state.status = 428;
		return "sent";
	});
	const response = await submit();
	assert.equal(response.status, 428);
	assert.ok(!response.text.includes(submission.data.email));
	assert.equal(row().delivery, "sent");
	assert.ok(row().sentAt);
});

test("admin rejects unexpected host, peer, origin, duplicate headers, oversized bodies and routes outside the allowlist", async (t) => {
	const { send, state } = await fixture(t);
	const other = "https://app.vodloot.com";
	for (const headers of [
		{ host: "app.vodloot.com" },
		{ "x-vodloot-peer": "bad" },
		{ "sec-fetch-site": "same-site" },
		{ origin: other },
		{ origin: [`https://${host}`, other] },
		{ "x-vodloot-peer": ["127.0.0.1", "127.0.0.2"] },
	]) {
		assert.equal(
			(await send("/auth/options", { body: {}, headers })).status,
			403,
		);
	}
	assert.equal(
		(await send("/auth/options", { body: "x".repeat(257) })).status,
		413,
	);
	assert.equal(
		(
			await send("/auth/options", {
				body: {},
				headers: { "content-type": "text/plain" },
			})
		).status,
		415,
	);
	for (const path of [
		"/api/account/register",
		"/api/account/recover",
		"/api/account/projects",
		`${inbox}?all=true`,
	])
		assert.equal((await send(path, { body: {} })).status, 404);
	assert.deepEqual(state.calls, []);
});

test("no passkey or password alone reveals requests or starts private sign-in, and failed proofs cannot be retried", async (t) => {
	const { send, state, forms, passkey } = await fixture(t);
	forms.seed([submission]);
	const gate = cookie(await send("/auth/options", { body: {} }));
	for (const token of [undefined, state.upstream, gate]) {
		assert.equal(
			(await send(login, { cookie: token, body: credentials })).status,
			403,
		);
		assert.equal((await send(inbox, { cookie: token })).status, 401);
	}
	assert.equal(
		(await send("/auth/finish", { cookie: gate, body: {} })).status,
		403,
	);
	assert.equal(
		(await send("/auth/finish", { cookie: gate, body: { fixture: true } }))
			.status,
		403,
	);
	const pre = await passkey();
	const response = await send(inbox, { cookie: pre });
	assert.equal(response.status, 401);
	assert.ok(!response.text.includes(submission.data.email));
	assert.equal(response.headers["cache-control"], "no-store");
	assert.equal(response.headers["x-frame-options"], "DENY");
	assert.deepEqual(
		JSON.parse((await send("/api/account/session", { cookie: pre })).text),
		{ account: null, usage: null },
	);
	assert.deepEqual(state.calls, []);
});

test("a valid private login for a non-owner is immediately signed out and receives no owner cookie", async (t) => {
	const { send, state, passkey } = await fixture(t);
	state.isOwner = false;
	const pre = await passkey();
	const denied = await send(login, { cookie: pre, body: credentials });
	assert.equal(denied.status, 403);
	assert.equal(denied.headers["set-cookie"], undefined);
	assert.ok(!denied.text.includes(account.email));
	assert.equal((await send(inbox, { cookie: pre })).status, 401);
	assert.deepEqual(state.calls, [`POST ${login}`, `POST ${logout}`]);
	state.isOwner = "false";
	const malformed = await send(login, {
		cookie: await passkey(),
		body: credentials,
	});
	assert.equal(malformed.status, 403);
	assert.equal(malformed.headers["set-cookie"], undefined);
});

test("every request write rechecks the private owner grant, including expiry while the check is running", async (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
	const { send, forms, state, signIn } = await fixture(t);
	forms.seed([submission]);
	const before = forms.list();
	const [{ id, version }] = before.requests;
	const body = { id, version, remove: true };
	const token = await signIn();
	assert.equal((await send(inbox, { cookie: token })).status, 200);
	assert.equal(
		(
			await send(inbox, {
				cookie: token,
				body,
				headers: { "x-firstcut-account": "other" },
			})
		).status,
		412,
	);
	assert.equal(
		(await send(inbox, { cookie: `${token}; ${token}`, body })).status,
		401,
	);
	for (const status of [401, 403, 404, 428, 503]) {
		state.status = status;
		const denial = await send(inbox, { cookie: token, body });
		assert.equal(denial.status, status);
		assert.ok(!denial.text.includes(submission.data.email));
		assert.ok(!denial.text.includes("Private service detail."));
		assert.deepEqual(forms.list(), before);
	}
	state.status = 200;
	state.onCheck = () => t.mock.timers.tick(3_600_001);
	assert.equal((await send(inbox, { cookie: token, body })).status, 401);
	assert.equal((await send(inbox, { cookie: token })).status, 401);
	assert.deepEqual(forms.list(), before);
});

test("form delivery accepts a signed body once, rejects missing or mismatched signatures, and never creates an admin session", async (t) => {
	const { send, forms, state, secret } = await fixture(t);
	const path = "/hooks/netlify";
	const body = JSON.stringify(submission);
	const encode = (value: object) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	const unsigned =
		encode({ alg: "HS256" }) +
		"." +
		encode({
			iss: "netlify",
			sha256: createHash("sha256").update(body).digest("hex"),
		});
	const sig =
		unsigned +
		"." +
		createHmac("sha256", secret).update(unsigned).digest("base64url");
	const headers = { "x-webhook-signature": sig };
	assert.equal((await send(path, { body })).status, 401);
	assert.equal((await send(path, { body: `${body} `, headers })).status, 401);
	assert.equal(
		(await send(path, { body, headers: { "x-webhook-signature": [sig, sig] } }))
			.status,
		403,
	);
	assert.equal(forms.list().requests.length, 0);
	for (let i = 0; i < 2; i++) {
		const result = await send(path, { body, headers });
		assert.equal(result.status, 200);
		assert.equal(result.headers["set-cookie"], undefined);
		assert.deepEqual(JSON.parse(result.text), {});
	}
	assert.equal(forms.list().requests.length, 1);
	assert.deepEqual(state.calls, []);
});
