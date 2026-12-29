import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { AccountError, createAccounts } from "../server/accounts.ts";
import { parseTranscript, SAMPLE } from "../src/engine.ts";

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
	const first = f.api.beginTranscription(id, randomUUID());
	for (let n = 0; n < 3; n++) {
		const prior = f.api.beginTranscription(id, randomUUID());
		prior.reserve(1800);
		prior.finish("succeeded");
	}
	first.reserve(1799.1);
	first.reserve(1800);
	const second = f.api.beginTranscription(id, randomUUID());
	assert.throws(
		() => second.reserve(0.1),
		(e: unknown) => e instanceof AccountError && e.status === 429,
	);
	const usage = async () =>
		(await f.request("GET", "session", undefined, owner)).body.usage;
	assert.equal((await usage()).usedSeconds, 7200);
	f.advance(3600000);
	assert.equal((await usage()).usedSeconds, 0);
	second.reserve(400);
	first.finish("failed");
	first.finish("failed");
	assert.equal((await usage()).usedSeconds, 400);
	second.finish("canceled");
	assert.equal((await usage()).usedSeconds, 0);
	assert.throws(() => second.reserve(NaN), /duration/);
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
		legacy.exec(
			"DROP TABLE desktop_usage; DROP TABLE owner_feedback; DROP TABLE publications; DROP TABLE tester_grants; DROP TABLE tester_codes; DROP TABLE billing_events; DROP TABLE subscriptions; DROP TABLE recording_queue; DROP TABLE transcription_jobs; DROP TABLE access_codes; PRAGMA user_version=1;",
		);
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

test("job reservations convert to one charge in the month reserved; retry and history are owner scoped", async (t) => {
	const f = setup(t);
	const owner = await f.account();
	const other = await f.account("other@example.invalid");
	const uid = owner["x-firstcut-account"],
		id = randomUUID();
	const first = f.api.beginTranscription(uid, id);
	assert.throws(() => f.api.beginTranscription(uid, id), /already running/);
	assert.throws(() => first.finish("succeeded"), /measured duration/);
	first.reserve(2.3);
	assert.throws(() => first.reserve(4), /already has a duration/);
	first.finish("canceled");
	const retry = f.api.beginTranscription(uid, id);
	retry.reserve(8);
	first.finish("failed"); // Delayed cancellation from the old attempt.
	assert.equal(f.api.transcriptionStatus(uid, id), "running");
	f.advance(3600000);
	retry.finish("succeeded");
	retry.finish("succeeded");
	retry.finish("failed");
	assert.equal(f.api.transcriptionStatus(uid, id), "succeeded");
	assert.throws(() => f.api.beginTranscription(uid, id), /completed/);
	assert.equal(
		(await f.request("GET", "session", undefined, owner)).body.usage
			.usedSeconds,
		0,
	);
	f.advance(-3600000);
	assert.equal(
		(await f.request("GET", "session", undefined, owner)).body.usage
			.usedSeconds,
		8,
	);
	assert.equal(
		f.api.transcriptionStatus(other["x-firstcut-account"], id),
		null,
	);
	assert.deepEqual(
		(await f.request("GET", "recording-jobs", undefined, other)).body.jobs,
		[],
	);
	const separate = f.api.beginTranscription(other["x-firstcut-account"], id);
	separate.reserve(4);
	separate.finish("succeeded");
	assert.equal(
		(await f.request("GET", "recording-jobs", undefined, other)).body.jobs[0]
			.seconds,
		4,
	);
	for (let n = 0; n < 10; n++) {
		f.advance(3600000);
		f.api.beginTranscription(uid, randomUUID()).finish("failed");
	}
	const jobs = (await f.request("GET", "recording-jobs", undefined, owner)).body
		.jobs;
	assert.equal(jobs.length, 10);
	assert.ok(jobs.every((job: { id: string }) => job.id !== id));
	assert.deepEqual(Object.keys(jobs[0]).sort(), [
		"id",
		"seconds",
		"state",
		"updated",
	]);
	assert.equal((await f.request("GET", "recording-jobs")).status, 401);
});

