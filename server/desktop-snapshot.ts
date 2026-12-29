// The storage adapter authenticates and seals these bytes. SQLite always runs
// in memory. No database pages, SQL, browser sessions or remote credentials
// cross this boundary.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { checkRecord } from "./accounts.ts";
import { validPost } from "./publications.ts";

export const desktopSnapshotLimit = 96 * 1024 ** 2;
const localEmail = "local@desktop.invalid";
const version = 1;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const columns = {
	users: "id,email,salt,password_hash",
	tester_grants: "user_id",
	projects: "user_id,id,revision,payload,bytes",
	usage: "user_id,month,seconds",
	publications: "user_id,project_id,moment_id,platform,payload,revision",
	transcription_jobs: "user_id,id,status,month,seconds,updated_at",
	recording_queue:
		"user_id,id,title,format,duration,submitted,started,retries,error",
};
type Table = keyof typeof columns;
const tables = Object.keys(columns) as Table[];
const rowLimits: Record<Table, number> = {
	users: 1,
	tester_grants: 1,
	projects: 20,
	usage: 1200,
	publications: 2400,
	transcription_jobs: 150000,
	recording_queue: 150000,
};
type Cell = string | number | null;
type Records = Record<Table, Cell[][]>;
type Storage = {
	load: () => Buffer | undefined;
	save: (payload: Buffer) => void;
};

function ensure(condition: unknown): asserts condition {
	if (!condition) throw Error("Invalid desktop workspace.");
}
function integer(n: unknown, minimum = 0): n is number {
	return typeof n === "number" && Number.isSafeInteger(n) && n >= minimum;
}
function month(s: unknown): s is string {
	return typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}
function object(s: unknown): s is Record<string, unknown> {
	return !!s && typeof s === "object" && !Array.isArray(s);
}
function validate(data: unknown): asserts data is Records {
	ensure(object(data) && Object.keys(data).length === tables.length);
	for (const table of tables) {
		const entries = data[table];
		ensure(
			Object.hasOwn(data, table) &&
				Array.isArray(entries) &&
				entries.length <= rowLimits[table],
		);
		const size = columns[table].split(",").length;
		for (const row of entries)
			ensure(Array.isArray(row) && row.length === size);
	}
	const rows = data as Records;
	const user = rows.users[0];
	if (!user) {
		ensure(tables.every((name) => rows[name].length === 0));
		return;
	}
	const [uid, email, salt, hash] = user;
	ensure(typeof uid === "string" && uuid.test(uid) && email === localEmail);
	ensure(typeof salt === "string" && /^[a-f0-9]{32}$/.test(salt));
	ensure(typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash));
	for (const table of tables)
		ensure(rows[table].every((row) => row[0] === uid));

	const clips = new Map<string, Set<string>>();
	let total = 0;
	for (const [, id, revision, payload, bytes] of rows.projects) {
		ensure(typeof id === "string" && uuid.test(id) && integer(revision, 1));
		ensure(
			typeof payload === "string" &&
				integer(bytes, 1) &&
				bytes === Buffer.byteLength(payload),
		);
		total += bytes;
		ensure(bytes <= 8 * 1024 ** 2 && total <= 32 * 1024 ** 2);
		const record = JSON.parse(payload);
		ensure(checkRecord(record, id) === payload);
		const saved = new Set<string>();
		for (const moment of record.project.moments) {
			if (
				typeof moment?.id === "string" &&
				Object.hasOwn(record.annotations, moment.id)
			)
				saved.add(moment.id);
		}
		clips.set(id, saved);
	}
	for (const [
		,
		project,
		moment,
		platform,
		payload,
		revision,
	] of rows.publications) {
		ensure(
			typeof project === "string" &&
				typeof moment === "string" &&
				clips.get(project)?.has(moment),
		);
		ensure(
			typeof payload === "string" &&
				Buffer.byteLength(payload) <= 32768 &&
				integer(revision, 1),
		);
		const post: unknown = JSON.parse(payload);
		ensure(
			object(post) &&
				validPost(post, Date.now()) &&
				post.projectId === project &&
				post.momentId === moment &&
				post.platform === platform &&
				post.revision === revision - 1,
		);
	}
	const ledger = new Map<string, number>();
	for (const [, period, seconds] of rows.usage) {
		ensure(month(period) && integer(seconds) && !ledger.has(period));
		ledger.set(period, seconds);
	}
	const jobs = new Set<string>();
	for (const [
		,
		id,
		status,
		period,
		seconds,
		updated,
	] of rows.transcription_jobs) {
		ensure(typeof id === "string" && uuid.test(id) && !jobs.has(id));
		jobs.add(id);
		ensure(
			typeof status === "string" &&
				["running", "succeeded", "failed", "canceled", "interrupted"].includes(
					status,
				),
		);
		ensure(
			integer(updated) &&
				integer(seconds) &&
				(seconds === 0 ? period === null : month(period)),
		);
		// Older jobs can have been pruned. The usage ledger must still cover
		// every successful transcription retained in this workspace.
		if (status === "succeeded") {
			ensure(month(period) && seconds > 0);
			const remaining = (ledger.get(period) ?? 0) - seconds;
			ensure(remaining >= 0);
			ledger.set(period, remaining);
		}
	}
	for (const [
		,
		id,
		title,
		format,
		duration,
		submitted,
		started,
		retries,
		error,
	] of rows.recording_queue) {
		ensure(typeof id === "string" && jobs.has(id));
		ensure(typeof title === "string" && title.trim() && title.length <= 120);
		ensure(
			typeof format === "string" &&
				["wav", "mp3", "m4a", "mp4", "mov"].includes(format),
		);
		ensure(
			typeof duration === "number" && Number.isFinite(duration) && duration > 0,
		);
		ensure(
			integer(submitted) &&
				(started === null || integer(started)) &&
				integer(retries) &&
				retries <= 2,
		);
		ensure(
			error === null || (typeof error === "string" && error.length <= 4096),
		);
	}
}

