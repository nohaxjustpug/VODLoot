import assert from "node:assert/strict";
import {
	chmodSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { createAccounts } from "../server/accounts.ts";
import { generateBackupKey } from "../server/backup-envelope.ts";
import { backupEvidence } from "../server/backup-evidence.ts";
import { workspaceStatus } from "../server/operations.ts";
import {
	backupWorkspace,
	restoreWorkspace,
} from "../server/workspace-backup.ts";

function fixture(t: TestContext) {
	const base = mkdtempSync(join(tmpdir(), "firstcut-copy-test-"));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	const root = join(base, "app"),
		live = join(base, "live");
	mkdirSync(root);
	createAccounts(live).close();
	const archives = join(base, "archives"),
		keys = join(base, "keys");
	mkdirSync(archives, { mode: 0o700 });
	mkdirSync(keys, { mode: 0o700 });
	const keyFile = join(keys, "backup.key");
	generateBackupKey(root, [live, archives], keyFile);
	return {
		base,
		root,
		live,
		dbFile: join(live, "accounts.sqlite"),
		snapshot: join(archives, "snapshot.fcb"),
		keyFile,
		restored: join(base, "restored"),
	};
}

test("the operator status check accepts the migrated workspace and rejects unknown versions", (t) => {
	const f = fixture(t);
	assert.equal(workspaceStatus(f.root, f.live).schemaVersion, 7);
	const db = new DatabaseSync(f.dbFile);
	try {
		db.exec("PRAGMA user_version=8");
	} finally {
		db.close();
	}
	assert.throws(() => workspaceStatus(f.root, f.live), /database migrations/);
});

test("online backup includes committed WAL data and restores only the saved point in time", async (t) => {
	const f = fixture(t);
	const db = new DatabaseSync(f.dbFile);
	try {
		db.exec(
			"PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA foreign_keys=ON",
		);
		const user = db.prepare("INSERT INTO users VALUES(?,?,?,?)");
		user.run("one", "one@example.invalid", "test-salt", "test-hash");
		db.exec(
			"INSERT INTO usage VALUES('one','2026-12',19); INSERT INTO sessions VALUES('test-session','one',234); INSERT INTO access_codes VALUES('invite','sample@example.invalid','test-digest',456)",
		);
		db.exec(
			"INSERT INTO transcription_jobs(user_id,id,status,worker_pid,worker_started,attempt,month,seconds,updated_at) VALUES('one','job','running',1,'fixture','attempt','2026-12',11,456)",
		);
		db.exec(
			"INSERT INTO recording_queue(user_id,id,token,title,format,duration,submitted) VALUES('one','job','attempt','Private recording','wav',11,456)",
		);
		db.exec(
			"INSERT INTO subscriptions(user_id,mode,status,ends_at,revision,attempt,checkout) VALUES('one','stripe-test','active',9000000000000,2,'example','cs_test_demo')",
		);
		db.exec(`INSERT INTO tester_codes VALUES('invite','sample@example.invalid','test-digest');
  INSERT INTO tester_grants VALUES('one');
  INSERT INTO projects VALUES('one','project',1,'{}',2);
  INSERT INTO publications VALUES('one','project','clip','TikTok','{"views":30}',2);`);
		assert.ok(statSync(`${f.dbFile}-wal`).size > 0);
		await backupWorkspace(f.root, f.live, f.snapshot, f.keyFile);
		assert.equal(statSync(f.snapshot).mode & 0o777, 0o600);
		user.run("two", "two@example.invalid", "another-salt", "another-hash");
		const unchanged = readFileSync(f.snapshot);
		await assert.rejects(
			backupWorkspace(f.root, f.live, f.snapshot, f.keyFile),
		);
		assert.deepEqual(readFileSync(f.snapshot), unchanged);
		assert.ok(!unchanged.includes(Buffer.from("SQLite format 3")));
		assert.ok(!unchanged.includes(Buffer.from("one@example.invalid")));
		assert.ok(backupEvidence(f.live).lastBackupAt);
		assert.equal(backupEvidence(f.live).lastRestoreAt, null);
		await restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
			keyFile: f.keyFile,
		});
		assert.ok(backupEvidence(f.live).lastRestoreAt);
		assert.equal(statSync(f.restored).mode & 0o777, 0o700);
		assert.deepEqual(readdirSync(f.restored), ["accounts.sqlite"]);
		const restoredFile = join(f.restored, "accounts.sqlite");
		assert.equal(statSync(restoredFile).mode & 0o777, 0o600);
		const restored = new DatabaseSync(restoredFile, { readOnly: true });
		try {
			assert.deepEqual(
				restored
					.prepare("SELECT id FROM users")
					.all()
					.map((r) => r.id),
				["one"],
			);
			assert.equal(
				restored.prepare("SELECT * FROM tester_codes").get(),
				undefined,
			);
			assert.equal(
				restored.prepare("SELECT user_id FROM tester_grants").get()?.user_id,
				"one",
			);
			assert.equal(
				restored.prepare("SELECT payload FROM publications").get()?.payload,
				'{"views":30}',
			);
			assert.equal(
				restored.prepare("SELECT seconds FROM usage").get()?.seconds,
				19,
			);
			assert.equal(
				restored.prepare("SELECT status FROM transcription_jobs").get()?.status,
				"interrupted",
			);
			assert.equal(
				restored.prepare("SELECT title FROM recording_queue").get(),
				undefined,
			);
			assert.equal(
				restored.prepare("SELECT status FROM subscriptions").get()?.status,
				"pending",
			);
			assert.equal(
				restored.prepare("SELECT ends_at FROM subscriptions").get()?.ends_at,
				null,
			);
			assert.equal(
				db.prepare("SELECT status FROM subscriptions").get()?.status,
				"active",
			);
			assert.equal(
				restored.prepare("SELECT digest FROM sessions").get(),
				undefined,
			);
			assert.equal(
				restored.prepare("SELECT digest FROM access_codes").get(),
				undefined,
			);
		} finally {
			restored.close();
		}
		assert.equal(
			db.prepare("SELECT status FROM transcription_jobs").get()?.status,
			"running",
		);
		assert.equal(
			db.prepare("SELECT digest FROM sessions").get()?.digest,
			"test-session",
		);
		assert.equal(
			db.prepare("SELECT digest FROM access_codes").get()?.digest,
			"test-digest",
		);
		await assert.rejects(
			restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
				keyFile: f.keyFile,
			}),
		);
		assert.deepEqual(readFileSync(f.snapshot), unchanged);
	} finally {
		db.close();
	}
});

