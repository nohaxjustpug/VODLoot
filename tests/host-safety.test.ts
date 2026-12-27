import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
	chmodSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	AccountError,
	accountDirectory,
	createAccounts,
} from "../server/accounts.ts";
import { isTls, localOrigin } from "../server/local-origin.ts";
import { capacity } from "../server/queue-store.ts";
import { recordingQueue } from "../server/recording-queue.ts";
import { recordingWorkPrefix } from "../server/recording-work.ts";

function workspace(t: TestContext) {
	const base = mkdtempSync(join(tmpdir(), "firstcut-host-check-"));
	const root = join(base, "application"),
		directory = join(base, "private");
	mkdirSync(root);
	mkdirSync(directory, { mode: 0o700 });
	t.after(() => rmSync(base, { recursive: true, force: true }));
	return { base, root, directory };
}

function sampleAccounts(directory: string, count = 1) {
	const api = createAccounts(directory);
	const db = new DatabaseSync(join(directory, "accounts.sqlite"));
	const users = Array.from({ length: count }, () => randomUUID());
	const insert = db.prepare(
		"INSERT INTO users(id,email,salt,password_hash) VALUES(?,?,'test-salt','test-hash')",
	);
	for (const id of users) insert.run(id, `${id}@example.invalid`);
	function enqueue(owner: string, id = randomUUID()) {
		const upload = api.beginTranscription(owner, id, true, true);
		upload.enqueue("Workshop", "wav", 20, () => {});
		return id;
	}
	function balance() {
		return Number(
			db
				.prepare(
					"SELECT COALESCE(SUM(seconds),0) AS n FROM transcription_jobs WHERE status='running'",
				)
				.get()?.n,
		);
	}
	return {
		api,
		db,
		users,
		enqueue,
		balance,
		close() {
			db.close();
			api.close();
		},
	};
}

test("the local service uses the direct peer and transport for its origin checks", () => {
	const req = {
		headers: {
			host: "127.0.0.1:44174",
			"x-forwarded-proto": "https",
			"x-forwarded-for": "127.0.0.1",
			"x-forwarded-host": "example.invalid",
		},
		socket: { remoteAddress: "192.0.2.1" },
	} as unknown as IncomingMessage;
	assert.equal(localOrigin(req), null);
	assert.equal(isTls(req), false);
	const direct = {
		...req,
		socket: { remoteAddress: "127.0.0.1" },
	} as unknown as IncomingMessage;
	assert.equal(localOrigin(direct), "http://127.0.0.1:44174");
});

test("workspace database and sidecars must have a single private location", (t) => {
	const { base, root, directory } = workspace(t);
	const source = join(base, "fixture");
	writeFileSync(source, "disposable", { mode: 0o600 });
	for (const name of [
		"accounts.sqlite",
		"accounts.sqlite-wal",
		"owner.sqlite",
		"ops.sqlite",
	]) {
		const file = join(directory, name);
		linkSync(source, file);
		assert.throws(() => accountDirectory(root, directory), Error, name);
		rmSync(file);
		symlinkSync(source, file);
		assert.throws(() => accountDirectory(root, directory), Error, name);
		rmSync(file);
	}
});

test("recording startup refuses shared scratch before performing cleanup", (t) => {
	const { directory } = workspace(t);
	const scratch = join(directory, "recording-work");
	mkdirSync(scratch, { mode: 0o700 });
	chmodSync(scratch, 0o750);
	assert.throws(
		() => recordingWorkPrefix(directory),
		/private|permission|recording work|owner.only/i,
	);
});

test("the global queue admits at most 16 jobs across accounts and gives canceled capacity back", (t) => {
	const { directory } = workspace(t);
	const { api, users, enqueue, close } = sampleAccounts(directory, 5);
	try {
		for (const uid of users.slice(0, 4)) {
			for (let i = 0; i < 4; i++) enqueue(uid);
		}
		const [first] = api.queue.list(users[0]);
		assert.throws(
			() => enqueue(users[4]),
			(e: unknown) => e instanceof AccountError && e.status === 429,
		);
		assert.equal(api.queue.list(users[4]).length, 0);
		assert.ok(api.queue.cancel(users[0], first.id));
		assert.ok(enqueue(users[4]));
	} finally {
		close();
	}
});

