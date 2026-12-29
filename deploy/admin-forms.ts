// Store the review and mail receipt separately. Access requires redemption on the account service.
import {
	createHash,
	createHmac,
	randomUUID,
	timingSafeEqual,
} from "node:crypto";
import { closeSync, lstatSync, openSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";

const site = "020fb7f0-ed32-4da9-802f-f86cc8142e89";
const programs = {
	testers: {
		id: "6b31d7d1d8797993a89a9e03",
		consent: "Email me about testing VODLoot and my invitation.",
		focus: [
			"Gaming & streams",
			"Podcasts & interviews",
			"Sports & events",
			"Other videos",
			"I’m just starting",
		],
	},
	affiliates: {
		id: "6b31d7d1d8797993a89a9dfc",
		consent: "Email me about the VODLoot affiliate program.",
		focus: [
			"YouTube",
			"TikTok",
			"Instagram",
			"Discord",
			"Twitch",
			"Newsletter",
			"Another channel",
		],
	},
};
const reviews = [
	"new",
	"approved",
	"waitlist",
	"declined",
	"do-not-contact",
] as const;
export type Outcome = "sent" | "failed" | "unknown";
export type Reservation = { id: string; email: string; attempt: string };
export type RequestRow = {
	delivery?: Outcome | "sending";
	id: string;
	version: number;
	program: keyof typeof programs;
	email: string;
	createdAt: number;
	focus: string;
	platform: string;
	system: string;
	consent: boolean;
	review: (typeof reviews)[number];
	sentAt: number | null;
	followedUp: boolean;
	notes: string;
};

function fail(status = 400, message = "Invalid request details."): never {
	throw Object.assign(new Error(message), { status });
}

function object(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) fail();
	return value as Record<string, unknown>;
}

function json(raw: Buffer) {
	try {
		return object(
			JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)),
		);
	} catch {
		fail();
	}
}

function decode(segment: string) {
	const result = Buffer.from(segment, "base64url");
	if (!result.length || result.toString("base64url") !== segment) fail();
	return result;
}

// https://docs.netlify.com/deploy/deploy-notifications/#payload-signature
// Check the exact bytes, before parsing JSON. Never select an algorithm or key from the JWS.
function verify(raw: Buffer, signature: string, secret: string) {
	if (!Buffer.isBuffer(raw) || !raw.length || raw.length > 65536) fail(413);
	try {
		if (typeof signature !== "string" || signature.length > 4096) fail();
		const parts = signature.split(".");
		if (parts.length !== 3) fail();
		const [header, payload, proof] = parts;
		const mac = createHmac("sha256", secret)
			.update(`${header}.${payload}`)
			.digest();
		const actual = decode(proof);
		if (actual.length !== mac.length || !timingSafeEqual(mac, actual)) fail();
		const { alg, crit, b64 } = json(decode(header));
		const { iss, sha256, exp, nbf } = json(decode(payload));
		const now = Date.now() / 1000;
		if (
			alg !== "HS256" ||
			crit !== undefined ||
			b64 !== undefined ||
			iss !== "netlify" ||
			sha256 !== createHash("sha256").update(raw).digest("hex") ||
			(exp !== undefined &&
				(typeof exp !== "number" ||
					!Number.isSafeInteger(exp) ||
					exp <= now)) ||
			(nbf !== undefined &&
				(typeof nbf !== "number" || !Number.isSafeInteger(nbf) || nbf > now))
		)
			fail();
	} catch {
		fail(401, "Invalid form signature.");
	}
}