function encode(db: DatabaseSync) {
	const rows = {} as Records;
	for (const table of tables) {
		const stmt = db.prepare(
			`SELECT ${columns[table]} FROM main.${table} ORDER BY rowid LIMIT ?`,
		);
		stmt.setReturnArrays(true);
		rows[table] = stmt.all(rowLimits[table] + 1) as unknown as Cell[][];
	}
	validate(rows);
	const bytes = Buffer.from(JSON.stringify({ version, rows }));
	ensure(bytes.length <= desktopSnapshotLimit);
	return bytes;
}

// Called on a separately opened, read-only prior desktop installation.
// Keep a single consistent view even if the previous copy still has a WAL.
export function readLegacyDesktop(db: DatabaseSync): Buffer {
	const own = !db.isTransaction;
	if (own) db.exec("BEGIN");
	try {
		ensure(db.prepare("PRAGMA main.user_version").get()?.user_version === 7);
		const regular = new Set(
			db
				.prepare("PRAGMA main.table_list")
				.all()
				.filter((row) => row.type === "table")
				.map((row) => row.name),
		);
		ensure(tables.every((name) => regular.has(name)));
		ensure(
			!db
				.prepare("SELECT 1 FROM main.users WHERE email IS NOT ?")
				.get(localEmail),
		);
		return encode(db);
	} catch {
		throw Error("Could not verify the previous desktop workspace.");
	} finally {
		if (own) db.exec("ROLLBACK");
	}
}

function restore(db: DatabaseSync, bytes: Buffer) {
	ensure(
		Buffer.isBuffer(bytes) &&
			bytes.length > 0 &&
			bytes.length <= desktopSnapshotLimit,
	);
	const source: unknown = JSON.parse(
		new TextDecoder("utf-8", { fatal: true }).decode(bytes),
	);
	ensure(
		object(source) &&
			Object.keys(source).length === 2 &&
			source.version === version,
	);
	const rows = source.rows;
	validate(rows);
	// Recordings are deliberately absent. Rebuild only history, with fresh
	// internal IDs and no outstanding worker or usage reservation.
	const attempts = new Map<Cell, string>();
	for (const table of tables) {
		let names = columns[table];
		if (table === "transcription_jobs")
			names += ",worker_pid,worker_started,attempt";
		if (table === "recording_queue") names += ",token,stage";
		const values = names
			.split(",")
			.map(() => "?")
			.join(",");
		const insert = db.prepare(
			`INSERT INTO main.${table}(${names}) VALUES(${values})`,
		);
		for (const row of rows[table]) {
			if (table === "transcription_jobs") {
				const attempt = randomUUID();
				attempts.set(row[1], attempt);
				if (row[2] === "running") row[2] = "interrupted";
				insert.run(...row, 1, "", attempt);
			} else if (table === "recording_queue") {
				const attempt = attempts.get(row[1]);
				ensure(attempt);
				insert.run(...row, attempt, "done");
			} else insert.run(...row);
		}
	}
}

export function desktopSnapshot(db: DatabaseSync, store: Storage) {
	ensure(
		db.location() === null &&
			db.prepare("PRAGMA main.user_version").get()?.user_version === 7,
	);
	ensure(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys === 1);
	ensure(
		tables.every(
			(name) => !db.prepare(`SELECT 1 FROM main.${name} LIMIT 1`).get(),
		),
	);
	const payload = store.load();
	db.exec("SAVEPOINT desktop_restore");
	try {
		if (payload !== undefined) restore(db, payload);
		// Ignore ephemeral login bookkeeping, queue progress percentages and
		// read-only requests. The marker rolls back alongside failed writes.
		db.exec(
			"CREATE TEMP TABLE snapshot_state(dirty INTEGER); INSERT INTO snapshot_state VALUES (0)",
		);
		for (const table of tables) {
			for (const [event, op] of [
				"INSERT",
				"DELETE",
				`UPDATE OF ${columns[table]}`,
			].entries()) {
				db.exec(`CREATE TEMP TRIGGER snapshot_${table}_${event} AFTER ${op} ON main.${table}
					BEGIN UPDATE snapshot_state SET dirty=1 WHERE dirty=0; END`);
			}
		}
		db.exec("RELEASE desktop_restore");
	} catch {
		db.exec("ROLLBACK TO desktop_restore; RELEASE desktop_restore");
		throw Error(
			"Cannot restore this desktop workspace. Keep the original file for recovery.",
		);
	}
	const changed = db.prepare("SELECT 1 FROM temp.snapshot_state WHERE dirty=1");
	const reset = db.prepare("UPDATE temp.snapshot_state SET dirty=0");
	return {
		persist() {
			if (!changed.get()) return;
			let bytes: Buffer;
			try {
				bytes = encode(db);
			} catch {
				throw Error("Could not verify the desktop workspace before saving.");
			}
			store.save(bytes);
			reset.run();
		},
	};
}