test("recovering a dead worker releases its reservation and preserves a live worker's and completed charges", async (t) => {
	const f = setup(t);
	const owner = await f.account(),
		uid = owner["x-firstcut-account"];
	const usage = async () =>
		(await f.request("GET", "session", undefined, owner)).body.usage
			.usedSeconds;
	const done = f.api.beginTranscription(uid, randomUUID());
	done.reserve(6);
	done.finish("succeeded");
	const live = f.api.beginTranscription(uid, randomUUID());
	live.reserve(2);
	const id = randomUUID();
	const moduleUrl = new URL("../server/accounts.ts", import.meta.url).href;
	const child = spawn(
		process.execPath,
		[
			"--input-type=module",
			"-e",
			`
		import {createAccounts} from ${JSON.stringify(moduleUrl)};
		const [directory,uid,id]=process.argv.slice(1);
		const worker=createAccounts(directory,()=>Date.UTC(2026,0,31,23));
		worker.beginTranscription(uid,id).reserve(5);
		process.send("reserved");
		setInterval(()=>{},10000);
	`,
			f.dir,
			uid,
			id,
		],
		{ stdio: ["ignore", "ignore", "inherit", "ipc"] },
	);
	const exited = once(child, "exit");
	t.after(() => {
		if (child.exitCode === null && child.signalCode === null) child.kill();
	});
	await Promise.race([
		once(child, "message"),
		exited.then(() => {
			throw Error("Worker exited without reserving quota.");
		}),
	]);
	f.api.recoverTranscriptions();
	assert.equal(await usage(), 13);
	child.kill("SIGKILL");
	await exited;
	f.api.recoverTranscriptions();
	assert.equal(f.api.transcriptionStatus(uid, id), "interrupted");
	assert.equal(await usage(), 8);
	const retry = f.api.beginTranscription(uid, id);
	retry.reserve(5);
	retry.finish("succeeded");
	f.api.recoverTranscriptions();
	assert.equal(await usage(), 13);
	live.finish("failed");
	assert.equal(await usage(), 11);
	f.reopen();
	assert.equal(await usage(), 11);
	assert.equal(f.api.transcriptionStatus(uid, id), "succeeded");
});

test("migrating version two preserves settled usage and expiring invitations", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		id = owner["x-firstcut-account"];
	const email = "invited@example.invalid",
		code = f.api.issueCode("invite", email);
	const legacy = new DatabaseSync(join(f.dir, "accounts.sqlite"));
	try {
		legacy.exec(
			"DROP TABLE desktop_usage; DROP TABLE owner_feedback; DROP TABLE publications; DROP TABLE tester_grants; DROP TABLE tester_codes; DROP TABLE billing_events; DROP TABLE subscriptions; DROP TABLE recording_queue; DROP TABLE transcription_jobs; PRAGMA user_version=2",
		);
		legacy.prepare("INSERT INTO usage VALUES (?,?,?)").run(id, "2026-01", 87);
	} finally {
		legacy.close();
	}
	f.reopen();
	f.api.recoverTranscriptions();
	assert.equal(
		(await f.request("GET", "session", undefined, owner)).body.usage
			.usedSeconds,
		87,
	);
	assert.equal(
		(
			await f.request("POST", "register", {
				email,
				password: credentials.password,
				code,
			})
		).status,
		200,
	);
});

