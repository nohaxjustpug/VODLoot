import { chmodSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

const grantLifetime = 300_000;
const failedLimit = 5;

export function ownerAuth(
	db: DatabaseSync,
	directory: string | null,
	now: () => number,
) {
	const file =
		directory === null ? ":memory:" : join(directory, "owner.sqlite");
	db.prepare("ATTACH DATABASE ? AS owner_auth").run(file);
	if (directory !== null) chmodSync(file, 0o600);
	db.exec(`
		CREATE TABLE IF NOT EXISTS owner_auth.binding (
			slot INTEGER PRIMARY KEY CHECK(slot=1), id TEXT NOT NULL
		);
		CREATE TABLE IF NOT EXISTS owner_auth.password_grants (
            session TEXT PRIMARY KEY, verified_until INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS owner_auth.failures (
			slot INTEGER PRIMARY KEY CHECK(slot=1), count INTEGER NOT NULL, until INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS owner_auth.events (
			id INTEGER PRIMARY KEY, at INTEGER NOT NULL, event TEXT NOT NULL
		);
	`);

	function ownerId() {
		return db.prepare("SELECT id FROM owner_auth.binding WHERE slot=1").get()
			?.id;
	}
	function isOwner(id: string) {
		return ownerId() === id;
	}
	function event(name: string) {
		db.prepare("INSERT INTO owner_auth.events(at,event) VALUES(?,?)").run(
			now(),
			name,
		);
		db.prepare(
			"DELETE FROM owner_auth.events WHERE id <= (SELECT max(id)-200 FROM owner_auth.events) OR at < ?",
		).run(now() - 30 * 86400000);
	}
	function events() {
		return db
			.prepare(
				"SELECT at,event FROM owner_auth.events WHERE at>=? ORDER BY id DESC LIMIT 40",
			)
			.all(now() - 30 * 86400000)
			.map((row) => ({ at: Number(row.at), event: String(row.event) }));
	}
	function reset() {
		db.exec(
			"DELETE FROM owner_auth.password_grants; DELETE FROM owner_auth.failures",
		);
	}
	function revoke() {
		const id = ownerId();
		if (!id) throw Error("No owner is designated.");
		db.prepare("DELETE FROM main.sessions WHERE user_id=?").run(id);
		reset();
		db.exec("DELETE FROM owner_auth.binding");
		event("owner.revoked");
	}
	function designate(id: string) {
		if (ownerId())
			throw Error(
				"An owner is already designated. Revoke that designation before selecting another account.",
			);
		db.prepare("DELETE FROM main.sessions WHERE user_id=?").run(id);
		db.prepare("INSERT INTO owner_auth.binding VALUES(1,?)").run(id);
		reset();
		event("owner.designated");
	}

	// A password grant is never inferred from the email or from an outstanding
	// approval created by an older host. Check the live binding on every read.
	function expires(session: string) {
		const at = now();
		return Number(
			db
				.prepare(`
          SELECT min(g.verified_until,s.expires) AS expiry FROM owner_auth.password_grants g
          JOIN main.sessions s ON g.session=s.digest JOIN owner_auth.binding b ON b.id=s.user_id
          WHERE g.session=? AND g.verified_until>? AND s.expires>?
        `)
				.get(session, at, at)?.expiry ?? 0,
		);
	}
	function grant(session: string) {
		const at = now();
		db.prepare(`DELETE FROM owner_auth.password_grants WHERE verified_until<=?
          OR NOT EXISTS (SELECT 1 FROM main.sessions s WHERE s.digest=password_grants.session AND s.expires>?)`).run(
			at,
			at,
		);
		const result = db
			.prepare(`INSERT INTO owner_auth.password_grants(session,verified_until)
          SELECT s.digest,? FROM main.sessions s JOIN owner_auth.binding b ON b.id=s.user_id
          WHERE s.digest=? AND s.expires>?`)
			.run(at + grantLifetime, session, at);
		if (!result.changes) throw Error("Owner session unavailable.");
		db.exec("DELETE FROM owner_auth.failures");
		event("owner.verified");
	}
	function throttled() {
		return !!db
			.prepare(
				"SELECT 1 FROM owner_auth.failures WHERE slot=1 AND until>? AND count>=?",
			)
			.get(now(), failedLimit);
	}
	function failed() {
		const at = now();
		db.prepare(`INSERT INTO owner_auth.failures VALUES(1,1,?) ON CONFLICT(slot) DO UPDATE SET
        count=CASE WHEN until>? THEN count+1 ELSE 1 END, until=CASE WHEN until>? THEN until ELSE excluded.until END`).run(
			at + grantLifetime,
			at,
			at,
		);
		event("owner.verification-failed");
	}
	return {
		ownerId,
		isOwner,
		designate,
		revoke,
		reset,
		expires,
		grant,
		throttled,
		failed,
		event,
		events,
	};
}