function normalize(value: unknown) {
	const outer = object(value);
	const record = outer.payload === undefined ? outer : object(outer.payload);
	const program =
		record.form_id === programs.testers.id
			? "testers"
			: record.form_id === programs.affiliates.id
				? "affiliates"
				: fail();
	for (const item of record === outer ? [record] : [outer, record]) {
		if (
			(item.site_id !== undefined && item.site_id !== site) ||
			(item.site_url !== undefined &&
				(typeof item.site_url !== "string" ||
					!/^https?:\/\/(?:(?:www\.)?vodloot\.com|vodloot\.netlify\.app)\/?$/.test(
						item.site_url,
					))) ||
			(item.form_name !== undefined && item.form_name !== program) ||
			(item.form_id !== undefined && item.form_id !== programs[program].id)
		)
			fail();
		if (
			(item.spam !== undefined && item.spam !== false) ||
			(item.verified !== undefined && item.verified !== true) ||
			(item.state !== undefined && item.state !== "verified")
		)
			return null;
	}
	const data = object(record.data);
	if (data["bot-field"] !== undefined && data["bot-field"] !== "") return null;
	if (data["form-name"] !== undefined && data["form-name"] !== program) fail();
	const { id, created_at: date } = record;
	if (
		typeof id !== "string" ||
		!/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
		typeof date !== "string" ||
		!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(
			date,
		)
	)
		fail();
	const createdAt = Date.parse(date);
	if (!(createdAt > 0 && createdAt <= Date.now() + 300000)) fail();
	const email =
		typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
	if (
		email.length > 254 ||
		!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)
	)
		fail();
	const form = programs[program];
	const choice =
		typeof data.focus === "string" ? data.focus.replaceAll("&amp;", "&") : "";
	const focus = form.focus.includes(choice) ? choice : "";
	const platform =
		program === "testers" &&
		(data.platform === "mac" || data.platform === "windows")
			? data.platform
			: "";
	const system =
		platform === "mac" && data.mac === "apple-silicon"
			? "apple-silicon"
			: platform === "windows" && data.windows === "11-x64"
				? "11-x64"
				: "";
	return {
		id,
		program,
		email,
		createdAt,
		focus,
		platform,
		system,
		consent: data.consent === form.consent,
	};
}

function privateDatabase(path: string) {
	const dir = lstatSync(dirname(path));
	const uid = process.getuid?.();
	if (
		!isAbsolute(path) ||
		!dir.isDirectory() ||
		dir.uid !== uid ||
		dir.mode & 0o077
	)
		fail(500, "Use a private inbox directory.");
	if (!lstatSync(path, { throwIfNoEntry: false }))
		closeSync(openSync(path, "wx", 0o600));
	for (const suffix of ["", "-journal", "-wal", "-shm"]) {
		const file = lstatSync(path + suffix, { throwIfNoEntry: false });
		if (
			file &&
			(!file.isFile() ||
				file.uid !== uid ||
				file.nlink !== 1 ||
				file.mode & 0o077)
		)
			fail(500, "Use private inbox files.");
	}
	const db = new DatabaseSync(path, { timeout: 3000 });
	try {
		db.exec(`PRAGMA trusted_schema=OFF;
			PRAGMA secure_delete=ON;
			PRAGMA temp_store=MEMORY;
			CREATE TABLE IF NOT EXISTS requests (
				id TEXT PRIMARY KEY, program TEXT NOT NULL, email TEXT NOT NULL,
				createdAt INTEGER NOT NULL, focus TEXT NOT NULL, platform TEXT NOT NULL,
				system TEXT NOT NULL, consent INTEGER NOT NULL,
				version INTEGER NOT NULL DEFAULT 1, review TEXT NOT NULL DEFAULT 'new',
				sentAt INTEGER, followedUp INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
				UNIQUE(program,email)
			) STRICT;
			CREATE TABLE IF NOT EXISTS deliveries (digest BLOB PRIMARY KEY) STRICT;
            CREATE TABLE IF NOT EXISTS invite_mail (
                requestId TEXT PRIMARY KEY,
                attempt TEXT NOT NULL UNIQUE,
                state TEXT NOT NULL CHECK(state IN ('sending','sent','failed','unknown')),
                started INTEGER NOT NULL
            ) STRICT;
			CREATE TABLE IF NOT EXISTS removals (digest BLOB PRIMARY KEY, removedAt INTEGER NOT NULL) STRICT;
			CREATE TABLE IF NOT EXISTS inbox (
				id INTEGER PRIMARY KEY CHECK(id=1), lastReceived INTEGER, removalKey BLOB NOT NULL
			) STRICT;
			INSERT OR IGNORE INTO inbox VALUES(1,NULL,randomblob(32));`);
		return db;
	} catch (error) {
		db.close();
		throw error;
	}
}