test("two interrupted worker retries keep one reservation and then release it on failure", (t) => {
	const { directory } = workspace(t);
	const {
		api,
		users: [uid],
		db,
		enqueue,
		balance,
		close,
	} = sampleAccounts(directory);
	try {
		const id = enqueue(uid);
		for (let i = 0; i < 3; i++) {
			const claim = api.claimRecording();
			assert.ok(claim);
			assert.equal(claim.job.id, id);
			claim.handle.reserve(20);
			api.queue.progress(claim.job.token, "transcribing", 35);
			assert.equal(balance(), 20);
			claim.handle.detach();
			api.queue.requeue(claim.job.token);
			const [job] = api.queue.list(uid);
			assert.equal(Reflect.get(job, "percent"), null);
			assert.equal(Reflect.get(job, "state"), i === 2 ? "failed" : "queued");
			assert.equal(balance(), i === 2 ? 0 : 20);
		}
		assert.equal(api.claimRecording(), undefined);
		assert.equal(db.prepare("SELECT 1 FROM usage").get(), undefined);
		assert.equal(db.prepare("SELECT 1 FROM projects").get(), undefined);
		assert.equal(enqueue(uid, id), id);
		assert.equal(api.claimRecording()?.job.id, id);
	} finally {
		close();
	}
});

test("a lost queue input fails without charging and unrelated scratch stays untouched", async (t) => {
	const { directory, root } = workspace(t);
	const {
		api,
		db,
		users: [uid],
		enqueue,
		balance,
		close,
	} = sampleAccounts(directory);
	const spool = join(directory, "recording-work");
	mkdirSync(spool, { mode: 0o700 });
	const stage = ".firstcut-backup-work";
	mkdirSync(join(spool, stage), { mode: 0o700 });
	writeFileSync(join(spool, `pending-${randomUUID()}`), "orphan", {
		mode: 0o600,
	});
	const id = enqueue(uid);
	const claim = api.claimRecording();
	assert.ok(claim);
	claim.handle.reserve(20);
	claim.handle.detach();
	api.queue.requeue(claim.job.token);
	const events: Array<[string, number]> = [];
	const service = recordingQueue(
		root,
		join(spool, "worker-"),
		api,
		(event, status) => events.push([event, status]),
	);
	try {
		const deadline = Date.now() + 5000;
		while (
			(api.transcriptionStatus(uid, id) === "running" ||
				readdirSync(spool).length > 1) &&
			Date.now() < deadline
		)
			await delay(15);
		assert.equal(api.transcriptionStatus(uid, id), "failed");
		assert.deepEqual(events, [["recording.import", 500]]);
		assert.equal(balance(), 0);
		assert.equal(db.prepare("SELECT 1 FROM usage").get(), undefined);
		assert.deepEqual(readdirSync(spool), [stage]);
		assert.ok(!JSON.stringify(api.queue.list(uid)).includes(spool));
	} finally {
		service.close();
		close();
	}
});

test("an unrelated directory is rejected without changing its permissions", (t) => {
	const { root, directory } = workspace(t);
	chmodSync(directory, 0o750);
	writeFileSync(join(directory, "unrelated.txt"), "disposable");
	assert.throws(() => accountDirectory(root, directory), /dedicated/i);
	assert.equal(statSync(directory).mode & 0o777, 0o750);
});

test("host capacity defaults are bounded and malformed values fail closed", () => {
	const variable = "FIRSTCUT_TEST_CAPACITY";
	const prior = process.env[variable];
	try {
		delete process.env[variable];
		assert.equal(capacity(variable, 1, 2), 1);
		process.env[variable] = "2";
		assert.equal(capacity(variable, 1, 2), 2);
		for (const value of ["", "0", "-1", "1.2", "one", "3", "100"]) {
			process.env[variable] = value;
			assert.throws(() => capacity(variable, 1, 2), /FIRSTCUT_TEST_CAPACITY/);
		}
	} finally {
		if (prior === undefined) delete process.env[variable];
		else process.env[variable] = prior;
	}
});

test("late worker callbacks cannot affect a retried recording or another account using the same project ID", (t) => {
	const { directory } = workspace(t);
	const {
		api,
		users: [alice, bob],
		enqueue,
		balance,
		close,
	} = sampleAccounts(directory, 2);
	try {
		const id = enqueue(alice);
		const first = api.claimRecording();
		assert.ok(first);
		first.handle.reserve(20);
		assert.ok(api.queue.cancel(alice, id));
		assert.equal(balance(), 0);
		assert.equal(enqueue(alice, id), id);
		assert.equal(enqueue(bob, id), id);
		const current = api.claimRecording();
		assert.ok(current);
		assert.equal(current.job.user_id, alice);
		current.handle.reserve(20);
		first.handle.finish("failed", undefined, "Expired worker result");
		api.queue.progress(first.job.token, "transcribing", 50);
		api.queue.requeue(first.job.token);
		assert.ok(
			!JSON.stringify(api.queue.list(alice)).includes("Expired worker result"),
		);
		assert.equal(api.transcriptionStatus(alice, id), "running");
		assert.equal(balance(), 20);
		assert.ok(api.queue.cancel(bob, id));
		assert.equal(api.transcriptionStatus(alice, id), "running");
		assert.equal(api.transcriptionStatus(bob, id), "canceled");
		assert.equal(balance(), 20);
		assert.ok(api.queue.cancel(alice, id));
		assert.equal(balance(), 0);
	} finally {
		close();
	}
});
