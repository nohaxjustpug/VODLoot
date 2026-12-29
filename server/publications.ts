import type { DatabaseSync } from "node:sqlite";
import { type Publication, platforms, postLink } from "../src/intel-model.ts";

export const proSchema = `
 ALTER TABLE subscriptions ADD COLUMN tier TEXT NOT NULL DEFAULT 'starter' CHECK(tier IN ('starter','pro'));
 CREATE TABLE tester_codes(
   kind TEXT NOT NULL CHECK(kind='invite'), email TEXT NOT NULL, digest TEXT PRIMARY KEY,
   FOREIGN KEY(kind,email) REFERENCES access_codes(kind,email) ON DELETE CASCADE
 );
 CREATE TABLE tester_grants(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
 CREATE TABLE publications(
   user_id TEXT NOT NULL, project_id TEXT NOT NULL, moment_id TEXT NOT NULL,
   platform TEXT NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL,
   PRIMARY KEY(user_id,project_id,moment_id,platform),
   FOREIGN KEY(user_id,project_id) REFERENCES projects(user_id,id) ON DELETE CASCADE
 );
`;

function validDate(value: unknown, now: number) {
	if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value))
		return false;
	const date = new Date(value);
	return (
		Number.isFinite(date.getTime()) &&
		date.getTime() <= now &&
		date.toISOString().slice(0, 10) === value
	);
}
export function validPost(
	input: Record<string, unknown>,
	now: number,
): input is Record<string, unknown> & Publication {
	const {
		projectId,
		momentId,
		platform,
		published,
		url,
		views,
		likes,
		comments,
		shares,
		retention,
		revision,
	} = input;
	return (
		Object.keys(input).length === 11 &&
		typeof projectId === "string" &&
		/^[a-f\d-]{36}$/i.test(projectId) &&
		typeof momentId === "string" &&
		!!momentId &&
		momentId.length <= 200 &&
		typeof platform === "string" &&
		platforms.includes(platform) &&
		typeof revision === "number" &&
		Number.isSafeInteger(revision) &&
		revision >= 0 &&
		validDate(published, now) &&
		typeof url === "string" &&
		(url === "" || !!postLink(url)) &&
		[views, likes, comments, shares].every(
			(v) =>
				typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1e12,
		) &&
		(retention === null ||
			(typeof retention === "number" &&
				Number.isFinite(retention) &&
				retention >= 0 &&
				retention <= 100))
	);
}

export class PublicationError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

export function publicationStore(db: DatabaseSync, now: () => number) {
	function list(user: string) {
		return db
			.prepare(
				"SELECT payload, revision FROM publications WHERE user_id=? ORDER BY rowid DESC",
			)
			.all(user)
			.map((row) => ({
				...JSON.parse(String(row.payload)),
				revision: row.revision,
			}));
	}
	function change(
		user: string,
		input: Record<string, unknown>,
		remove: boolean,
	) {
		if (!validPost(input, now()))
			throw new PublicationError(
				400,
				"Check the post date, HTTPS link and performance numbers.",
			);
		const { projectId, momentId, platform, revision } = input;
		const source = db
			.prepare("SELECT payload FROM projects WHERE user_id=? AND id=?")
			.get(user, projectId);
		const record = source && JSON.parse(String(source.payload));
		if (
			!record ||
			!Object.hasOwn(record.annotations, momentId) ||
			!record.project.moments.some(
				(m: { id: string } | null) => m?.id === momentId,
			)
		)
			throw new PublicationError(404, "Save this clip to your Vault first.");
		const key = [user, projectId, momentId, platform];
		const scope = "user_id=? AND project_id=? AND moment_id=? AND platform=?";
		const existing = db
			.prepare(`SELECT revision FROM publications WHERE ${scope}`)
			.get(...key);
		if ((existing?.revision ?? 0) !== revision || (remove && !existing))
			throw new PublicationError(
				409,
				"This post was already logged or changed. Reopen Intel to review it.",
			);
		if (remove)
			db.prepare(`DELETE FROM publications WHERE ${scope}`).run(...key);
		else
			db.prepare(`INSERT INTO publications VALUES(?,?,?,?,?,?)
			ON CONFLICT(user_id,project_id,moment_id,platform) DO UPDATE SET payload=excluded.payload,revision=excluded.revision`).run(
				...key,
				JSON.stringify(input),
				revision + 1,
			);
		return list(user);
	}
	function prune(user: string, project: string, payload: string) {
		const record = JSON.parse(payload);
		const saved = new Set(
			record.project.moments
				.map((m: { id: string } | null) => m?.id)
				.filter((id: string) => Object.hasOwn(record.annotations, id)),
		);
		for (const row of db
			.prepare(
				"SELECT DISTINCT moment_id FROM publications WHERE user_id=? AND project_id=?",
			)
			.all(user, project)) {
			if (!saved.has(row.moment_id))
				db.prepare(
					"DELETE FROM publications WHERE user_id=? AND project_id=? AND moment_id=?",
				).run(user, project, row.moment_id);
		}
	}
	return { list, change, prune };
}
