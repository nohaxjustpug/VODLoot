// Aggregate-only read-only audit of the currently installed private issuer.
// Sent via the already authenticated operator session. Never export rows.
import { DatabaseSync } from "node:sqlite";
import { lstatSync, realpathSync, existsSync } from "node:fs";
import { join } from "node:path";
const root = "/srv/vodloot/issuer-v1/accounts";
function check(ok) {
	if (!ok) throw Error("Check the private issuer storage and schema.");
}
function file(name) {
	const f = join(root, name);
	const st = lstatSync(f);
	check(
		realpathSync(f) === f &&
			st.isFile() &&
			st.nlink === 1 &&
			st.uid === process.getuid() &&
			!(st.mode & 0o077) &&
			st.size > 0,
	);
	return f;
}
function open(name) {
	const db = new DatabaseSync(file(name), { readOnly: true });
	db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
	check(
		db.prepare("PRAGMA integrity_check").get().integrity_check === "ok" &&
			!db.prepare("PRAGMA foreign_key_check").get(),
	);
	return db;
}
try {
	const db = open("accounts.sqlite");
	const control = open("owner.sqlite");
	const ops = open("ops.sqlite");
	check(db.prepare("PRAGMA user_version").get().user_version === 7);
	const user = db.prepare("SELECT 1 FROM users WHERE id=?");
	for (const row of control
		.prepare(
			"SELECT user_id AS id FROM desktop_devices UNION SELECT id FROM binding",
		)
		.iterate())
		check(user.get(row.id));
	for (const table of [
		"projects",
		"usage",
		"recording_queue",
		"transcription_jobs",
		"publications",
		"subscriptions",
		"billing_events",
	])
		check(!db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get());
	const results = {
		integrity: "ok",
		schema: 7,
		ownerDesignated: !!control.prepare("SELECT 1 FROM binding").get(),
		freeTesters: db.prepare("SELECT count(*) AS count FROM tester_grants").get()
			.count,
		protectedData: "account-only",
		backupEvidence: existsSync(join(root, "last-backup.json")),
		restoreEvidence: existsSync(join(root, "last-restore.json")),
	};
	for (const d of [ops, control, db]) d.close();
	console.log("VODLoot private database check", JSON.stringify(results));
} catch {
	console.error(
		"Review required. Database identities, permissions, integrity or contents did not pass.",
	);
	process.exitCode = 1;
}
