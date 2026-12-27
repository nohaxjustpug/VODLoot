import { validateCutDraft } from "../src/cut-draft.ts";
import {
	createHash,
	randomBytes,
	randomUUID,
	scrypt,
	timingSafeEqual,
} from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve, sep } from "node:path";
import { localOrigin, isTls } from "./local-origin.ts";
import { DatabaseSync } from "node:sqlite";

const limits = {
	maxProjects: 20,
	maxBytes: 32 * 1024 ** 2,
	maxSeconds: 120 * 60,
};
const maxProjectBytes = 8 * 1024 ** 2;
const sessionLifetime = 12 * 3600 * 1000;
const attemptWindow = 15 * 60 * 1000;
const cookie = "firstcut_session";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type CodeKind = "invite" | "recover";
const codeLifetime = { invite: 24 * 3600000, recover: 30 * 60000 };
type Fields = Record<string, unknown>;

export class AccountError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

function object(value: unknown): value is Fields {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function setSessionCookie(
	req: IncomingMessage,
	res: ServerResponse,
	token: string,
) {
	const age = token ? sessionLifetime / 1000 : 0;
	res.setHeader(
		"Set-Cookie",
		`${cookie}=${token}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=${age}${isTls(req) ? "; Secure" : ""}`,
	);
}

function normalizeEmail(value: unknown) {
	if (typeof value !== "string")
		throw new AccountError(400, "Enter a valid email address.");
	const email = value.trim().toLowerCase();
	if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
		throw new AccountError(400, "Enter a valid email address.");
	return email;
}

function sameOrigin(req: IncomingMessage) {
	const origin = localOrigin(req);
	if (!origin) return false;
	if (req.headers.origin !== undefined) return req.headers.origin === origin;
	return (
		req.method === "GET" && req.headers["sec-fetch-site"] === "same-origin"
	);
}

async function body(req: IncomingMessage, max: number) {
	if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json")
		throw new AccountError(415, "Send JSON.");
	if (Number(req.headers["content-length"]) > max)
		throw new AccountError(413, "Request is too large.");
	const chunks: Buffer[] = [];
	let bytes = 0;
	for await (const chunk of req.iterator({ destroyOnReturn: false })) {
		const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		bytes += buffer.length;
		if (bytes > max) throw new AccountError(413, "Request is too large.");
		chunks.push(buffer);
	}
	try {
		const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		if (object(data)) return data;
	} catch {}
	throw new AccountError(400, "Invalid JSON request.");
}

function derive(password: string, salt: string): Promise<Buffer> {
	return new Promise((resolve, reject) =>
		scrypt(
			password,
			salt,
			32,
			{ N: 131072, r: 8, p: 1, maxmem: 192 * 1024 ** 2 },
			(error, key) => (error ? reject(error) : resolve(key)),
		),
	);
}

function sessionDigest(req: IncomingMessage) {
	const token = req.headers.cookie
		?.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${cookie}=`))
		?.slice(cookie.length + 1);
	return token && /^[a-f0-9]{64}$/.test(token)
		? createHash("sha256").update(token).digest("hex")
		: null;
}

function checkRecord(data: unknown, id: string) {
	if (
		!object(data) ||
		data.version !== 1 ||
		!object(data.project) ||
		!object(data.annotations) ||
		!object(data.ratings)
	)
		throw new AccountError(400, "Invalid project record.");
	const p = data.project;
	if (
		p.id !== id ||
		p.authorized !== true ||
		typeof p.name !== "string" ||
		!p.name.trim() ||
		p.name.length > 120 ||
		typeof p.text !== "string" ||
		Buffer.byteLength(p.text) > 1024 ** 2 ||
		!Array.isArray(p.segments) ||
		!p.segments.length ||
		p.segments.length > 5000 ||
		!Array.isArray(p.moments) ||
		p.moments.length > 30 ||
		typeof p.created !== "string" ||
		!["queued", "running", "succeeded", "failed", "canceled"].includes(
			String(p.status),
		)
	)
		throw new AccountError(400, "Project failed validation.");
	if (data.cutDraft !== undefined) {
		try {
			validateCutDraft(data.cutDraft);
		} catch {
			throw new AccountError(400, "Invalid cut sequence.");
		}
	}
	const payload = JSON.stringify(data);
	if (Buffer.byteLength(payload) > maxProjectBytes)
		throw new AccountError(413, "Each private project can occupy up to 8 MiB.");
	return payload;
}

export function accountDirectory(
	root: string,
	configured = process.env.FIRSTCUT_ACCOUNT_DIR,
) {
	const app = realpathSync(root);
	const directory = resolve(
		configured || resolve(app, "..", ".firstcut-private"),
	);
	mkdirSync(directory, { recursive: true, mode: 0o700 });
	const actual = realpathSync(directory);
	if (
		actual === app ||
		actual.startsWith(app + sep) ||
		app.startsWith(actual + sep)
	)
		throw new Error(
			"Choose a dedicated private data directory outside the app.",
		);
	if (
		readdirSync(actual, { withFileTypes: true }).some(
			(entry) =>
				!entry.isFile() ||
				!/^accounts\.sqlite(?:-wal|-shm|-journal)?$/.test(entry.name),
		)
	)
		throw new Error(
			"Use a dedicated account data directory containing only FIRSTCUT database files.",
		);
	return actual;
}

/** Supply a dedicated directory outside every static and development serving root. */
export function createAccounts(
	directory: string,
	now: () => number = Date.now,
) {
	mkdirSync(directory, { recursive: true, mode: 0o700 });
	chmodSync(directory, 0o700);
	const file = join(directory, "accounts.sqlite");
	const db = new DatabaseSync(file);
	chmodSync(file, 0o600);
	db.exec(
		"PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;",
	);
	function transaction<T>(fn: () => T): T {
		db.exec("BEGIN IMMEDIATE");
		try {
			const value = fn();
			db.exec("COMMIT");
			return value;
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
	}
	transaction(() => {
		const version = db.prepare("PRAGMA user_version").get()?.user_version;
		if (version === 2) return;
		if (version !== 0 && version !== 1)
			throw Error("Unsupported private workspace database version.");
		if (version === 0)
			db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL);
    CREATE TABLE sessions(digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE INDEX session_expiry ON sessions(expires);
    CREATE TABLE projects(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,bytes INTEGER NOT NULL,PRIMARY KEY(user_id,id));
    CREATE TABLE usage(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,month TEXT NOT NULL,seconds INTEGER NOT NULL CHECK(seconds>=0),PRIMARY KEY(user_id,month));
    CREATE TABLE attempts(key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
   `);
		db.exec(`
			CREATE TABLE access_codes(kind TEXT NOT NULL CHECK(kind IN ('invite','recover')), email TEXT NOT NULL, digest TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(kind,email));
			PRAGMA user_version=2;
		`);
	});
	function userId(req: IncomingMessage): string | null {
		const digest = sessionDigest(req);
		if (!digest) return null;
		const row = db
			.prepare("SELECT user_id FROM sessions WHERE digest=? AND expires>?")
			.get(digest, now());
		return row ? String(row.user_id) : null;
	}
	const month = () => new Date(now()).toISOString().slice(0, 7);
	function usage(id: string) {
		const row = db
			.prepare(
				"SELECT COUNT(*) AS projects,COALESCE(SUM(bytes),0) AS bytes FROM projects WHERE user_id=?",
			)
			.get(id);
		const seconds = db
			.prepare("SELECT seconds FROM usage WHERE user_id=? AND month=?")
			.get(id, month());
		return {
			...limits,
			projects: Number(row?.projects),
			bytes: Number(row?.bytes),
			usedSeconds: Number(seconds?.seconds ?? 0),
		};
	}
	function view(id: string | null) {
		if (!id) return { account: null, usage: null };
		return {
			account: db.prepare("SELECT id,email FROM users WHERE id=?").get(id),
			usage: usage(id),
		};
	}
	function reserveTranscription(id: string, seconds: number) {
		const charge = Math.ceil(seconds);
		if (!Number.isSafeInteger(charge) || charge <= 0)
			throw new AccountError(400, "Invalid recording duration.");
		const period = month();
		transaction(() => {
			const current = Number(
				db
					.prepare("SELECT seconds FROM usage WHERE user_id=? AND month=?")
					.get(id, period)?.seconds ?? 0,
			);
			if (current + charge > limits.maxSeconds)
				throw new AccountError(
					429,
					"Monthly transcription limit reached (120 minutes per account, UTC calendar month).",
				);
			db.prepare(
				"INSERT INTO usage VALUES(?,?,?) ON CONFLICT(user_id,month) DO UPDATE SET seconds=seconds+excluded.seconds",
			).run(id, period, charge);
		});
		let refunded = false;
		return () => {
			if (!refunded) {
				db.prepare(
					"UPDATE usage SET seconds=seconds-? WHERE user_id=? AND month=?",
				).run(charge, id, period);
				refunded = true;
			}
		};
	}
	function takeAttempt(email: string) {
		transaction(() => {
			db.prepare("DELETE FROM attempts WHERE expires<=?").run(now());
			for (const [key, max] of [
				["all", 40],
				[`email:${email}`, 8],
			] as const) {
				const attempts = db
					.prepare("SELECT count FROM attempts WHERE key=?")
					.get(key);
				if (Number(attempts?.count ?? 0) >= max)
					throw new AccountError(
						429,
						"Too many sign-in attempts. Try again in 15 minutes.",
					);
				db.prepare(
					"INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1",
				).run(key, now() + attemptWindow);
			}
		});
	}
	// Issuance is operator-only. There is no HTTP route for minting codes.
	function issueCode(kind: CodeKind, rawEmail: string) {
		const email = normalizeEmail(rawEmail);
		return transaction(() => {
			const exists = !!db
				.prepare("SELECT id FROM users WHERE email=?")
				.get(email);
			if (kind === "recover" && !exists)
				throw new AccountError(404, "Account unavailable for recovery.");
			if (kind === "invite" && exists)
				throw new AccountError(
					409,
					"An account already exists for this email.",
				);
			const code = randomBytes(32).toString("base64url");
			db.prepare("DELETE FROM access_codes WHERE expires<=?").run(now());
			db.prepare(
				"INSERT INTO access_codes VALUES (?,?,?,?) ON CONFLICT(kind,email) DO UPDATE SET digest=excluded.digest,expires=excluded.expires",
			).run(
				kind,
				email,
				createHash("sha256").update(code).digest("hex"),
				now() + codeLifetime[kind],
			);
			return code;
		});
	}
	let inFlight = 0;
	async function authenticate(
		req: IncomingMessage,
		res: ServerResponse,
		action: "login" | "invite" | "recover",
	) {
		const { email: raw, password, code } = await body(req, 4096);
		const email = normalizeEmail(raw);
		if (
			typeof password !== "string" ||
			password.length < 12 ||
			password.length > 128
		)
			throw new AccountError(400, "Use a password of 12–128 characters.");
		if (inFlight >= 2)
			throw new AccountError(429, "Sign-in is busy. Try again shortly.");
		takeAttempt(email);
		const invalidCode = () =>
			new AccountError(
				403,
				"The access code is invalid or expired. Check the email and code, or ask for a new one.",
			);
		const codeDigest =
			typeof code === "string" && /^[a-zA-Z0-9_-]{43}$/.test(code)
				? createHash("sha256").update(code).digest("hex")
				: "";
		const matchCode = "kind=? AND email=? AND digest=? AND expires>?";
		if (
			action !== "login" &&
			!db
				.prepare(`SELECT 1 FROM access_codes WHERE ${matchCode}`)
				.get(action, email, codeDigest, now())
		)
			throw invalidCode();
		inFlight++;
		try {
			const user = db
				.prepare("SELECT id,email,salt,password_hash FROM users WHERE email=?")
				.get(email);
			const salt =
				action === "login" && user
					? String(user.salt)
					: randomBytes(16).toString("hex");
			const hash = await derive(password, salt);
			const invalidLogin = () =>
				new AccountError(401, "Email or password was incorrect.");
			if (
				action === "login" &&
				(!user ||
					!timingSafeEqual(
						hash,
						Buffer.from(String(user.password_hash), "hex"),
					))
			)
				throw invalidLogin();
			const token = action === "recover" ? "" : randomBytes(32).toString("hex");
			const id = action === "invite" ? randomUUID() : String(user?.id);
			transaction(() => {
				if (
					action !== "login" &&
					!db
						.prepare(`DELETE FROM access_codes WHERE ${matchCode}`)
						.run(action, email, codeDigest, now()).changes
				)
					throw invalidCode();
				if (action === "invite") {
					const added = db
						.prepare(
							"INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING",
						)
						.run(id, email, salt, hash.toString("hex"));
					if (!added.changes) throw invalidCode();
				} else if (action === "recover") {
					const updated = db
						.prepare(
							"UPDATE users SET salt=?,password_hash=? WHERE id=? AND email=?",
						)
						.run(salt, hash.toString("hex"), id, email);
					if (!updated.changes) throw invalidCode();
					db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
				} else {
					// A reset may have completed while the password derivation was pending.
					if (
						!db
							.prepare("SELECT 1 FROM users WHERE id=? AND salt=?")
							.get(id, salt)
					)
						throw invalidLogin();
				}
				const previous = sessionDigest(req);
				if (previous)
					db.prepare("DELETE FROM sessions WHERE digest=?").run(previous);
				db.prepare("DELETE FROM sessions WHERE expires<=?").run(now());
				if (token)
					db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
						createHash("sha256").update(token).digest("hex"),
						id,
						now() + sessionLifetime,
					);
				db.prepare("DELETE FROM attempts WHERE key=?").run(`email:${email}`);
			});
			setSessionCookie(req, res, token);
			return view(token ? id : null);
		} finally {
			inFlight--;
		}
	}
	function guardUser(req: IncomingMessage) {
		const account = userId(req);
		if (!account)
			throw new AccountError(401, "Sign in to access your private workspace.");
		if (req.headers["x-firstcut-account"] !== account)
			throw new AccountError(
				412,
				"Your signed-in account changed. Reload this workspace.",
			);
		return account;
	}
	async function dispatch(req: IncomingMessage, res: ServerResponse) {
		if (!sameOrigin(req))
			throw new AccountError(403, "Use this application's local address.");
		const route = req.url?.split("?")[0];
		if (route === "/api/account/session" && req.method === "GET")
			return view(userId(req));
		if (req.method === "POST") {
			if (route === "/api/account/login")
				return authenticate(req, res, "login");
			if (route === "/api/account/register")
				return authenticate(req, res, "invite");
			if (route === "/api/account/recover")
				return authenticate(req, res, "recover");
		}
		if (route === "/api/account/logout" && req.method === "POST") {
			if (userId(req)) guardUser(req);
			const digest = sessionDigest(req);
			if (digest) db.prepare("DELETE FROM sessions WHERE digest=?").run(digest);
			setSessionCookie(req, res, "");
			return { account: null, usage: null };
		}
		const account = guardUser(req);
		if (route === "/api/account/projects" && req.method === "GET") {
			return {
				projects: db
					.prepare(
						"SELECT payload,revision FROM projects WHERE user_id=? ORDER BY id",
					)
					.all(account)
					.map((row) => ({
						record: JSON.parse(String(row.payload)),
						revision: row.revision,
					})),
			};
		}
		const id = route?.match(/^\/api\/account\/projects\/([^/]+)$/)?.[1];
		if (!id || !uuid.test(id) || !["PUT", "DELETE"].includes(req.method ?? ""))
			throw new AccountError(404, "Unknown workspace operation.");
		const data = await body(
			req,
			req.method === "PUT" ? maxProjectBytes + 1024 : 1024,
		);
		guardUser(req);
		const revision = data.revision;
		if (
			typeof revision !== "number" ||
			!Number.isSafeInteger(revision) ||
			revision < 0
		)
			throw new AccountError(400, "Invalid project revision.");
		const payload = req.method === "PUT" ? checkRecord(data.record, id) : null;
		return transaction(() => {
			const old = db
				.prepare("SELECT revision,bytes FROM projects WHERE user_id=? AND id=?")
				.get(account, id);
			if ((old?.revision ?? 0) !== revision)
				throw new AccountError(
					409,
					"Project changed in another tab. Reload before editing.",
				);
			if (payload === null) {
				if (!old) throw new AccountError(404, "Project unavailable.");
				db.prepare("DELETE FROM projects WHERE user_id=? AND id=?").run(
					account,
					id,
				);
				return { ok: true };
			}
			const bytes = Buffer.byteLength(payload);
			const totals = usage(account);
			if (!old && totals.projects >= limits.maxProjects)
				throw new AccountError(
					429,
					"Private workspace limit reached (20 projects). Export and delete a project first.",
				);
			if (totals.bytes - Number(old?.bytes ?? 0) + bytes > limits.maxBytes)
				throw new AccountError(
					413,
					"Private workspace storage limit reached (32 MiB). Export and delete a project first.",
				);
			db.prepare(
				"INSERT INTO projects VALUES(?,?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,bytes=excluded.bytes",
			).run(account, id, revision + 1, payload, bytes);
			return { revision: revision + 1 };
		});
	}
	async function handle(req: IncomingMessage, res: ServerResponse) {
		res.setHeader("Content-Type", "application/json");
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		try {
			const result = await dispatch(req, res);
			res.end(JSON.stringify(result));
		} catch (error) {
			res.statusCode = error instanceof AccountError ? error.status : 500;
			res.end(
				JSON.stringify({
					error:
						error instanceof AccountError
							? error.message
							: "Private workspace request failed.",
				}),
			);
		}
	}
	return {
		handle,
		userId,
		reserveTranscription,
		issueCode,
		close: () => db.close(),
	};
}
