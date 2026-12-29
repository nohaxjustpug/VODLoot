import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { protectedStore } from "../desktop/protected-store.mjs";
import { createAccounts } from "../server/accounts.ts";
import {
	desktopSnapshot,
	readLegacyDesktop,
} from "../server/desktop-snapshot.ts";
import { publicationStore } from "../server/publications.ts";

process.env.FIRSTCUT_BILLING = "off";
const uid = randomUUID();
const email = "local@desktop.invalid";
const now = Date.UTC(2025, 10, 12);
function start(t: TestContext, initial?: Buffer) {
	let image = initial,
		writes = 0,
		fail = false;
	let db!: DatabaseSync, snapshot!: ReturnType<typeof desktopSnapshot>;
	const api = createAccounts(
		null,
		() => now,
		undefined,
		{},
		(connection) => {
			db = connection;
			snapshot = desktopSnapshot(db, {
				load: () => image,
				save: (bytes) => {
					if (fail) throw Error("Write unavailable");
					image = Buffer.from(bytes);
					writes++;
				},
			});
			return snapshot;
		},
	);
	t.after(() => api.close());
	return {
		db,
		api,
		persist: snapshot.persist,
		image: () => {
			assert(image);
			return image;
		},
		writes: () => writes,
		fail: () => {
			fail = true;
		},
	};
}
function seed(db: DatabaseSync) {
	db.prepare("INSERT INTO users VALUES(?,?,?,?)").run(
		uid,
		email,
		"a".repeat(32),
		"b".repeat(64),
	);
	db.prepare("INSERT INTO tester_grants VALUES(?)").run(uid);
}
function record(id: string) {
	return {
		version: 1,
		project: {
			id,
			name: "L'été 東京",
			text: "DROP TABLE users;",
			authorized: true,
			created: new Date(now).toISOString(),
			status: "succeeded",
			segments: [{ text: "Line" }],
			moments: [{ id: "first" }],
		},
		annotations: { first: { saved: true } },
		ratings: {},
	};
}
function count(db: DatabaseSync, table: string) {
	return db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;
}

test("desktop restart preserves projects, Intel and completed usage but releases interrupted work", (t) => {
	const first = start(t);
	seed(first.db);
	const id = randomUUID();
	const job = first.api.beginTranscription(uid, id, true, true);
	job.enqueue("Test", "wav", 20, () => {});
	const task = first.api.claimRecording();
	assert(task);
	const written = first.writes();
	first.api.queue.progress(task.job.token, "transcribing", 35);
	first.persist();
	assert.equal(first.writes(), written);
	task.handle.reserve(20);
	task.handle.finish("succeeded", record(id));
	const post = {
		projectId: id,
		momentId: "first",
		platform: "TikTok",
		published: "2025-11-10",
		views: 25,
		likes: 3,
		comments: 0,
		shares: 1,
		retention: 65,
		url: "",
		revision: 0,
	};
	publicationStore(first.db, () => now).change(uid, post, false);
	const next = randomUUID();
	const upload = first.api.beginTranscription(uid, next, true, true);
	upload.enqueue("Uploaded", "wav", 15, () => {});
	const active = first.api.claimRecording();
	assert(active);
	active.handle.reserve(15);
	const secret = "EXCLUDED_SENSITIVE_FIXTURE";
	first.db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(secret, uid, now);
	first.db
		.prepare("INSERT INTO access_codes VALUES('invite',?,?,?)")
		.run(email, secret, now);
	first.db
		.prepare("INSERT INTO owner_auth.desktop_devices VALUES(?,?,?)")
		.run(uid, secret, now);
	first.db
		.prepare(
			"INSERT INTO subscriptions(user_id,mode,status,revision,attempt) VALUES(?,'local','active',1,?)",
		)
		.run(uid, secret);
	first.db.prepare("INSERT INTO attempts VALUES(?,1,?)").run(secret, now);
	first.db
		.prepare("INSERT INTO owner_feedback VALUES(?,?,?,?,?,?)")
		.run(uid, now, secret, secret, secret, secret);
	first.db.prepare("UPDATE projects SET revision=2").run();
	first.persist();
	for (const token of [secret, upload.attempt, job.attempt])
		assert(!first.image().includes(token));
	const second = start(t, first.image());
	assert.equal(second.api.billing.view(uid).plan, "pro");
	assert.equal(second.api.hasOwner(), false);
	assert.equal(second.api.claimRecording(), undefined);
	assert.equal(second.api.transcriptionStatus(uid, next), "interrupted");
	assert.equal(second.api.transcriptionStatus(uid, id), "succeeded");
	assert.equal(
		second.db.prepare("SELECT seconds FROM usage WHERE month='2025-11'").get()
			?.seconds,
		20,
	);
	assert.equal(second.api.queue.list(uid).length, 2);
	assert.equal(
		second.db.prepare("SELECT stage FROM recording_queue WHERE id=?").get(next)
			?.stage,
		"done",
	);
	assert.deepEqual(
		JSON.parse(
			String(second.db.prepare("SELECT payload FROM projects").get()?.payload),
		),
		record(id),
	);
	assert.equal(
		second.db.prepare("SELECT revision FROM projects").get()?.revision,
		2,
	);
	assert.deepEqual(publicationStore(second.db, () => now).list(uid), [
		{ ...post, revision: 1 },
	]);
	for (const table of [
		"sessions",
		"access_codes",
		"owner_auth.desktop_devices",
		"subscriptions",
		"attempts",
		"owner_feedback",
	])
		assert.equal(count(second.db, table), 0);
	second.persist();
	assert.equal(second.writes(), 0);
	assert(second.api.endTest(email));
	assert.equal(start(t, second.image()).api.billing.view(uid).plan, "trial");
});

