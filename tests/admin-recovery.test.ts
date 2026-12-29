import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
	chmodSync,
	existsSync,
	linkSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	truncateSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { openForms } from "../deploy/admin-forms.ts";
import { openPasskeys } from "../deploy/admin-passkeys.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";

const cli = resolve(import.meta.dirname, "../deploy/admin-recovery.mjs");
const note = "Confidential test note";
const email = "admin-backup-test@example.invalid";
const submitted = {
	id: "request-1",
	form_id: "6b31d7d1d8797993a89a9e03",
	created_at: "2025-02-01T16:10:20Z",
	data: {
		email,
		consent: "Email me about testing VODLoot and my invitation.",
		platform: "mac",
		mac: "apple-silicon",
	},
};
const unsupported = process.platform === "win32" || process.getuid?.() === 0;
const enabled = {
	skip: unsupported
		? "Requires the private non-root Mac or Linux operator environment."
		: false,
};
function database(file: string, action: (db: DatabaseSync) => void) {
	const db = new DatabaseSync(file);
	try {
		action(db);
	} finally {
		db.close();
	}
}

function fixture(t: TestContext) {
	const temp = mkdtempSync(join(realpathSync(tmpdir()), "vl-admin-backup-"));
	t.after(() => rmSync(temp, { recursive: true, force: true }));
	const data = join(temp, "data"),
		archive = join(temp, "private.fcb"),
		target = join(temp, "restored");
	mkdirSync(data, { mode: 0o700 });
	const passkeys = join(data, "passkeys.db"),
		forms = join(data, "forms.db");
	const secret = randomBytes(32).toString("hex");
	const key = randomBytes(32).toString("hex");
	openPasskeys(passkeys, null).close();
	const credential = Buffer.from("synthetic credential");
	database(passkeys, (db) =>
		db
			.prepare("INSERT INTO owner_passkey VALUES(1,'handle','opaque-id',?,17)")
			.run(credential),
	);
	const inbox = openForms(forms, secret);
	const rows = [
		submitted,
		...["failed", "unknown", "sending", "removed"].map((id) => ({
			...submitted,
			id,
			data: { ...submitted.data, email: `${id}@example.invalid` },
		})),
	];
	inbox.seed(rows);
	for (const row of inbox.list().requests) {
		const [kind] = row.email.split("@");
		if (kind === "removed") {
			inbox.update({ id: row.id, version: row.version, remove: true });
			continue;
		}
		const task = inbox.reserve(
			{
				id: row.id,
				version: row.version,
				review: "approved",
				sentAt: null,
				followedUp: false,
				notes: note,
			},
			new Map(),
		);
		if (kind !== "sending")
			inbox.settle(
				task,
				kind === "failed" || kind === "unknown" ? kind : "sent",
			);
	}
	const before = inbox.list();
	t.after(() => inbox.close());
	function run(args: string[], input = key, expected = 0) {
		const result = spawnSync(process.execPath, [cli, ...args], {
			input,
			encoding: "utf8",
			timeout: 15000,
		});
		for (const hidden of [
			email,
			note,
			key,
			secret,
			credential.toString(),
			data,
		]) {
			assert.ok(
				!result.stdout.includes(hidden) && !result.stderr.includes(hidden),
			);
		}
		assert.equal(result.status, expected, result.stderr);
		if (expected !== 0) {
			assert.match(result.stderr, /^Admin recovery failed\. /);
			assert.equal(result.stdout, "");
			return;
		}
		assert.equal(result.stderr, "");
		return JSON.parse(result.stdout);
	}
	function fail(args: string[], input = key) {
		return run(args, input, 1);
	}
	const backup = ["backup", data, archive];
	const verify = ["verify", archive];
	return {
		data,
		archive,
		forms,
		passkeys,
		temp,
		target,
		secret,
		key,
		credential,
		before,
		rows,
		backup,
		verify,
		run,
		fail,
	};
}

test(
	"standalone admin archive restores both databases in memory and never exports a secret",
	enabled,
	(t) => {
		const { run, backup, verify, key, archive, temp, data } = fixture(t);
		const initial = run(backup, `${key}\n`);
		const bytes = readFileSync(archive);
		assert.deepEqual(initial, {
			version: 1,
			when: initial.when,
			passkeys: 1,
			requests: 4,
			sent: 1,
			sha256: createHash("sha256").update(bytes).digest("hex"),
		});
		assert.ok(Date.now() - initial.when < 60000);
		assert.deepEqual(run(verify), initial);
		assert.equal(lstatSync(archive).mode & 0o777, 0o600);
		assert.deepEqual(readdirSync(temp).sort(), ["data", "private.fcb"]);
		assert.deepEqual(readdirSync(data).sort(), ["forms.db", "passkeys.db"]);
		for (const text of [
			key,
			email,
			note,
			"SQLite format 3",
			"synthetic credential",
		])
			assert.ok(!bytes.includes(text));
		const another = run(["backup", data, join(temp, "next.fcb")]);
		assert.notEqual(another.sha256, initial.sha256);
	},
);

