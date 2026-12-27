import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { AccountError, createAccounts } from "../server/accounts.ts";
import { SAMPLE, parseTranscript } from "../src/engine.ts";

const credentials = {
	email: "first@example.test",
	password: "local testing password",
};
function setup(t: TestContext) {
	const dir = mkdtempSync(join(tmpdir(), "firstcut-accounts-test-"));
	let time = Date.UTC(2026, 0, 31, 23);
	let api = createAccounts(dir, () => time);
	t.after(() => {
		api.close();
		rmSync(dir, { recursive: true, force: true });
	});
	async function request(
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {},
		address = "127.0.0.1",
	) {
		const req = Object.assign(
			Readable.from(
				body === undefined ? [] : [Buffer.from(JSON.stringify(body))],
			),
			{
				headers: {
					host: "localhost:5173",
					origin: "http://localhost:5173",
					"content-type": "application/json",
					...headers,
				},
				socket: { remoteAddress: address },
				url: `/api/account/${path}`,
				method,
			},
		) as unknown as IncomingMessage;
		const responseHeaders: Record<string, string> = {};
		let contents = "";
		const response = {
			statusCode: 200,
			setHeader: (name: string, value: string) => {
				responseHeaders[name] = value;
			},
			end: (value: string) => {
				contents = value;
			},
		};
		await api.handle(req, response as unknown as ServerResponse);
		return {
			status: response.statusCode,
			body: JSON.parse(contents),
			cookie: (responseHeaders["Set-Cookie"] ?? "").split(";")[0],
			headers: responseHeaders,
		};
	}
	async function account(email = credentials.email) {
		const res = await request("POST", "register", {
			...credentials,
			email,
			code: api.issueCode("invite", email),
		});
		assert.equal(res.status, 200);
		return {
			cookie: res.cookie,
			"x-firstcut-account": res.body.account.id as string,
		};
	}
	return {
		request,
		account,
		get api() {
			return api;
		},
		dir,
		advance: (ms: number) => {
			time += ms;
		},
		reopen: () => {
			api.close();
			api = createAccounts(dir, () => time);
		},
	};
}
function record(id = randomUUID(), name = "Worktable") {
	return {
		version: 1,
		project: {
			id,
			name,
			authorized: true,
			text: SAMPLE,
			sample: true,
			segments: parseTranscript(SAMPLE),
			moments: [],
			created: new Date().toISOString(),
			processed: null,
			provider: "firstcut-local-rules/1",
			transcriptOrigin: "supplied",
			error: "",
			status: "queued",
		},
		annotations: {},
		ratings: {},
	};
}