test("desktop rejects unknown tables, unexpected identities, malformed rows and corrupt snapshots atomically", (t) => {
	const first = start(t);
	seed(first.db);
	const handle = first.api.beginTranscription(uid, randomUUID());
	handle.reserve(5);
	handle.finish("succeeded");
	const valid = JSON.parse(first.image().toString());
	const rows = valid.rows;
	const projectId = randomUUID(),
		project = JSON.stringify(record(projectId));
	const entry = [uid, projectId, 1, project, Buffer.byteLength(project)];
	const corrupt = [
		Buffer.from("not JSON"),
		Buffer.from([255]),
		Buffer.from(JSON.stringify({ ...valid, version: 42 })),
		Buffer.from(JSON.stringify({ ...valid, sql: "DROP TABLE users" })),
		...[
			{ sessions: [[uid]] },
			{ users: [] },
			{ users: [...rows.users, ...rows.users] },
			{
				users: [
					[uid, "customer@example.invalid", "a".repeat(32), "b".repeat(64)],
				],
			},
			{ users: [[uid, email, "invalid", "b".repeat(64)]] },
			{ tester_grants: [[randomUUID()]] },
			{ projects: [entry, entry] },
			{ projects: [[...entry, "extra column"]] },
			{ projects: [[uid, projectId, 1, project, 7]] },
			{ projects: [[uid, projectId, 1, "{}", 2]] },
			{ usage: [[uid, "2025-11", 4]] },
			{ usage: [[uid, "2025-13", 5]] },
			{ usage: [[uid, "2025-11", -1]] },
			{ publications: [[uid, projectId, "first", "TikTok", "{}", 1]] },
			{
				recording_queue: [
					[uid, randomUUID(), "Test", "wav", 20, now, null, 0, null],
				],
			},
		].map((changes) =>
			Buffer.from(
				JSON.stringify({ version: 1, rows: { ...rows, ...changes } }),
			),
		),
	];
	// Use a fresh schema for each failed restore, including a duplicate
	// primary key that fails after some rows were already bound.
	for (const bytes of corrupt) {
		const api = createAccounts(
			null,
			() => now,
			undefined,
			{},
			(db) => {
				assert.throws(
					() =>
						desktopSnapshot(db, {
							load: () => bytes,
							save: () => assert.fail(),
						}),
					/Cannot restore/,
				);
				assert.equal(count(db, "users"), 0);
				assert.equal(count(db, "projects"), 0);
				assert.equal(db.isTransaction, false);
				return desktopSnapshot(db, {
					load: () => undefined,
					save: () => assert.fail(),
				});
			},
		);
		api.close();
	}
});