test(
	"offline restore preserves passkey counters, review notes, sent dates, uncertainty and removals without changing the source",
	enabled,
	(t) => {
		const {
			run,
			fail,
			before,
			backup,
			secret,
			archive,
			target,
			temp,
			credential,
			data,
			rows,
		} = fixture(t);
		const summary = run(backup);
		try {
			assertEncryptedVolume(temp);
		} catch {
			fail(["restore", archive, target]);
			assert.equal(existsSync(target), false);
			t.diagnostic(
				"Unverified volume correctly blocked file restore. Run on LUKS or FileVault for the full restore exercise.",
			);
			return;
		}
		const restore = ["restore", archive, target];
		assert.deepEqual(run(restore), summary);
		assert.equal(lstatSync(target).mode & 0o777, 0o700);
		for (const file of ["forms.db", "passkeys.db"])
			assert.equal(lstatSync(join(target, file)).mode & 0o777, 0o600);
		fail(restore);
		fail(["restore", archive, data]);
		const store = openForms(join(target, "forms.db"), secret);
		try {
			store.seed(rows);
			assert.deepEqual(store.list(), before);
			const request = before.requests.find((x) => x.email === email);
			assert.ok(request?.sentAt);
			for (const row of before.requests.filter(
				(row) => row.delivery !== "failed",
			)) {
				assert.throws(
					() =>
						store.reserve(
							{
								id: row.id,
								version: row.version,
								review: "approved",
								sentAt: null,
								followedUp: false,
								notes: "",
							},
							new Map(),
						),
					{ status: 409 },
				);
			}
		} finally {
			store.close();
		}
		const restoredPasskeys = join(target, "passkeys.db");
		const keys = openPasskeys(restoredPasskeys, null);
		assert.equal(keys.enrolled(), true);
		keys.close();
		database(restoredPasskeys, (db) => {
			const row = db.prepare("SELECT * FROM owner_passkey WHERE slot=1").get();
			assert.equal(row?.counter, 17);
			assert.deepEqual(Buffer.from(row?.publicKey as Uint8Array), credential);
		});
		t.diagnostic(
			"Protected fresh-directory restore and independent reopen passed.",
		);
	},
);

test(
	"wrong keys, malformed input, edits and truncated archives never produce a restore directory",
	enabled,
	(t) => {
		const { archive, run, backup, key, verify, fail, target } = fixture(t);
		run(backup);
		const bytes = readFileSync(archive);
		for (const bad of [
			"",
			key.slice(0, -2),
			`${key}AA`,
			`${key}\n\n`,
			randomBytes(32).toString("hex"),
		])
			fail(verify, bad);
		for (const index of [0, 18, 36, 120, bytes.length - 1]) {
			const altered = Buffer.from(bytes);
			altered[index] ^= 1;
			writeFileSync(archive, altered);
			fail(["restore", archive, target]);
			assert(!existsSync(target));
		}
		truncateSync(archive, 32);
		fail(verify);
	},
);

test(
	"refuses linked or exposed source and archive paths, existing outputs and extra arguments",
	enabled,
	(t) => {
		const { archive, forms, temp, run, backup, verify, fail } = fixture(t);
		chmodSync(forms, 0o644);
		fail(backup);
		chmodSync(forms, 0o600);
		const alias = join(temp, "linked");
		linkSync(forms, alias);
		fail(backup);
		rmSync(alias);
		symlinkSync(forms, alias);
		fail(["backup", alias, archive]);
		assert(!existsSync(archive));
		run(backup);
		const bytes = readFileSync(archive);
		fail(backup);
		fail([...verify, "unused"]);
		const link = join(temp, "archive-link");
		symlinkSync(archive, link);
		fail(["verify", link]);
		chmodSync(archive, 0o644);
		fail(verify);
		assert.deepEqual(readFileSync(archive), bytes);
	},
);

test(
	"missing enrollment, unrecognized schema or inconsistent sent records stop backup publication",
	enabled,
	(t) => {
		const { backup, archive, forms, passkeys, fail } = fixture(t);
		database(forms, (db) => db.exec("CREATE TABLE extra(n integer)"));
		fail(backup);
		database(forms, (db) =>
			db.exec("DROP TABLE extra; UPDATE requests SET sentAt=NULL"),
		);
		fail(backup);
		database(forms, (db) =>
			db.exec(
				"UPDATE requests SET sentAt=123 WHERE id IN(SELECT requestId FROM invite_mail WHERE state='sent')",
			),
		);
		database(passkeys, (db) => db.exec("DELETE FROM owner_passkey"));
		fail(backup);
		assert(!existsSync(archive));
	},
);

test(
	"a private pipe can wait for the operator key store without exposing the key in argv",
	enabled,
	(t) => {
		const { run, backup, archive, key } = fixture(t);
		const expected = run(backup);
		const result = spawnSync(
			"/bin/bash",
			[
				"-c",
				'set -o pipefail; (sleep 0.2; cat) | "$1" "$2" verify "$3"',
				"test",
				process.execPath,
				cli,
				archive,
			],
			{
				encoding: "utf8",
				input: key,
				timeout: 10000,
				env: { PATH: "/usr/bin:/bin" },
			},
		);
		assert.equal(result.status, 0, result.stderr);
		assert.deepEqual(JSON.parse(result.stdout), expected);
	},
);