export function openForms(path: string, secret: string) {
	if (
		typeof secret !== "string" ||
		secret.trim().length < 32 ||
		secret.trim() !== secret
	)
		fail(500, "Configure the form signature key.");
	const db = privateDatabase(path);
	// Keep a keyed marker for old backfills without retaining a withdrawn
	// address or depending on the current webhook key. Fresh consent can reapply.
	const key = db.prepare("SELECT removalKey FROM inbox WHERE id=1").get()
		?.removalKey as Uint8Array;
	const marker = (program: string, email: string) =>
		createHmac("sha256", key)
			.update(program)
			.update(":")
			.update(email)
			.digest();
	function transaction(change: () => void) {
		db.exec("BEGIN IMMEDIATE");
		try {
			change();
			db.exec("COMMIT");
		} catch (error) {
			if (db.isTransaction) db.exec("ROLLBACK");
			throw error;
		}
	}

	function receive(records: unknown[], live: boolean) {
		const rows = records
			.map(normalize)
			.filter((row) => row !== null)
			.sort((a, b) => a.createdAt - b.createdAt);
		if (!rows.length) return;
		transaction(() => {
			const mark = db.prepare("INSERT OR IGNORE INTO deliveries VALUES(?)");
			const removed = db.prepare(
				"SELECT removedAt FROM removals WHERE digest=?",
			);
			const add =
				db.prepare(`INSERT INTO requests(id, program, email, createdAt, focus, platform, system, consent)
				VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(program,email) DO NOTHING`);
			for (const row of rows) {
				const digest = createHash("sha256").update(row.id).digest();
				if (!mark.run(digest).changes) continue;
				const prior = removed.get(marker(row.program, row.email));
				if (prior && (!row.consent || row.createdAt <= Number(prior.removedAt)))
					continue;
				add.run(
					randomUUID(),
					row.program,
					row.email,
					row.createdAt,
					row.focus,
					row.platform,
					row.system,
					Number(row.consent),
				);
				if (live)
					db.prepare("UPDATE inbox SET lastReceived=? WHERE id=1").run(
						Date.now(),
					);
			}
		});
	}

	function expireUnfinished() {
		// A crash after the provider accepted mail is indistinguishable from a
		// timeout. Never automatically release an uncertain send for another try.
		db.prepare(
			"UPDATE invite_mail SET state='unknown' WHERE state='sending' AND started<?",
		).run(Date.now() - 120000);
	}
	function change(input: unknown, access?: ReadonlyMap<string, string>) {
		let reserved: Reservation | undefined;
		const fields = object(input);
		const { id, version, review, sentAt, followedUp, notes, remove } = fields;
		const expected =
			remove === true
				? ["id", "version", "remove"]
				: ["id", "version", "review", "sentAt", "followedUp", "notes"];
		if (
			Object.keys(fields).length !== expected.length ||
			!expected.every((k) => Object.hasOwn(fields, k)) ||
			typeof id !== "string" ||
			!/^[a-f0-9-]{36}$/.test(id) ||
			typeof version !== "number" ||
			!Number.isSafeInteger(version) ||
			version < 1
		)
			fail();
		transaction(() => {
			const current = db
				.prepare("SELECT * FROM requests WHERE id=? AND version=?")
				.get(id, version);
			if (!current) fail(409, "The request changed. Refresh and try again.");
			expireUnfinished();
			const previous = db
				.prepare("SELECT state FROM invite_mail WHERE requestId=?")
				.get(id)?.state;
			if (
				previous === "sending" ||
				(previous === "unknown" &&
					(remove === true || sentAt !== current.sentAt))
			)
				fail(409);
			if (access) {
				const email = String(current.email);
				if (
					remove === true ||
					review !== "approved" ||
					sentAt !== null ||
					current.sentAt !== null ||
					current.program !== "testers" ||
					!current.consent ||
					!["approved", "new", "waitlist"].includes(String(current.review)) ||
					(previous !== undefined && previous !== "failed") ||
					access.has(email)
				)
					fail(409);
				reserved = { id, email, attempt: randomUUID() };
				db.prepare(
					"INSERT OR REPLACE INTO invite_mail VALUES(?,?,'sending',?)",
				).run(id, reserved.attempt, Date.now());
			}
			if (remove === true) {
				const digest = marker(String(current.program), String(current.email));
				db.prepare("INSERT OR REPLACE INTO removals VALUES(?,?)").run(
					digest,
					Date.now(),
				);
				db.prepare("DELETE FROM invite_mail WHERE requestId=?").run(id);
				db.prepare("DELETE FROM requests WHERE id=?").run(id);
				return;
			}
			if (
				!reviews.some((r) => r === review) ||
				typeof review !== "string" ||
				typeof followedUp !== "boolean" ||
				(sentAt !== null &&
					(typeof sentAt !== "number" ||
						!Number.isSafeInteger(sentAt) ||
						sentAt <= 0 ||
						sentAt > Date.now() + 300000)) ||
				typeof notes !== "string" ||
				notes.length > 1000 ||
				/[\p{Cc}]/u.test(notes.replace(/[\t\n\r]/g, ""))
			)
				fail();
			if (previous === "sent" && sentAt !== current.sentAt) fail(409);
			const contact =
				(sentAt !== null && sentAt !== current.sentAt) ||
				(followedUp && !current.followedUp);
			if (
				(!current.consent && (review === "approved" || contact)) ||
				(contact && (review === "do-not-contact" || review === "declined"))
			)
				fail(400, "Review the contact preference first.");
			db.prepare(
				"UPDATE requests SET review=?, sentAt=?, followedUp=?, notes=?, version=version+1 WHERE id=?",
			).run(review, sentAt, Number(followedUp), notes, id);
		});
		return reserved;
	}
	function settle({ id, attempt }: Reservation, outcome: Outcome) {
		transaction(() => {
			if (
				!db
					.prepare(
						"UPDATE invite_mail SET state=? WHERE requestId=? AND attempt=? AND state='sending'",
					)
					.run(outcome, id, attempt).changes
			)
				fail(409);
			if (
				!db
					.prepare("UPDATE requests SET sentAt=?,version=version+1 WHERE id=?")
					.run(outcome === "sent" ? Date.now() : null, id).changes
			)
				fail(409);
		});
	}
	return {
		reserve(input: unknown, access: ReadonlyMap<string, string>) {
			const reservation = change(input, access);
			if (!reservation) fail(409);
			return reservation;
		},
		settle,
		ingest(raw: Buffer, sig: string) {
			verify(raw, sig, secret);
			receive([json(raw)], true);
		},
		// Trusted verified API backfill only. No HTTP handler should call seed.
		seed(verified: unknown[]) {
			if (!Array.isArray(verified)) fail();
			receive(verified, false);
		},
		list(): { requests: RequestRow[]; lastReceived: number | null } {
			expireUnfinished();
			const requests = db
				.prepare(
					"SELECT r.*, m.state AS delivery FROM requests r LEFT JOIN invite_mail m ON r.id=m.requestId ORDER BY r.createdAt DESC,r.id",
				)
				.all()
				.map(
					({ delivery, ...row }) =>
						({
							...row,
							...(delivery ? { delivery } : {}),
							consent: !!row.consent,
							followedUp: !!row.followedUp,
						}) as RequestRow,
				);
			const lastReceived = db
				.prepare("SELECT lastReceived FROM inbox WHERE id=1")
				.get()?.lastReceived as number | null;
			return { requests, lastReceived };
		},
		update(input: unknown) {
			change(input);
		},
		close: () => db.close(),
	};
}