test("restore validates format, exact schema, compatible version and foreign keys before publication", async (t) => {
	const f = fixture(t);
	copyFileSync(f.dbFile, f.snapshot);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
			keyFile: f.keyFile,
		}),
		/older trusted/,
	);
	const alter = (sql: string) => {
		const db = new DatabaseSync(f.snapshot);
		try {
			db.exec(sql);
		} finally {
			db.close();
		}
	};
	alter("PRAGMA user_version=999");
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, { legacy: true }),
		/version/,
	);
	assert.equal(existsSync(f.restored), false);
	alter(
		"PRAGMA user_version=2; CREATE TRIGGER unrelated AFTER DELETE ON sessions BEGIN DELETE FROM users; END",
	);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, { legacy: true }),
		/schema/,
	);
	assert.equal(existsSync(f.restored), false);
	rmSync(f.snapshot);
	copyFileSync(f.dbFile, f.snapshot);
	alter(
		"PRAGMA foreign_keys=OFF; INSERT INTO usage VALUES('orphan','2026-12',10)",
	);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, { legacy: true }),
		/integrity|foreign-key/,
	);
	assert.equal(existsSync(f.restored), false);
	assert.ok(!readdirSync(f.base).some((n) => n.startsWith(".firstcut-")));
});

test("copy commands protect served paths, the source directory and existing targets", async (t) => {
	const f = fixture(t);
	const alias = join(f.base, "served-alias");
	symlinkSync(f.root, alias, "dir");
	await assert.rejects(
		backupWorkspace(f.root, f.live, join(alias, "snap")),
		/outside/,
	);
	await assert.rejects(
		backupWorkspace(f.root, f.live, join(f.live, "snap")),
		/outside/,
	);
	await backupWorkspace(f.root, f.live, f.snapshot, f.keyFile);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, join(alias, "new")),
		/outside/,
	);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, join(f.live, "nested")),
		/outside/,
	);
	const emptyLive = join(f.base, "empty-live");
	mkdirSync(emptyLive);
	const liveAlias = join(f.base, "live-alias");
	symlinkSync(emptyLive, liveAlias, "dir");
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, join(liveAlias, "new"), emptyLive),
		/outside/,
	);
	mkdirSync(f.restored);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
			keyFile: f.keyFile,
		}),
	);
	assert.deepEqual(readdirSync(f.restored), []);
});

test("restoring an older database permits normal app migrations", async (t) => {
	const f = fixture(t);
	const db = new DatabaseSync(f.dbFile);
	try {
		db.exec(
			"DROP TABLE desktop_usage; DROP TABLE owner_feedback; DROP TABLE publications; DROP TABLE tester_grants; DROP TABLE tester_codes; DROP TABLE billing_events; DROP TABLE subscriptions; DROP TABLE recording_queue; DROP TABLE transcription_jobs; DROP TABLE access_codes; PRAGMA user_version=1",
		);
		db.exec(
			"INSERT INTO users VALUES('legacy','legacy@example.invalid','s','h')",
		);
	} finally {
		db.close();
	}
	await backupWorkspace(f.root, f.live, f.snapshot, f.keyFile);
	await restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
		keyFile: f.keyFile,
	});
	createAccounts(f.restored).close();
	const migrated = new DatabaseSync(join(f.restored, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		assert.equal(migrated.prepare("SELECT id FROM users").get()?.id, "legacy");
		assert.ok(
			Number(migrated.prepare("PRAGMA user_version").get()?.user_version) >= 3,
		);
	} finally {
		migrated.close();
	}
});