test("local sessions persist, rotate, expire and can be revoked", async (t) => {
	const f = setup(t);
	assert.deepEqual((await f.request("GET", "session")).body, {
		account: null,
		usage: null,
	});
	const created = await f.request("POST", "register", {
		...credentials,
		email: credentials.email.toUpperCase(),
		code: f.api.issueCode("invite", credentials.email),
	});
	assert.equal(created.status, 200);
	assert.equal(created.body.account.email, credentials.email);
	assert.deepEqual(Object.keys(created.body.account).sort(), ["email", "id"]);
	assert.match(
		created.headers["Set-Cookie"],
		/HttpOnly; SameSite=Strict; Path=\/api\//,
	);
	assert.equal(created.headers["Cache-Control"], "no-store");
	assert.equal(statSync(join(f.dir, "accounts.sqlite")).mode & 0o777, 0o600);
	f.reopen();
	assert.deepEqual(
		(await f.request("GET", "session", undefined, { cookie: created.cookie }))
			.body,
		created.body,
	);
	assert.equal(
		(
			await f.request("POST", "login", {
				...credentials,
				password: "incorrect valid length",
			})
		).status,
		401,
	);
	const login = await f.request("POST", "login", credentials, {
		cookie: created.cookie,
	});
	assert.equal(login.status, 200);
	assert.notEqual(login.cookie, created.cookie);
	assert.equal(
		(await f.request("GET", "session", undefined, { cookie: created.cookie }))
			.body.account,
		null,
	);
	assert.equal(
		(
			await f.request(
				"POST",
				"logout",
				{},
				{ cookie: login.cookie, "x-firstcut-account": login.body.account.id },
			)
		).status,
		200,
	);
	assert.equal(
		(await f.request("GET", "session", undefined, { cookie: login.cookie }))
			.body.account,
		null,
	);
	const fresh = await f.request("POST", "login", credentials);
	f.advance(12 * 3600000);
	assert.equal(
		(await f.request("GET", "session", undefined, { cookie: fresh.cookie }))
			.body.account,
		null,
	);
});
test("requests require the correct local origin and valid bounded JSON", async (t) => {
	const f = setup(t);
	assert.equal(
		(await f.request("POST", "register", credentials, { origin: "" })).status,
		403,
	);
	assert.equal(
		(
			await f.request("POST", "register", credentials, {
				origin: "https://example.test",
			})
		).status,
		403,
	);
	assert.equal(
		(await f.request("GET", "session", undefined, {}, "192.0.2.1")).status,
		403,
	);
	assert.equal(
		(
			await f.request("POST", "register", credentials, {
				"content-type": "text/plain",
			})
		).status,
		415,
	);
	assert.equal(
		(
			await f.request("POST", "register", credentials, {
				"content-length": "4097",
			})
		).status,
		413,
	);
	assert.equal(
		(
			await f.request("POST", "register", {
				...credentials,
				extra: "a".repeat(4097),
			})
		).status,
		413,
	);
	assert.equal(
		(await f.request("POST", "register", { ...credentials, password: "short" }))
			.status,
		400,
	);
	assert.equal((await f.request("GET", "projects")).status, 401);
});
test("project writes and deletes require the account and current revision", async (t) => {
	const f = setup(t);
	const first = await f.account(),
		second = await f.account("second@example.test");
	const item = record(),
		path = `projects/${item.project.id}`;
	const body = { record: item, revision: 0 };
	assert.equal(
		(
			await f.request("PUT", path, body, {
				...second,
				"x-firstcut-account": first["x-firstcut-account"],
			})
		).status,
		412,
	);
	assert.equal(
		(
			await f.request(
				"PUT",
				path,
				{
					...body,
					record: { ...item, project: { ...item.project, authorized: false } },
				},
				first,
			)
		).status,
		400,
	);
	assert.deepEqual((await f.request("PUT", path, body, first)).body, {
		revision: 1,
	});
	assert.deepEqual(
		(await f.request("GET", "projects", undefined, second)).body,
		{ projects: [] },
	);
	assert.equal(
		(await f.request("DELETE", path, { revision: 1 }, second)).status,
		409,
	);
	assert.equal((await f.request("PUT", path, body, first)).status, 409);
	const updates = await Promise.all(
		["Edit A", "Edit B"].map((name) =>
			f.request(
				"PUT",
				path,
				{
					record: { ...item, project: { ...item.project, name } },
					revision: 1,
				},
				first,
			),
		),
	);
	assert.deepEqual(updates.map((res) => res.status).sort(), [200, 409]);
	f.reopen();
	assert.equal(
		(await f.request("GET", "projects", undefined, first)).body.projects[0]
			.revision,
		2,
	);
	assert.equal(
		(await f.request("DELETE", path, { revision: 1 }, first)).status,
		409,
	);
	assert.equal(
		(await f.request("DELETE", path, { revision: 2 }, first)).status,
		200,
	);
	assert.deepEqual(
		(await f.request("GET", "projects", undefined, first)).body.projects,
		[],
	);
});
test("project count is enforced and deletion restores a slot", async (t) => {
	const f = setup(t),
		owner = await f.account();
	const add = async () => {
		const data = record();
		return {
			id: data.project.id,
			result: await f.request(
				"PUT",
				`projects/${data.project.id}`,
				{ record: data, revision: 0 },
				owner,
			),
		};
	};
	const first = await add();
	for (let i = 1; i < 20; i++) assert.equal((await add()).result.status, 200);
	assert.equal((await add()).result.status, 429);
	const usage = (await f.request("GET", "session", undefined, owner)).body
		.usage;
	assert.equal(usage.projects, 20);
	assert.equal(usage.maxProjects, 20);
	assert.ok(usage.bytes > 0);
	await f.request("DELETE", `projects/${first.id}`, { revision: 1 }, owner);
	assert.equal((await add()).result.status, 200);
});
test("seconds are reserved per account and UTC month, including refunds across rollover", async (t) => {
	const f = setup(t),
		owner = await f.account();
	const id = owner["x-firstcut-account"];
	const refund = f.api.reserveTranscription(id, 7199.1);
	assert.throws(
		() => f.api.reserveTranscription(id, 0.1),
		(e: unknown) => e instanceof AccountError && e.status === 429,
	);
	const usage = async () =>
		(await f.request("GET", "session", undefined, owner)).body.usage;
	assert.equal((await usage()).usedSeconds, 7200);
	f.advance(3600000);
	assert.equal((await usage()).usedSeconds, 0);
	const other = f.api.reserveTranscription(id, 400);
	refund();
	refund();
	assert.equal((await usage()).usedSeconds, 400);
	other();
	assert.equal((await usage()).usedSeconds, 0);
	assert.throws(() => f.api.reserveTranscription(id, NaN), /duration/);
});
test("failed sign-ins have a persistent time-limited attempt budget", async (t) => {
	const f = setup(t);
	for (let n = 0; n < 8; n++)
		assert.equal((await f.request("POST", "login", credentials)).status, 401);
	f.reopen();
	assert.equal((await f.request("POST", "login", credentials)).status, 429);
	f.advance(15 * 60000);
	await f.account();
});

