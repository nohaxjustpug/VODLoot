import type { DatabaseSync } from "node:sqlite";
import { LicenseError } from "./licensing.ts";

export const sharedSchema = `
CREATE TABLE owner_feedback(
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 at INTEGER NOT NULL,worked TEXT NOT NULL,obstacle TEXT NOT NULL,
 change_request TEXT NOT NULL,next_use TEXT NOT NULL
);
CREATE TABLE desktop_usage(
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,month TEXT NOT NULL,
 seconds INTEGER NOT NULL,projects INTEGER NOT NULL,PRIMARY KEY(user_id,month)
);`;

export function sharedInsights(db: DatabaseSync, now: () => number) {
	function prune() {
		db.prepare("DELETE FROM owner_feedback WHERE at<=?").run(
			now() - 90 * 86400000,
		);
		db.prepare("DELETE FROM desktop_usage WHERE month < ?").run(
			new Date(
				Date.UTC(
					new Date(now()).getUTCFullYear(),
					new Date(now()).getUTCMonth() - 5,
					1,
				),
			)
				.toISOString()
				.slice(0, 7),
		);
	}
	function read(user: string) {
		prune();
		const data = {
			feedback: db
				.prepare(
					"SELECT at,worked,obstacle,change_request AS 'change',next_use FROM owner_feedback WHERE user_id=?",
				)
				.get(user),
			snapshots: db
				.prepare(
					"SELECT month,seconds,projects FROM desktop_usage WHERE user_id=? ORDER BY month",
				)
				.all(user),
		};
		return data.feedback || data.snapshots.length ? data : undefined;
	}
	function submit(
		user: string,
		input: Record<string, unknown>,
		desktop = false,
	) {
		const invalid = () =>
			new LicenseError(400, "Check your answers before sharing.");
		if (input.action === "clear" && !desktop) {
			db.prepare("DELETE FROM owner_feedback WHERE user_id=?").run(user);
			db.prepare("DELETE FROM desktop_usage WHERE user_id=?").run(user);
			return { cleared: true };
		}
		if (input.action !== "share") throw invalid();
		const text = (key: string) => {
			const v = input[key] ?? "";
			if (typeof v !== "string" || v.length > 1000 || v.includes("\0"))
				throw invalid();
			return v.trim();
		};
		const worked = text("worked"),
			obstacle = text("obstacle"),
			change = text("change"),
			next = text("next_use");
		if (!["", "yes", "no", "unsure"].includes(next)) throw invalid();
		const snapshot = desktop && input.includeUsage === true;
		if (snapshot) {
			const { month, seconds, projects } = input;
			if (
				month !== new Date(now()).toISOString().slice(0, 7) ||
				typeof seconds !== "number" ||
				!Number.isSafeInteger(seconds) ||
				seconds < 0 ||
				seconds > 31 * 86400 ||
				typeof projects !== "number" ||
				!Number.isSafeInteger(projects) ||
				projects < 0 ||
				projects > 100000
			)
				throw invalid();
			db.prepare("INSERT OR REPLACE INTO desktop_usage VALUES(?,?,?,?)").run(
				user,
				month,
				seconds,
				projects,
			);
		}
		if (worked || obstacle || change || next)
			db.prepare(
				"INSERT OR REPLACE INTO owner_feedback VALUES(?,?,?,?,?,?)",
			).run(user, now(), worked, obstacle, change, next);
		else if (!snapshot) throw invalid();
		return { shared: true };
	}
	return { read, submit, prune };
}