test("encrypted snapshots verify the key and archive before publishing a restore", async (t) => {
	const f = fixture(t);
	await backupWorkspace(f.root, f.live, f.snapshot, f.keyFile);
	const other = join(f.base, "keys", "other.key");
	generateBackupKey(f.root, [f.live], other);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
			keyFile: other,
		}),
	);
	assert.equal(existsSync(f.restored), false);
	assert.equal(backupEvidence(f.live).lastRestoreAt, null);
	const content = readFileSync(f.snapshot);
	content[content.length - 1] ^= 1;
	writeFileSync(f.snapshot, content);
	await assert.rejects(
		restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
			keyFile: f.keyFile,
		}),
	);
	assert.equal(existsSync(f.restored), false);
	assert.deepEqual(readdirSync(join(f.live, "recording-work")), []);
	assert.ok(
		!readdirSync(f.base).some((name) => name.startsWith(".firstcut-restore-")),
	);
});
test("backup refuses missing, colocated, linked or readable keys", async (t) => {
	const f = fixture(t);
	await assert.rejects(
		backupWorkspace(f.root, f.live, f.snapshot, ""),
		/FIRSTCUT_BACKUP_KEY_FILE/,
	);
	const misplaced = join(f.base, "archives", "backup.key");
	copyFileSync(f.keyFile, misplaced);
	await assert.rejects(
		backupWorkspace(f.root, f.live, f.snapshot, misplaced),
		/outside/,
	);
	const alias = join(f.base, "keys", "alias");
	symlinkSync(f.keyFile, alias);
	await assert.rejects(backupWorkspace(f.root, f.live, f.snapshot, alias));
	chmodSync(f.keyFile, 0o644);
	await assert.rejects(
		backupWorkspace(f.root, f.live, f.snapshot, f.keyFile),
		/0600/,
	);
	assert.equal(existsSync(f.snapshot), false);
});

test("version 5 Starter archives restore through the Pro migration without upgrading users", async (t) => {
	const f = fixture(t);
	const db = new DatabaseSync(f.dbFile);
	const { billingSchema } = await import("../server/billing.ts");
	db.exec(
		"DROP TABLE tester_codes; DROP TABLE tester_grants; DROP TABLE desktop_usage; DROP TABLE owner_feedback; DROP TABLE publications; DROP TABLE billing_events; DROP TABLE subscriptions;",
	);
	db.exec(billingSchema);
	db.exec(`INSERT INTO users VALUES ('legacy','legacy@example.invalid','s','h');
	INSERT INTO subscriptions(user_id,mode,status,ends_at,revision,attempt) VALUES ('legacy','local','active',4102444800000,1,'old');
	PRAGMA user_version=5;`);
	db.close();
	await backupWorkspace(f.root, f.live, f.snapshot, f.keyFile);
	await restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
		keyFile: f.keyFile,
	});
	const api = createAccounts(f.restored);
	api.close();
	const copy = new DatabaseSync(join(f.restored, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		assert.equal(
			copy.prepare("SELECT tier FROM subscriptions").get()?.tier,
			"starter",
		);
		assert.equal(copy.prepare("SELECT * FROM tester_grants").get(), undefined);
		assert.equal(copy.prepare("PRAGMA user_version").get()?.user_version, 7);
	} finally {
		copy.close();
	}
});

test("a v6 account backup restores through the feedback migration without copying owner or device access", async (t) => {
	const f = fixture(t);
	const db = new DatabaseSync(f.dbFile);
	db.exec(
		"DROP TABLE owner_feedback;DROP TABLE desktop_usage;PRAGMA user_version=6;INSERT INTO users VALUES('a','a@example.invalid','s','h');INSERT INTO tester_grants VALUES('a')",
	);
	db.close();
	await backupWorkspace(f.root, f.live, f.snapshot, f.keyFile);
	await restoreWorkspace(f.root, f.snapshot, f.restored, f.live, {
		keyFile: f.keyFile,
	});
	// Restore preserves the snapshot version until the first private service startup.
	createAccounts(f.restored).close();
	const restored = new DatabaseSync(join(f.restored, "accounts.sqlite"));
	try {
		assert.equal(
			restored.prepare("PRAGMA user_version").get()?.user_version,
			7,
		);
		assert.equal(
			restored.prepare("SELECT count(*) AS n FROM owner_feedback").get()?.n,
			0,
		);
		assert.equal(
			restored.prepare("SELECT count(*) AS n FROM desktop_usage").get()?.n,
			0,
		);
		assert.equal(
			restored.prepare("SELECT count(*) AS n FROM tester_grants").get()?.n,
			1,
		);
		assert.equal(
			restored
				.prepare(
					"SELECT count(*) AS n FROM sqlite_schema WHERE name IN ('binding','desktop_devices')",
				)
				.get()?.n,
			0,
		);
	} finally {
		restored.close();
	}
});
