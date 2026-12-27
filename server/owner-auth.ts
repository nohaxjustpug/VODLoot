import { createHash, randomBytes } from "node:crypto";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

const challengeLifetime = 120_000;
const grantLifetime = 300_000;
const failedLimit = 5;

export function ownerAuth(
	db: DatabaseSync,
	directory: string,
	now: () => number,
) {
	const file = join(directory, "owner.sqlite");
	db.prepare("ATTACH DATABASE ? AS owner_auth").run(file);
	chmodSync(file, 0o600);
	db.exec(`
		CREATE TABLE IF NOT EXISTS owner_auth.binding (
			slot INTEGER PRIMARY KEY CHECK(slot=1), id TEXT NOT NULL
		);
		CREATE TABLE IF NOT EXISTS owner_auth.verification (
			session TEXT PRIMARY KEY, challenge TEXT UNIQUE NOT NULL,
			code_hash TEXT, deadline INTEGER NOT NULL, verified_until INTEGER NOT NULL DEFAULT 0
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
			"DELETE FROM owner_auth.verification; DELETE FROM owner_auth.failures",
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

	function prune() {
		db.prepare(`DELETE FROM owner_auth.verification WHERE (deadline<=? AND verified_until<=?)
			OR NOT EXISTS (SELECT 1 FROM main.sessions s JOIN owner_auth.binding b ON b.id=s.user_id WHERE s.digest=verification.session AND s.expires>?)`).run(
			now(),
			now(),
			now(),
		);
	}
	function challenge(session: string) {
		prune();
		const row = db
			.prepare(
				"SELECT challenge,deadline FROM owner_auth.verification WHERE session=?",
			)
			.get(session);
		if (row && Number(row.deadline) > now()) return String(row.challenge);
		const value = randomBytes(16).toString("hex");
		db.prepare(
			"INSERT OR REPLACE INTO owner_auth.verification(session,challenge,deadline) VALUES(?,?,?)",
		).run(session, value, now() + challengeLifetime);
		return value;
	}
	function authorize(value: string) {
		prune();
		const code = randomBytes(24).toString("base64url");
		const digest = createHash("sha256").update(code).digest("hex");
		const matched = db
			.prepare(`UPDATE owner_auth.verification SET code_hash=?
			WHERE challenge=? AND deadline>? AND verified_until=0`)
			.run(digest, value, now());
		if (!matched.changes)
			throw Error(
				"Open a fresh owner verification prompt in your signed-in browser.",
			);
		event("owner.code-issued");
		return code;
	}
	function expires(session: string) {
		return Number(
			db
				.prepare(
					"SELECT verified_until FROM owner_auth.verification WHERE session=? AND verified_until>?",
				)
				.get(session, now())?.verified_until ?? 0,
		);
	}
	function verify(session: string, value: unknown, code: unknown): number {
		const current = db
			.prepare("SELECT count,until FROM owner_auth.failures WHERE slot=1")
			.get();
		if (
			current &&
			Number(current.until) > now() &&
			Number(current.count) >= failedLimit
		)
			return 429;
		const digest =
			typeof code === "string" && /^[A-Za-z0-9_-]{32}$/.test(code)
				? createHash("sha256").update(code).digest("hex")
				: "";
		const cleared = db
			.prepare(`UPDATE owner_auth.verification SET code_hash=NULL,deadline=0,verified_until=?
			WHERE session=? AND challenge=? AND code_hash=? AND deadline>? AND verified_until=0`)
			.run(
				now() + grantLifetime,
				session,
				typeof value === "string" ? value : "",
				digest,
				now(),
			);
		if (!cleared.changes) {
			const continuing = current && Number(current.until) > now();
			db.prepare(
				"INSERT OR REPLACE INTO owner_auth.failures VALUES(1,?,?)",
			).run(
				continuing ? Number(current.count) + 1 : 1,
				continuing ? Number(current.until) : now() + grantLifetime,
			);
			event("owner.verification-failed");
			return 403;
		}
		db.exec("DELETE FROM owner_auth.failures");
		event("owner.verified");
		return 200;
	}
	return {
		ownerId,
		isOwner,
		designate,
		revoke,
		reset,
		challenge,
		authorize,
		expires,
		verify,
		event,
		events,
	};
}