test("workspace byte accounting includes updates and reclaims freed space", async (t) => {
	const f = setup(t);
	const owner = await f.account();
	// Two representations per project: original VTT and parsed cue text.
	const text =
		"WEBVTT\n\n" +
		Array.from({ length: 128 }, (_, i) => {
			const stamp = (n: number) =>
				`${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}.000`;
			return `${stamp(i)} --> ${stamp(i + 1)}\nFixture ${i} ${"word ".repeat(1575)}`;
		}).join("\n\n");
	const segments = parseTranscript(text);
	const add = async () => {
		const data = record();
		Object.assign(data.project, { sample: false, text, segments });
		return {
			id: data.project.id,
			res: await f.request(
				"PUT",
				`projects/${data.project.id}`,
				{ record: data, revision: 0 },
				owner,
			),
		};
	};
	const first = await add();
	assert.equal(first.res.status, 200);
	let count = 1;
	while (count < 20) {
		const { res } = await add();
		if (res.status === 413) {
			assert.match(res.body.error, /32 MiB/);
			break;
		}
		assert.equal(res.status, 200);
		count++;
	}
	assert.ok(count < 20);
	const usage = (await f.request("GET", "session", undefined, owner)).body
		.usage;
	assert.equal(usage.projects, count);
	assert.ok(usage.bytes <= usage.maxBytes);
	assert.equal(
		(
			await f.request(
				"PUT",
				`projects/${first.id}`,
				{ record: record(first.id), revision: 1 },
				owner,
			)
		).status,
		200,
	);
	assert.equal((await add()).res.status, 200);
});