test("terminal job metadata expires after 30 days without dropping reservations or monthly usage", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		uid = owner["x-firstcut-account"];
	const id = randomUUID(),
		activeId = randomUUID();
	const completed = f.api.beginTranscription(uid, id);
	completed.reserve(24);
	completed.finish("succeeded");
	const active = f.api.beginTranscription(uid, activeId);
	active.reserve(60);
	const retention = 30 * 24 * 3600000;
	f.advance(retention - 1);
	assert.throws(() => f.api.beginTranscription(uid, id), /completed/);
	f.advance(1);
	f.api.recoverTranscriptions();
	assert.equal(f.api.transcriptionStatus(uid, id), null);
	assert.equal(f.api.transcriptionStatus(uid, activeId), "running");
	const db = new DatabaseSync(join(f.dir, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		assert.equal(
			db
				.prepare("SELECT COUNT(*) AS n FROM transcription_jobs WHERE id=?")
				.get(id)?.n,
			0,
		);
		assert.equal(
			db
				.prepare("SELECT seconds FROM usage WHERE user_id=? AND month=?")
				.get(uid, "2026-01")?.seconds,
			24,
		);
	} finally {
		db.close();
	}
	const newAttempt = f.api.beginTranscription(uid, id);
	newAttempt.finish("failed");
	active.finish("canceled");
});