test("failed saves roll back usage and retain the previous encrypted-store input", (t) => {
	const first = start(t);
	seed(first.db);
	const job = first.api.beginTranscription(uid, randomUUID());
	job.reserve(12);
	const checkpoint = first.image();
	first.fail();
	assert.throws(() => job.finish("succeeded"), /Write unavailable/);
	assert.equal(count(first.db, "usage"), 0);
	assert.equal(first.image(), checkpoint);
	job.detach();
	const reopened = start(t, checkpoint);
	assert.equal(count(reopened.db, "usage"), 0);
});

test("legacy import reads one desktop account without rewriting the source or loading sessions", async (t) => {
	const f = start(t);
	seed(f.db);
	f.db
		.prepare("INSERT INTO sessions VALUES(?,?,?)")
		.run("legacy-secret", uid, now);
	f.db.prepare("INSERT INTO usage VALUES(?,?,?)").run(uid, "2025-11", 120);
	const directory = mkdtempSync(join(tmpdir(), "vodloot-legacy-fixture-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const path = join(directory, "fixture.sqlite");
	await backup(f.db, path);
	const old = new DatabaseSync(path, { readOnly: true });
	try {
		old.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
		const copy = readLegacyDesktop(old);
		assert(!copy.includes("legacy-secret"));
		assert.equal(count(old, "sessions"), 1);
		assert.equal(old.isTransaction, false);
		assert.equal(
			start(t, copy).db.prepare("SELECT seconds FROM usage").get()?.seconds,
			120,
		);
		assert.throws(() =>
			desktopSnapshot(old, { load: () => copy, save: () => assert.fail() }),
		);
	} finally {
		old.close();
	}
	f.db.prepare("UPDATE users SET email=?").run("somebody@example.invalid");
	assert.throws(() => readLegacyDesktop(f.db), /previous desktop/);
});

test("desktop local registration, encrypted save and automatic login on relaunch", async (t) => {
	const directory = realpathSync(
		mkdtempSync(join(tmpdir(), "vodloot-reopen-")),
	);
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const key = randomBytes(32).toString("hex");
	async function launch(register: boolean) {
		const { password, records } = protectedStore(directory, key);
		const api = createAccounts(null, Date.now, undefined, {}, (db) =>
			desktopSnapshot(db, records),
		);
		try {
			const code = register ? api.issueCode("invite", email) : undefined;
			const request = Object.assign(
				Readable.from([Buffer.from(JSON.stringify({ email, password, code }))]),
				{
					headers: {
						host: "localhost:5173",
						origin: "http://localhost:5173",
						"content-type": "application/json",
					},
					socket: { remoteAddress: "127.0.0.1" },
					url: register ? "/api/account/register" : "/api/account/login",
					method: "POST",
				},
			);
			let body = "",
				cookie = "";
			const response = {
				statusCode: 200,
				setHeader: (name: string, value: string) => {
					if (name === "Set-Cookie") cookie = value;
				},
				end: (value: string) => {
					body = value;
				},
			};
			await api.handle(
				request as unknown as IncomingMessage,
				response as unknown as ServerResponse,
			);
			assert.equal(response.statusCode, 200);
			const { account } = JSON.parse(body);
			assert.equal(account.email, email);
			assert(cookie);
			if (register) {
				const id = randomUUID();
				const job = api.beginTranscription(account.id, id, true);
				job.reserve(20);
				job.finish("succeeded", record(id));
			}
			const encrypted = readFileSync(join(directory, "projects.vls"));
			for (const value of [
				email,
				account.id,
				password,
				"DROP TABLE users;",
				cookie.split(";")[0].split("=")[1],
			])
				assert(!encrypted.includes(value));
			return {
				id: account.id,
				cookie,
				encrypted,
				usage: JSON.parse(body).usage,
			};
		} finally {
			api.close();
		}
	}
	const first = await launch(true),
		second = await launch(false);
	assert.equal(first.id, second.id);
	assert.notEqual(first.cookie, second.cookie);
	assert.equal(second.usage.usedSeconds, 20);
	assert.equal(second.usage.projects, 1);
	assert(first.encrypted.equals(second.encrypted));
});