test("invitation codes are email-bound, single use and expiring across restarts", async (t) => {
	const f = setup(t);
	const register = (code?: string, email = credentials.email) =>
		f.request("POST", "register", { ...credentials, email, code });
	assert.equal((await register()).status, 403);
	const first = f.api.issueCode("invite", " FIRST@example.test ");
	const valid = f.api.issueCode("invite", credentials.email);
	assert.equal((await register(first)).status, 403);
	assert.equal((await register(valid, "other@example.test")).status, 403);
	assert.equal(
		(await f.request("POST", "recover", { ...credentials, code: valid }))
			.status,
		403,
	);
	const db = new DatabaseSync(join(f.dir, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		const row = db.prepare("SELECT digest FROM access_codes").get();
		assert.match(String(row?.digest), /^[a-f0-9]{64}$/);
		assert.ok(row?.digest !== valid);
	} finally {
		db.close();
	}
	f.reopen();
	const concurrent = await Promise.all([register(valid), register(valid)]);
	assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 403]);
	assert.equal((await register(valid)).status, 403);
	const expiringEmail = "late@example.test";
	const expiring = f.api.issueCode("invite", expiringEmail);
	f.advance(24 * 3600000);
	assert.equal((await register(expiring, expiringEmail)).status, 403);
});
test("recovery consumes a scoped code, replaces the password and revokes every session", async (t) => {
	const f = setup(t);
	const owner = await f.account();
	const secondSession = await f.request("POST", "login", credentials);
	const other = await f.account("second@example.test");
	const payload = record();
	await f.request(
		"PUT",
		`projects/${payload.project.id}`,
		{ record: payload, revision: 0 },
		owner,
	);
	const password = "changed local testing password";
	const recover = (code: string, email = credentials.email) =>
		f.request("POST", "recover", { email, password, code });
	const expired = f.api.issueCode("recover", credentials.email);
	f.advance(30 * 60000);
	assert.equal((await recover(expired)).status, 403);
	const superseded = f.api.issueCode("recover", credentials.email);
	const code = f.api.issueCode("recover", credentials.email);
	assert.equal((await recover(superseded)).status, 403);
	assert.equal((await recover(code, "second@example.test")).status, 403);
	assert.equal(
		(await f.request("POST", "register", { ...credentials, code })).status,
		403,
	);
	f.reopen();
	const result = await recover(code);
	assert.equal(result.status, 200);
	assert.deepEqual(result.body, { account: null, usage: null });
	assert.equal((await recover(code)).status, 403);
	for (const cookie of [owner.cookie, secondSession.cookie])
		assert.equal(
			(await f.request("GET", "session", undefined, { cookie })).body.account,
			null,
		);
	assert.equal(
		(await f.request("GET", "session", undefined, other)).body.account.email,
		"second@example.test",
	);
	assert.equal((await f.request("POST", "login", credentials)).status, 401);
	const login = await f.request("POST", "login", { ...credentials, password });
	assert.equal(login.status, 200);
	assert.equal(login.body.account.id, owner["x-firstcut-account"]);
	const workspace = await f.request("GET", "projects", undefined, {
		...owner,
		cookie: login.cookie,
	});
	assert.deepEqual(workspace.body.projects[0].record, payload);
});
test("version one workspaces keep accounts and projects after migration", async (t) => {
	const f = setup(t);
	const owner = await f.account();
	const item = record();
	await f.request(
		"PUT",
		`projects/${item.project.id}`,
		{ record: item, revision: 0 },
		owner,
	);
	// Version 1 has the same workspace tables and no access_codes table.
	const legacy = new DatabaseSync(join(f.dir, "accounts.sqlite"));
	try {
		legacy.exec("DROP TABLE access_codes; PRAGMA user_version=1;");
	} finally {
		legacy.close();
	}
	f.reopen();
	assert.equal(
		(await f.request("GET", "session", undefined, owner)).body.account.email,
		credentials.email,
	);
	assert.equal(
		(await f.request("GET", "projects", undefined, owner)).body.projects[0]
			.record.project.id,
		item.project.id,
	);
	assert.equal((await f.request("POST", "login", credentials)).status, 200);
	assert.equal(
		(
			await f.request("POST", "register", {
				email: "new@example.test",
				password: credentials.password,
			})
		).status,
		403,
	);
	await f.account("new@example.test");
});