test("export delivers the complete owner workspace and omits other users and credentials", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		other = await f.account("other@example.invalid"),
		uid = owner["x-firstcut-account"];
	const item = record(),
		privateItem = record(randomUUID(), "Different workspace");
	item.annotations = {
		kept: { notes: "Testing note", status: "planned", tags: ["test"] },
	};
	await f.request(
		"PUT",
		`projects/${item.project.id}`,
		{ record: item, revision: 0 },
		owner,
	);
	await f.request(
		"PUT",
		`projects/${privateItem.project.id}`,
		{ record: privateItem, revision: 0 },
		other,
	);
	const job = f.api.beginTranscription(uid, randomUUID());
	job.reserve(17);
	job.finish("succeeded");
	const active = f.api.beginTranscription(uid, randomUUID());
	active.reserve(6);
	for (let i = 0; i < 10; i++)
		f.api.beginTranscription(uid, randomUUID()).finish("failed");
	const result = await f.request("GET", "export", undefined, owner);
	assert.equal(result.status, 200);
	assert.equal(result.headers["Cache-Control"], "no-store");
	const x = result.body;
	assert.deepEqual(Object.keys(x).sort(), [
		"account",
		"monthlyUsage",
		"projects",
		"publications",
		"recordingJobs",
		"usage",
		"version",
	]);
	assert.deepEqual(x.account, { id: uid, email: credentials.email });
	assert.equal(x.version, 1);
	assert.deepEqual(x.projects, [{ record: item, revision: 1 }]);
	assert.equal(x.usage.usedSeconds, 23);
	assert.deepEqual(x.monthlyUsage, [{ month: "2026-01", seconds: 17 }]);
	assert.equal(x.recordingJobs.length, 12);
	assert.ok(
		x.recordingJobs.every(
			(j: object) =>
				JSON.stringify(Object.keys(j).sort()) ===
				JSON.stringify(["id", "seconds", "state", "updated"]),
		),
	);
	assert.equal((await f.request("GET", "export")).status, 401);
	assert.equal(
		(
			await f.request("GET", "export", undefined, {
				...owner,
				origin: "https://example.invalid",
			})
		).status,
		403,
	);
	assert.equal(
		(
			await f.request("GET", "export", undefined, {
				...other,
				"x-firstcut-account": uid,
			})
		).status,
		412,
	);
	active.finish("canceled");
});
test("account deletion rechecks credentials and removes only the owner's live data and credentials", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		other = await f.account("other@example.invalid"),
		uid = owner["x-firstcut-account"];
	const item = record();
	for (const headers of [owner, other]) {
		assert.equal(
			(
				await f.request(
					"PUT",
					`projects/${item.project.id}`,
					{ record: item, revision: 0 },
					headers,
				)
			).status,
			200,
		);
		const job = f.api.beginTranscription(
			headers["x-firstcut-account"],
			randomUUID(),
		);
		job.reserve(31);
		job.finish("succeeded");
	}
	const confirmation = {
		password: credentials.password,
		confirmation: "DELETE",
	};
	const otherSession = await f.request("POST", "login", credentials);
	const recovery = f.api.issueCode("recover", credentials.email);
	assert.equal((await f.request("POST", "delete", confirmation)).status, 401);
	assert.equal(
		(
			await f.request("POST", "delete", confirmation, {
				...owner,
				origin: "https://other.invalid",
			})
		).status,
		403,
	);
	assert.equal(
		(
			await f.request("POST", "delete", confirmation, {
				...owner,
				"x-firstcut-account": other["x-firstcut-account"],
			})
		).status,
		412,
	);
	assert.equal(
		(
			await f.request(
				"POST",
				"delete",
				{ ...confirmation, confirmation: "" },
				owner,
			)
		).status,
		400,
	);
	assert.equal(
		(
			await f.request(
				"POST",
				"delete",
				{ ...confirmation, password: "incorrect password" },
				owner,
			)
		).status,
		403,
	);
	const active = f.api.beginTranscription(uid, randomUUID());
	active.reserve(10);
	assert.equal(
		(await f.request("POST", "delete", confirmation, owner)).status,
		409,
	);
	active.finish("canceled");
	const otherActive = f.api.beginTranscription(
		other["x-firstcut-account"],
		randomUUID(),
	);
	otherActive.reserve(4);
	const res = await f.request("POST", "delete", confirmation, owner);
	assert.equal(res.status, 200);
	assert.deepEqual(res.body, { account: null, usage: null });
	assert.match(res.headers["Set-Cookie"], /Max-Age=0/);
	for (const cookie of [owner.cookie, otherSession.cookie])
		assert.equal(
			(await f.request("GET", "session", undefined, { cookie })).body.account,
			null,
		);
	const verify = new DatabaseSync(join(f.dir, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		for (const table of [
			"sessions",
			"projects",
			"usage",
			"transcription_jobs",
		]) {
			assert.equal(
				verify
					.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id=?`)
					.get(uid)?.n,
				0,
			);
		}
		assert.equal(
			verify
				.prepare("SELECT COUNT(*) AS n FROM attempts WHERE key=?")
				.get(`email:${credentials.email}`)?.n,
			0,
		);
		assert.equal(
			verify
				.prepare("SELECT COUNT(*) AS n FROM access_codes WHERE email=?")
				.get(credentials.email)?.n,
			0,
		);
	} finally {
		verify.close();
	}
	assert.equal((await f.request("POST", "login", credentials)).status, 401);
	assert.equal(
		(await f.request("POST", "recover", { ...credentials, code: recovery }))
			.status,
		403,
	);
	assert.equal(
		(await f.request("GET", "export", undefined, other)).body.usage.usedSeconds,
		35,
	);
	assert.equal(
		(await f.request("GET", "projects", undefined, other)).body.projects[0]
			.record.project.id,
		item.project.id,
	);
	otherActive.finish("canceled");
});

test("deletion cannot complete after logout during password verification", async (t) => {
	const f = setup(t),
		owner = await f.account();
	const check = new DatabaseSync(join(f.dir, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		const deleting = f.request(
			"POST",
			"delete",
			{ password: credentials.password, confirmation: "DELETE" },
			owner,
		);
		// Wait for the attempt to start hashing before revoking this particular session.
		const deadline = Date.now() + 3000;
		while (
			!check
				.prepare("SELECT 1 FROM attempts WHERE key=?")
				.get(`email:${credentials.email}`)
		) {
			assert.ok(Date.now() < deadline);
			await new Promise((resolve) => setImmediate(resolve));
		}
		assert.equal((await f.request("POST", "logout", {}, owner)).status, 200);
		assert.equal((await deleting).status, 401);
		assert.equal((await f.request("POST", "login", credentials)).status, 200);
	} finally {
		check.close();
	}
});

test("private recording charges only alongside a validated, recoverable project", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		uid = owner["x-firstcut-account"];
	const id = randomUUID(),
		handle = f.api.beginTranscription(uid, id, true);
	handle.reserve(17);
	const data = record(id);
	data.project.status = "queued";
	data.project.sample = false;
	data.project.transcriptOrigin = "whisper-local";
	assert.throws(() => handle.finish("succeeded"), /Invalid project record/);
	assert.throws(
		() => handle.finish("succeeded", record(randomUUID())),
		/failed validation/,
	);
	assert.equal(
		(await f.request("GET", "export", undefined, owner)).body.monthlyUsage
			.length,
		0,
	);
	handle.finish("succeeded", data);
	handle.finish("succeeded", data);
	f.reopen();
	const saved = (await f.request("GET", "export", undefined, owner)).body;
	assert.deepEqual(saved.projects, [{ record: data, revision: 1 }]);
	assert.deepEqual(saved.monthlyUsage, [{ month: "2026-01", seconds: 17 }]);
	assert.equal(f.api.transcriptionStatus(uid, id), "succeeded");
	assert.throws(
		() => f.api.beginTranscription(uid, id, true),
		(err) => err instanceof AccountError && err.status === 409,
	);
});
test("recording import checks available project slots twice and refunds failed commits", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		uid = owner["x-firstcut-account"];
	async function add() {
		const data = record();
		assert.equal(
			(
				await f.request(
					"PUT",
					`projects/${data.project.id}`,
					{ record: data, revision: 0 },
					owner,
				)
			).status,
			200,
		);
	}
	for (let i = 0; i < 19; i++) await add();
	const id = randomUUID(),
		handle = f.api.beginTranscription(uid, id, true);
	handle.reserve(20);
	await add();
	assert.throws(
		() => handle.finish("succeeded", record(id)),
		(err) => err instanceof AccountError && err.status === 429,
	);
	handle.finish("failed");
	const untouched = randomUUID();
	assert.throws(
		() => f.api.beginTranscription(uid, untouched, true),
		(err) => err instanceof AccountError && err.status === 429,
	);
	assert.equal(f.api.transcriptionStatus(uid, untouched), null);
	const snapshot = (await f.request("GET", "export", undefined, owner)).body;
	assert.equal(snapshot.usage.usedSeconds, 0);
	assert.deepEqual(snapshot.monthlyUsage, []);
	assert.equal(snapshot.projects.length, 20);
	assert.ok(
		snapshot.projects.every(
			(p: { record: { project: { id: string } } }) =>
				p.record.project.id !== id,
		),
	);
	assert.equal(f.api.transcriptionStatus(uid, id), "failed");
});
test("concurrent save with the same project ID cannot be overwritten by recording completion", async (t) => {
	const f = setup(t),
		owner = await f.account(),
		uid = owner["x-firstcut-account"];
	const id = randomUUID(),
		handle = f.api.beginTranscription(uid, id, true);
	handle.reserve(9);
	const own = record(id, "Concurrent import");
	assert.equal(
		(
			await f.request(
				"PUT",
				`projects/${id}`,
				{ record: own, revision: 0 },
				owner,
			)
		).status,
		200,
	);
	assert.throws(
		() => handle.finish("succeeded", record(id, "Recording")),
		(err) => err instanceof AccountError && err.status === 409,
	);
	handle.finish("failed");
	const snapshot = (await f.request("GET", "export", undefined, owner)).body;
	assert.deepEqual(snapshot.projects, [{ record: own, revision: 1 }]);
	assert.equal(snapshot.usage.usedSeconds, 0);
	assert.deepEqual(snapshot.monthlyUsage, []);
});

test("queued recordings respect capacity, position, wait estimates, cancellation and worker ownership", async (t) => {
	const f = setup(t);
	const headers = await f.account();
	const uid = headers["x-firstcut-account"];
	const ids = Array.from({ length: 4 }, () => randomUUID());
	for (const id of ids)
		f.api
			.beginTranscription(uid, id, true, true)
			.enqueue("Test", "wav", 20, () => {});
	assert.throws(
		() => f.api.beginTranscription(uid, randomUUID(), true, true),
		/capacity/,
	);
	const first = f.api.claimRecording(),
		second = f.api.claimRecording();
	assert.ok(first && second);
	assert.equal(first.job.id, ids[0]);
	assert.equal(second.job.id, ids[1]);
	assert.equal(f.api.claimRecording(), undefined);
	const other = await f.account("test-legacy@example.invalid");
	assert.throws(
		() => f.api.beginTranscription(other["x-firstcut-account"], randomUUID()),
		/capacity/,
	);
	const waiting = () => f.api.queue.list(uid).find((j) => j.id === ids[2]);
	assert.equal(waiting()?.position, 1);
	assert.equal(waiting()?.waitSeconds, null);
	f.advance(5000);
	f.api.queue.progress(first.job.token, "transcribing", 25);
	f.api.queue.progress(second.job.token, "transcribing", 50);
	assert.equal(waiting()?.waitSeconds, 5);
	assert.equal(f.api.queue.cancel(uid, ids[2]) !== undefined, true);
	assert.equal(f.api.queue.list(uid).find((j) => j.id === ids[3])?.position, 1);
	first.handle.reserve(20);
	first.handle.finish("succeeded", record(ids[0]));
	const third = f.api.claimRecording();
	assert.equal(third?.job.id, ids[3]);
	assert.equal(
		(await f.request("GET", `projects/${ids[0]}`, undefined, headers)).body
			.revision,
		1,
	);
	assert.equal(
		(await f.request("DELETE", `projects/${ids[0]}`, { revision: 1 }, headers))
			.status,
		200,
	);
	assert.ok(!f.api.queue.list(uid).some((j) => j.id === ids[0]));
	assert.ok(f.api.queue.cancel(uid, ids[1]));
	assert.ok(f.api.queue.cancel(uid, ids[3]));
});

test("migrating a v3 database retains the account, job history and committed minutes", async (t) => {
	const f = setup(t);
	const owner = await f.account(),
		uid = owner["x-firstcut-account"];
	const id = randomUUID();
	const job = f.api.beginTranscription(uid, id);
	job.reserve(10);
	job.finish("succeeded");
	const db = new DatabaseSync(join(f.dir, "accounts.sqlite"));
	try {
		db.exec(
			"DROP TABLE desktop_usage; DROP TABLE owner_feedback; DROP TABLE publications; DROP TABLE tester_grants; DROP TABLE tester_codes; DROP TABLE billing_events; DROP TABLE subscriptions; DROP TABLE recording_queue; PRAGMA user_version=3",
		);
	} finally {
		db.close();
	}
	f.reopen();
	assert.equal(f.api.transcriptionStatus(uid, id), "succeeded");
	assert.equal(
		(await f.request("GET", "session", undefined, owner)).body.usage
			.usedSeconds,
		10,
	);
	assert.deepEqual(f.api.queue.list(uid), []);
});

test("tester links are single-use, email-bound and revocable without changing standard invitations", async (t) => {
	const f = setup(t);
	const issue = () => f.api.issueCode("tester", credentials.email);
	const register = (code: string, email = credentials.email) =>
		f.request("POST", "register", {
			email,
			password: credentials.password,
			code,
		});
	const expired = issue();
	f.advance(24 * 3600 * 1000 + 1);
	assert.equal((await register(expired)).status, 403);
	const replaced = issue();
	const next = issue();
	assert.equal((await register(replaced)).status, 403);
	assert.equal((await register(next, "different@example.test")).status, 403);
	assert.equal(f.api.endTest(credentials.email), true);
	assert.equal((await register(next)).status, 403);
	const token = issue();
	const res = await register(token);
	assert.equal(res.status, 200);
	assert.equal(res.body.usage.tester, true);
	assert.equal(res.body.usage.plan, "pro");
	assert.equal(res.body.usage.maxSeconds, 72000);
	assert.equal((await register(token)).status, 403);
	const id = res.body.account.id;
	f.reopen();
	assert.equal(f.api.billing.view(id).plan, "pro");
	assert.equal(f.api.endTest(credentials.email), true);
	assert.equal(f.api.billing.view(id).plan, "trial");
	assert.equal(f.api.billing.view(id).endsAt, null);
	const email = "ordinary@example.test";
	f.api.issueCode("tester", email);
	const ordinary = f.api.issueCode("invite", email);
	const trial = await f.request("POST", "register", {
		...credentials,
		email,
		code: ordinary,
		tester: true,
		tier: "pro",
	});
	assert.equal(trial.body.usage.plan, "trial");
});

test("Intel requires Pro, validates the owner's saved clip, protects revisions, export and removal", async (t) => {
	const f = setup(t);
	const guest = await f.account("trial@example.test");
	const signup = async (email: string) => {
		const res = await f.request("POST", "register", {
			...credentials,
			email,
			code: f.api.issueCode("tester", email),
		});
		return {
			cookie: res.cookie,
			"x-firstcut-account": String(res.body.account.id),
		};
	};
	const a = await signup("a@example.test"),
		b = await signup("b@example.test");
	const project = record();
	const item = {
		...project,
		project: {
			...project.project,
			status: "succeeded",
			moments: [{ id: "clip" }],
		},
		annotations: { clip: { status: "planned", tags: [], notes: "" } },
	};
	const path = `projects/${item.project.id}`;
	const first = {
		projectId: item.project.id,
		momentId: "clip",
		platform: "TikTok",
		published: "2026-01-21",
		url: "https://example.invalid/post",
		views: 300,
		likes: 2,
		comments: 1,
		shares: 0,
		retention: null,
		revision: 0,
	};
	assert.equal((await f.request("GET", "intel", undefined, guest)).status, 403);
	assert.equal((await f.request("PUT", "intel", first, guest)).status, 403);
	assert.equal((await f.request("PUT", "intel", first, a)).status, 404);
	assert.equal(
		(await f.request("PUT", path, { record: item, revision: 0 }, a)).status,
		200,
	);
	assert.equal((await f.request("PUT", "intel", first, b)).status, 404);
	for (const invalid of [
		{ url: "javascript:alert(1)" },
		{ url: "https://user:pass@example.org/" },
		{ views: -1 },
		{ shares: 1.5 },
		{ published: "2025-02-30" },
		{ published: "2040-01-01" },
		{ retention: 101 },
		{ platform: "unknown" },
		{ user_id: "a" },
	]) {
		assert.equal(
			(await f.request("PUT", "intel", { ...first, ...invalid }, a)).status,
			400,
		);
	}
	const saved = await f.request("PUT", "intel", first, a);
	assert.deepEqual(saved.body, [{ ...first, revision: 1 }]);
	assert.equal((await f.request("PUT", "intel", first, a)).status, 409);
	assert.deepEqual((await f.request("GET", "intel", undefined, b)).body, []);
	assert.deepEqual(
		(await f.request("GET", "export", undefined, a)).body.publications,
		saved.body,
	);
	assert.equal(
		(await f.request("DELETE", "intel", saved.body[0], b)).status,
		404,
	);
	f.reopen();
	assert.deepEqual(
		(await f.request("GET", "intel", undefined, a)).body,
		saved.body,
	);
	assert.equal(
		(
			await f.request(
				"PUT",
				path,
				{ record: { ...item, annotations: {} }, revision: 1 },
				a,
			)
		).status,
		200,
	);
	assert.deepEqual((await f.request("GET", "intel", undefined, a)).body, []);
	assert.equal(
		(await f.request("PUT", path, { record: item, revision: 2 }, a)).status,
		200,
	);
	assert.equal((await f.request("PUT", "intel", first, a)).status, 200);
	assert.equal(
		(await f.request("DELETE", path, { revision: 3 }, a)).status,
		200,
	);
	assert.deepEqual((await f.request("GET", "intel", undefined, a)).body, []);
});
