import {
	createHash,
	randomBytes,
	randomUUID,
	scrypt,
	timingSafeEqual,
} from "node:crypto";
import {
	chmodSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	realpathSync,
} from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { validateCutDraft } from "../src/cut-draft.ts";
import {
	BillingError,
	billingSchema,
	billingStore,
	type Provider,
} from "./billing.ts";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
import {
	deviceSchema,
	LicenseError,
	type LicenseOptions,
	licensing,
} from "./licensing.ts";
import {
	isTls,
	localOrigin,
	operatorConnection,
	privateOrigin,
	publicBetaRequest,
} from "./local-origin.ts";
import { ownerAnalytics } from "./owner-analytics.ts";
import { ownerAuth } from "./owner-auth.ts";
import { buildOwnerReport } from "./owner-report.ts";
import {
	PublicationError,
	proSchema,
	publicationStore,
} from "./publications.ts";
import { queueSchema, queueStore } from "./queue-store.ts";
import { sharedInsights, sharedSchema } from "./shared-insights.ts";
import {
	isDeadWorker,
	transcriptionJobsSchema,
	workerStarted,
} from "./transcription-jobs.ts";

const limits = {
	maxProjects: 20,
	maxBytes: 32 * 1024 ** 2,
};
const maxProjectBytes = 8 * 1024 ** 2;
const sessionLifetime = 12 * 3600 * 1000;
const jobHistoryLifetime = 30 * 24 * 3600000;
const attemptWindow = 15 * 60 * 1000;
// Cookies are shared across loopback ports. Keep the separate Stripe
// rehearsal from replacing the founder's ordinary private session.
function cookieName() {
	if (process.env.VODLOOT_LICENSE_KEY) return "vodloot_license_session";
	return process.env.FIRSTCUT_BILLING === "stripe-test" &&
		process.env.FIRSTCUT_PRIMARY_PREVIEW !== "1"
		? "firstcut_test_session"
		: "firstcut_session";
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type TranscriptionEnd = "succeeded" | "failed" | "canceled";
type TranscriptionState = "running" | TranscriptionEnd | "interrupted";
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
		`${cookieName()}=${token}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=${age}${isTls(req) ? "; Secure" : ""}`,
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

function tokenDigest(req: IncomingMessage, token: string) {
	const hash = createHash("sha256");
	// Invalidate the previous local HTTP bearer tokens on the HTTPS workspace.
	if (process.env.VODLOOT_LICENSE_KEY && isTls(req))
		hash.update(
			publicBetaRequest(req)
				? "vodloot-web-session-v1:"
				: "vodloot-issuer-session-v1:",
		);
	else if (isTls(req)) hash.update("firstcut-secure-session-v1:");
	return hash.update(token).digest("hex");
}

function sessionDigest(req: IncomingMessage) {
	const cookie = cookieName();
	const token = req.headers.cookie
		?.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${cookie}=`))
		?.slice(cookie.length + 1);
	return token && /^[a-f0-9]{64}$/.test(token) ? tokenDigest(req, token) : null;
}

export function checkRecord(data: unknown, id: string) {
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
	if (process.platform === "win32") assertEncryptedVolume(directory);
	else if (lstatSync(actual).uid !== process.getuid?.())
		throw new Error("Use a workspace directory owned by this operator.");

	if (
		readdirSync(actual, { withFileTypes: true }).some(
			(entry) =>
				!(entry.name === "recording-work" && entry.isDirectory()) &&
				(!entry.isFile() ||
					lstatSync(join(actual, entry.name)).nlink !== 1 ||
					!/^(?:(?:accounts|owner|ops)\.sqlite(?:-wal|-shm|-journal)?|last-(?:backup|restore)\.json)$/.test(
						entry.name,
					)),
		)
	)
		throw new Error(
			"Use a dedicated account data directory containing only VODLoot workspace files.",
		);
	if (process.platform !== "win32") chmodSync(actual, 0o700);
	return actual;
}

/** Supply a dedicated directory outside every static and development serving root. */
export function createAccounts(
	directory: string | null,
	now: () => number = Date.now,
	provider?: Provider,
	options: LicenseOptions = {},
	attach?: (db: DatabaseSync) => { persist: () => void },
) {
	if (directory === null) {
		if (
			!attach ||
			provider ||
			options.signingKey ||
			process.env.FIRSTCUT_BILLING !== "off"
		)
			throw Error(
				"Desktop storage requires a local encrypted store and disabled payments.",
			);
	} else {
		if (attach) throw Error("Desktop storage must use in-memory SQLite.");
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		if (process.platform === "win32") assertEncryptedVolume(directory);
		else chmodSync(directory, 0o700);
	}
	const file =
		directory === null ? ":memory:" : join(directory, "accounts.sqlite");
	const db = new DatabaseSync(file);
	if (directory !== null && process.platform !== "win32")
		chmodSync(file, 0o600);
	db.exec(
		"PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;",
	);
	let store: { persist: () => void } | undefined;
	const changes = () => db.prepare("SELECT total_changes() AS n").get()?.n;
	function transaction<T>(fn: () => T): T {
		db.exec("BEGIN IMMEDIATE");
		try {
			const before = store && changes();
			const value = fn();
			if (store && before !== changes()) store.persist();
			db.exec("COMMIT");
			return value;
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
	}
	transaction(() => {
		const version = db.prepare("PRAGMA user_version").get()?.user_version;
		if (version === 7) return;
		if (typeof version !== "number" || version < 0 || version > 6)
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
		if (version < 2)
			db.exec(`
			CREATE TABLE access_codes(kind TEXT NOT NULL CHECK(kind IN ('invite','recover')), email TEXT NOT NULL, digest TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(kind,email));
		`);
		if (version < 3) db.exec(transcriptionJobsSchema);
		if (version < 4) db.exec(queueSchema);
		if (version < 5) db.exec(billingSchema);
		if (version < 6) db.exec(proSchema);
		db.exec(sharedSchema);
		db.exec("PRAGMA user_version=7");
	});
	const owner = ownerAuth(db, directory, now);
	db.exec(deviceSchema);
	store = attach?.(db);
	const shared = sharedInsights(db, now);
	shared.prune();
	if (options.local && options.signingKey)
		throw Error("Separate the license issuer from the desktop workspace.");
	const billing = billingStore(
		db,
		transaction,
		now,
		undefined,
		provider,
		owner.isOwner,
		options.local?.current,
	);
	const devices = options.signingKey
		? licensing(db, options.signingKey, billing.view, now)
		: undefined;
	const publications = publicationStore(db, now);
	const queue = queueStore(db, transaction, now);
	let protectedStorage = false;
	function requireProtectedStorage() {
		if (directory === null)
			throw Error("Owner access requires persistent storage.");
		if (!protectedStorage) {
			assertEncryptedVolume(directory);
			protectedStorage = true;
		}
	}
	function hasOwner() {
		const configured = Boolean(owner.ownerId());
		if (configured) requireProtectedStorage();
		return configured;
	}
	function userId(req: IncomingMessage): string | null {
		const digest = sessionDigest(req);
		if (!digest || (hasOwner() && !isTls(req))) return null;
		const row = db
			.prepare("SELECT user_id FROM sessions WHERE digest=? AND expires>?")
			.get(digest, now());
		if (row && publicBetaRequest(req) && owner.isOwner(String(row.user_id)))
			return null;
		return row ? String(row.user_id) : null;
	}
	const month = () => new Date(now()).toISOString().slice(0, 7);
	function usage(id: string) {
		const row = db
			.prepare(
				"SELECT COUNT(*) AS projects,COALESCE(SUM(bytes),0) AS bytes FROM projects WHERE user_id=?",
			)
			.get(id);
		const usedSeconds = monthSeconds(id, month());
		const entitlement = billing.view(id);
		return {
			...limits,
			plan: entitlement.plan,
			tester: !!entitlement.tester,
			maxSeconds: billing.maxSeconds(id),
			maxRecordingMinutes: billing.recordingMinutes(id),
			projects: Number(row?.projects),
			bytes: Number(row?.bytes),
			usedSeconds,
		};
	}
	function view(id: string | null) {
		if (!id) return { account: null, usage: null };
		return {
			account: {
				...db.prepare("SELECT id,email FROM users WHERE id=?").get(id),
				...(owner.isOwner(id) ? { owner: true } : {}),
			},
			usage: usage(id),
		};
	}
	function monthSeconds(owner: string, period: string) {
		const row = db
			.prepare(`
			SELECT COALESCE((SELECT seconds FROM usage WHERE user_id=? AND month=?),0)
				+ COALESCE((SELECT SUM(seconds) FROM transcription_jobs WHERE user_id=? AND month=? AND status='running'),0) AS total
		`)
			.get(owner, period, owner, period);
		return Number(row?.total);
	}
	// Distinct attempts prevent callbacks left over from a canceled run affecting its retry.
	const activeAttempts = new Set<string>();
	function pruneJobHistory(owner?: string) {
		const cutoff = now() - jobHistoryLifetime;
		if (owner)
			db.prepare(
				"DELETE FROM transcription_jobs WHERE user_id=? AND status!='running' AND updated_at<=?",
			).run(owner, cutoff);
		else
			db.prepare(
				"DELETE FROM transcription_jobs WHERE status!='running' AND updated_at<=?",
			).run(cutoff);
	}
	function checkProjectCapacity(
		owner: string,
		newBytes: number,
		previousBytes?: number,
	) {
		const totals = usage(owner);
		if (previousBytes === undefined && totals.projects >= limits.maxProjects)
			throw new AccountError(
				429,
				"Private workspace limit reached (20 projects). Export and delete a project first.",
			);
		if (totals.bytes - (previousBytes ?? 0) + newBytes > limits.maxBytes)
			throw new AccountError(
				413,
				"Private workspace storage limit reached (32 MiB). Export and delete a project first.",
			);
	}
	function checkNewRecordingProject(owner: string, id: string, bytes: number) {
		if (
			db
				.prepare("SELECT 1 FROM projects WHERE user_id=? AND id=?")
				.get(owner, id)
		)
			throw new AccountError(
				409,
				"This project ID is already in use. Check your workspace before importing again.",
			);
		checkProjectCapacity(owner, bytes);
	}
	function beginTranscription(
		owner: string,
		id: string,
		storeProject = false,
		background = false,
	) {
		if (!uuid.test(id)) throw new AccountError(400, "Invalid recording job.");
		const attempt = randomUUID();
		const started = workerStarted();
		transaction(() => {
			// The final JSON size becomes known only after recognition.
			if (storeProject) checkNewRecordingProject(owner, id, 1);
			pruneJobHistory(owner);
			const active = db
				.prepare(
					"SELECT COUNT(*) AS total,COUNT(CASE WHEN user_id=? THEN 1 END) AS mine FROM transcription_jobs WHERE status='running'",
				)
				.get(owner);
			if (
				Number(active?.total) >= 16 ||
				Number(active?.mine) >= 4 ||
				(!background && queue.full())
			)
				throw new AccountError(
					429,
					"Recording capacity reached. Wait for a job to finish or cancel an import.",
				);
			const inserted = db
				.prepare(`
				INSERT INTO transcription_jobs(user_id,id,status,worker_pid,worker_started,attempt,month,seconds,updated_at)
				VALUES(?,?,'running',?,?,?,NULL,0,?)
				ON CONFLICT(user_id,id) DO UPDATE SET status='running',worker_pid=excluded.worker_pid,
					worker_started=excluded.worker_started,attempt=excluded.attempt,month=NULL,seconds=0,updated_at=excluded.updated_at
				WHERE transcription_jobs.status IN ('interrupted','failed','canceled')
			`)
				.run(owner, id, process.pid, started, attempt, now());
			if (!inserted.changes)
				throw new AccountError(
					409,
					"This recording job is already running or has completed.",
				);
			db.prepare("DELETE FROM recording_queue WHERE user_id=? AND id=?").run(
				owner,
				id,
			);
		});
		return tracking(owner, id, attempt, storeProject);
	}
	function tracking(
		owner: string,
		id: string,
		attempt: string,
		storeProject: boolean,
	) {
		activeAttempts.add(attempt);
		function activeRow() {
			return db
				.prepare(
					"SELECT month,seconds FROM transcription_jobs WHERE user_id=? AND id=? AND attempt=? AND status='running'",
				)
				.get(owner, id, attempt);
		}
		function checkDuration(seconds: number) {
			const limit = billing.recordingMinutes(owner);
			if (!Number.isFinite(seconds) || seconds <= 0)
				throw new AccountError(400, "Invalid recording duration.");
			if (seconds > limit * 60)
				throw new AccountError(
					413,
					`Recording limit is ${limit} minutes on your plan.`,
				);
		}
		function reserve(seconds: number) {
			const charge = Math.ceil(seconds);
			if (!Number.isSafeInteger(charge) || charge <= 0)
				throw new AccountError(400, "Invalid recording duration.");
			transaction(() => {
				const row = activeRow();
				if (!row)
					throw new AccountError(409, "Recording job is no longer active.");
				if (row.seconds === charge) return;
				checkDuration(charge);
				if (row.seconds !== 0)
					throw new AccountError(
						409,
						"This recording job already has a duration.",
					);
				if (!queue.active(attempt) && queue.full())
					throw new AccountError(
						429,
						"Speech workers are busy. Reload the workspace to queue this import.",
					);
				const period = month();
				const maxSeconds = billing.maxSeconds(owner);
				if (monthSeconds(owner, period) + charge > maxSeconds)
					throw new AccountError(
						429,
						`Monthly transcription limit reached (${maxSeconds / 60} minutes per account, UTC calendar month).`,
					);
				db.prepare(
					"UPDATE transcription_jobs SET seconds=?,month=?,updated_at=? WHERE user_id=? AND id=?",
				).run(charge, period, now(), owner, id);
			});
		}
		function finish(
			state: TranscriptionEnd,
			record?: unknown,
			error: string | null = null,
		) {
			if (!activeAttempts.has(attempt)) return;
			transaction(() => {
				const row = activeRow();
				if (!row) return;
				if (state === "succeeded") {
					if (!row.seconds)
						throw new AccountError(
							409,
							"A completed recording needs a measured duration.",
						);
					if (storeProject) {
						const payload = checkRecord(record, id);
						const bytes = Buffer.byteLength(payload);
						checkNewRecordingProject(owner, id, bytes);
						db.prepare(
							"INSERT INTO projects(user_id,id,revision,payload,bytes) VALUES(?,?,1,?,?)",
						).run(owner, id, payload, bytes);
					}
					db.prepare(
						"INSERT INTO usage VALUES(?,?,?) ON CONFLICT(user_id,month) DO UPDATE SET seconds=seconds+excluded.seconds",
					).run(owner, row.month, row.seconds);
				}
				db.prepare(
					"UPDATE transcription_jobs SET status=?,updated_at=? WHERE user_id=? AND id=?",
				).run(state, now(), owner, id);
				db.prepare(
					"UPDATE recording_queue SET stage='done',percent=NULL,error=? WHERE token=?",
				).run(error, attempt);
			});
			activeAttempts.delete(attempt);
		}
		function enqueue(
			title: string,
			format: string,
			duration: number,
			publish: () => void,
		) {
			transaction(() => {
				if (!activeRow())
					throw new AccountError(409, "This upload is no longer active.");
				checkDuration(duration);
				db.prepare(
					"INSERT INTO recording_queue(user_id,id,token,title,format,duration,submitted) VALUES(?,?,?,?,?,?,?)",
				).run(owner, id, attempt, title, format, duration, now());
				publish();
			});
			activeAttempts.delete(attempt);
		}
		return {
			reserve,
			recordingMinutes: () =>
				Math.max(
					billing.recordingMinutes(owner),
					Math.ceil(Number(activeRow()?.seconds ?? 0) / 60),
				),
			finish,
			enqueue,
			attempt,
			detach: () => activeAttempts.delete(attempt),
		};
	}
	function transcriptionStatus(
		owner: string,
		id: string,
	): TranscriptionState | null {
		const row = db
			.prepare(
				"SELECT status FROM transcription_jobs WHERE user_id=? AND id=? AND (status='running' OR updated_at>?)",
			)
			.get(owner, id, now() - jobHistoryLifetime);
		return row ? (row.status as TranscriptionState) : null;
	}
	function recoverTranscriptions(owner?: string) {
		pruneJobHistory(owner);
		// Update only attempts observed in this scan. A concurrent retry can reuse a job ID.
		const query =
			"SELECT user_id,id,attempt,worker_pid,worker_started FROM transcription_jobs WHERE status='running' AND NOT EXISTS (SELECT 1 FROM recording_queue q WHERE q.token=transcription_jobs.attempt)";
		const rows = owner
			? db.prepare(`${query} AND user_id=?`).all(owner)
			: db.prepare(query).all();
		const dead = new Map<string, boolean>();
		const interrupt = db.prepare(
			"UPDATE transcription_jobs SET status='interrupted',updated_at=? WHERE user_id=? AND id=? AND attempt=? AND status='running'",
		);
		for (const row of rows) {
			const key = `${row.worker_pid}:${row.worker_started}`;
			if (!dead.has(key))
				dead.set(
					key,
					isDeadWorker(Number(row.worker_pid), String(row.worker_started)),
				);
			if (dead.get(key)) interrupt.run(now(), row.user_id, row.id, row.attempt);
		}
	}
	function close() {
		// An embedded Vite server can close while other workspaces share the same Node process.
		try {
			if (activeAttempts.size)
				transaction(() => {
					const interrupt = db.prepare(
						"UPDATE transcription_jobs SET status='interrupted',updated_at=? WHERE status='running' AND attempt=? AND NOT EXISTS(SELECT 1 FROM recording_queue q WHERE q.token=transcription_jobs.attempt)",
					);
					for (const attempt of activeAttempts) interrupt.run(now(), attempt);
				});
		} finally {
			activeAttempts.clear();
			db.close();
		}
	}
	function takeAttempt(req: IncomingMessage, email: string) {
		// Public failures must never lock out the private SSH dashboard.
		const scope = publicBetaRequest(req) ? "public:" : "";
		const all = `${scope}all`;
		const address = `${scope}email:${email}`;
		return transaction(() => {
			db.prepare("DELETE FROM attempts WHERE expires<=?").run(now());
			for (const [key, max] of [
				[all, 40],
				[address, 8],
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
			const expires = db
				.prepare("SELECT expires FROM attempts WHERE key=?")
				.get(all)?.expires;
			return { all, address, expires };
		});
	}
	function releaseSuccessfulAttempt({
		all,
		address,
		expires,
	}: ReturnType<typeof takeAttempt>) {
		if (typeof expires === "number")
			db.prepare(
				"UPDATE attempts SET count=count-1 WHERE key=? AND expires=? AND count>0",
			).run(all, expires);
		db.prepare("DELETE FROM attempts WHERE key=?").run(address);
	}
	// Call inside the same write transaction that checks the operator and target.
	function issueInsideTransaction(
		requested: CodeKind | "tester",
		rawEmail: string,
		recoveryFor?: "owner" | "tester",
	) {
		const email = normalizeEmail(rawEmail);
		const kind = requested === "tester" ? "invite" : requested;
		const existing = db
			.prepare("SELECT id FROM users WHERE email=?")
			.get(email);
		// Check the current grant, owner binding and account in the same
		// transaction that replaces the one-time code. Never use display roles.
		if (kind === "recover" && recoveryFor === "tester") {
			if (
				!existing ||
				options.local ||
				!hasOwner() ||
				owner.isOwner(String(existing.id)) ||
				!db
					.prepare("SELECT 1 FROM tester_grants WHERE user_id=?")
					.get(existing.id)
			)
				throw Error("Choose an active tester account.");
		}
		if (kind === "recover" && recoveryFor === "owner") {
			if (!existing || !owner.isOwner(String(existing.id)))
				throw Error("Choose the designated owner.");
			owner.event("owner.recovery-issued");
		} else if (
			kind === "recover" &&
			existing &&
			owner.isOwner(String(existing.id))
		)
			throw Error("Use the verified owner recovery command.");
		if (kind === "recover" && !existing)
			throw new AccountError(404, "Account unavailable for recovery.");
		if (kind === "invite" && existing)
			throw new AccountError(409, "An account already exists for this email.");
		const code = randomBytes(32).toString("base64url");
		db.prepare(
			"DELETE FROM access_codes WHERE expires<=? OR (kind=? AND email=?)",
		).run(now(), kind, email);
		const digest = createHash("sha256").update(code).digest("hex");
		db.prepare(
			"INSERT INTO access_codes VALUES (?,?,?,?) ON CONFLICT(kind,email) DO UPDATE SET digest=excluded.digest,expires=excluded.expires",
		).run(kind, email, digest, now() + codeLifetime[kind]);
		if (requested === "tester")
			db.prepare("INSERT INTO tester_codes VALUES('invite',?,?)").run(
				email,
				digest,
			);
		return code;
	}
	function issueCode(
		kind: CodeKind | "tester",
		email: string,
		recoveryFor?: "owner" | "tester",
	) {
		return transaction(() => issueInsideTransaction(kind, email, recoveryFor));
	}
	function endInsideTransaction(email: string) {
		const pending = db
			.prepare(
				"DELETE FROM access_codes WHERE kind='invite' AND email=? AND digest IN (SELECT digest FROM tester_codes)",
			)
			.run(email);
		const ended = db
			.prepare(
				"DELETE FROM tester_grants WHERE user_id=(SELECT id FROM users WHERE email=?) RETURNING user_id",
			)
			.get(email);
		// Do not leave a tester reset usable after access ends. A
		// designated owner's separate reset must remain untouched.
		if (ended && !owner.isOwner(String(ended.user_id)))
			db.prepare(
				"DELETE FROM access_codes WHERE kind='recover' AND email=?",
			).run(email);
		return !!(pending.changes || ended);
	}
	// A reference identifies exactly one invitation or redeemed tester, without
	// returning the stored code digest, session token, or account identifier.
	function testerRows(session: string, target?: string) {
		const at = now();
		return db
			.prepare(`
			SELECT email, expires, identity FROM (
				SELECT t.email, a.expires, t.digest AS identity
				FROM tester_codes t JOIN access_codes a USING (kind, email, digest)
				UNION ALL
				SELECT u.email, NULL, u.id FROM tester_grants g JOIN users u ON u.id=g.user_id
				WHERE NOT EXISTS (SELECT 1 FROM owner_auth.binding WHERE id=u.id)
			) WHERE (? IS NULL OR email=?) ORDER BY expires IS NULL, expires DESC, email`)
			.all(target ?? null, target ?? null)
			.map((row) => {
				const expiresAt = row.expires === null ? null : Number(row.expires);
				const status =
					expiresAt === null
						? "active"
						: expiresAt > at
							? "pending"
							: "expired";
				const ref = createHash("sha256")
					.update(JSON.stringify([session, status, row.email, row.identity]))
					.digest("base64url");
				return { email: String(row.email), status, expiresAt, ref };
			});
	}
	function changeTester(input: Fields, session: string) {
		const { action, ref } = input;
		const email = normalizeEmail(input.email);
		if (
			typeof action !== "string" ||
			!["create", "replace", "cancel", "revoke", "recover"].includes(action) ||
			Object.keys(input).some((k) => !["action", "email", "ref"].includes(k)) ||
			(action === "create" ? ref !== undefined : typeof ref !== "string") ||
			/[\p{Cc}\p{Cf}]/u.test(email)
		)
			throw new AccountError(400, "Check the email and selected action.");
		const stale = () =>
			new AccountError(
				409,
				"This address or invitation has changed. Refresh the tester list.",
			);
		const row = testerRows(session, email)[0];
		if (action === "create") {
			if (
				row ||
				db
					.prepare(
						"SELECT 1 FROM users WHERE email=? UNION ALL SELECT 1 FROM access_codes WHERE kind='invite' AND email=? AND expires>?",
					)
					.get(email, email, now())
			)
				throw stale();
		} else if (
			!row ||
			row.ref !== ref ||
			(action === "revoke" || action === "recover") !==
				(row.status === "active")
		)
			throw stale();
		const currentTime = now();
		if (action === "cancel" || action === "revoke") {
			if (!endInsideTransaction(email)) throw stale();
			owner.event(
				action === "cancel" ? "tester.invite-canceled" : "tester.access-ended",
			);
			return { ok: true };
		}
		const recent = db
			.prepare(
				"SELECT COUNT(*) AS n FROM owner_auth.events WHERE at>? AND event IN ('tester.invited','tester.replaced','tester.reset-issued')",
			)
			.get(currentTime - 60000);
		if (Number(recent?.n) >= 20)
			throw new AccountError(
				429,
				"Wait a minute before generating another link or code.",
			);
		const recovery = action === "recover";
		const code = recovery
			? issueInsideTransaction("recover", email, "tester")
			: issueInsideTransaction("tester", email);
		const expiresAt = Number(
			db
				.prepare("SELECT expires FROM access_codes WHERE email=? AND kind=?")
				.get(email, recovery ? "recover" : "invite")?.expires,
		);
		owner.event(
			recovery
				? "tester.reset-issued"
				: action === "create"
					? "tester.invited"
					: "tester.replaced",
		);
		return recovery
			? { ok: true, code, expiresAt }
			: {
					ok: true,
					link: `https://app.vodloot.com/#tester/${code}`,
					expiresAt,
				};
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
		const attempt = takeAttempt(req, email);
		const target = db.prepare("SELECT id FROM users WHERE email=?").get(email);
		const isOwnerAttempt = !!target && owner.isOwner(String(target.id));
		if (isOwnerAttempt && publicBetaRequest(req) && action === "recover")
			throw new AccountError(
				403,
				"The access code is invalid or expired. Check the email and code, or ask for a new one.",
			);
		if (isOwnerAttempt && action === "recover")
			owner.event("owner.recovery-attempt");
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
					(isOwnerAttempt && publicBetaRequest(req)) ||
					!timingSafeEqual(
						hash,
						Buffer.from(String(user.password_hash), "hex"),
					))
			)
				throw invalidLogin();
			const token = action === "recover" ? "" : randomBytes(32).toString("hex");
			const id = action === "invite" ? randomUUID() : String(user?.id);
			transaction(() => {
				// Read the grant before consuming its parent code in the same transaction.
				const tester =
					action === "invite" &&
					db
						.prepare("SELECT 1 FROM tester_codes WHERE email=? AND digest=?")
						.get(email, codeDigest);
				if (publicBetaRequest(req)) {
					if (action === "invite" && !tester) throw invalidCode();
					if (owner.isOwner(id))
						throw action === "login" ? invalidLogin() : invalidCode();
				}
				if (
					action !== "login" &&
					!db
						.prepare(`DELETE FROM access_codes WHERE ${matchCode}`)
						.run(action, email, codeDigest, now()).changes
				)
					throw invalidCode();
				if (hasOwner() && !isTls(req))
					throw new AccountError(403, "Use the secure private workspace.");
				if (action === "invite") {
					const added = db
						.prepare(
							"INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING",
						)
						.run(id, email, salt, hash.toString("hex"));
					if (!added.changes) throw invalidCode();
					if (tester) db.prepare("INSERT INTO tester_grants VALUES(?)").run(id);
				} else if (action === "recover") {
					const updated = db
						.prepare(
							"UPDATE users SET salt=?,password_hash=? WHERE id=? AND email=?",
						)
						.run(salt, hash.toString("hex"), id, email);
					if (!updated.changes) throw invalidCode();
					db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
					db.prepare(
						"DELETE FROM owner_auth.desktop_devices WHERE user_id=?",
					).run(id);
					if (owner.isOwner(id)) {
						owner.reset();
						owner.event("owner.password-reset");
					}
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
						tokenDigest(req, token),
						id,
						now() + sessionLifetime,
					);
				if (action === "login" && owner.isOwner(id)) {
					owner.event("owner.signed-in");
					owner.grant(tokenDigest(req, token));
				}
				releaseSuccessfulAttempt(attempt);
			});
			setSessionCookie(req, res, token);
			return view(token ? id : null);
		} catch (error) {
			if (isOwnerAttempt && action === "login")
				owner.event("owner.sign-in-failed");
			throw error;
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
	function projectRecords(owner: string) {
		return db
			.prepare(
				"SELECT payload,revision FROM projects WHERE user_id=? ORDER BY id",
			)
			.all(owner)
			.map((row) => ({
				record: JSON.parse(String(row.payload)),
				revision: row.revision,
			}));
	}
	function recordingJobs(owner: string, limit: number) {
		pruneJobHistory(owner);
		return db
			.prepare(
				"SELECT id,CASE WHEN status='running' AND EXISTS(SELECT 1 FROM recording_queue q WHERE q.token=transcription_jobs.attempt AND q.started IS NULL) THEN 'queued' ELSE status END AS state,updated_at AS updated,seconds FROM transcription_jobs WHERE user_id=? ORDER BY updated_at DESC,rowid DESC LIMIT ?",
			)
			.all(owner, limit);
	}
	async function deleteAccount(
		req: IncomingMessage,
		res: ServerResponse,
		accountId: string,
	) {
		const { password, confirmation } = await body(req, 4096);
		if (
			confirmation !== "DELETE" ||
			typeof password !== "string" ||
			password.length < 12 ||
			password.length > 128
		)
			throw new AccountError(
				400,
				"Enter your current password and type DELETE to delete this account.",
			);
		guardUser(req);
		const user = db
			.prepare("SELECT email,salt,password_hash FROM users WHERE id=?")
			.get(accountId);
		if (!user) throw new AccountError(401, "Sign in again.");
		if (inFlight >= 2)
			throw new AccountError(
				429,
				"Account verification is busy. Try again shortly.",
			);
		const attempt = takeAttempt(req, String(user.email));
		inFlight++;
		try {
			const hash = await derive(password, String(user.salt));
			if (
				!timingSafeEqual(hash, Buffer.from(String(user.password_hash), "hex"))
			)
				throw new AccountError(403, "The current password was incorrect.");
			recoverTranscriptions(accountId);
			transaction(() => {
				guardUser(req);
				if (owner.isOwner(accountId))
					throw new AccountError(
						403,
						"Revoke the owner designation before deleting this account.",
					);
				if (
					db
						.prepare(
							"SELECT 1 FROM transcription_jobs WHERE user_id=? AND status='running' LIMIT 1",
						)
						.get(accountId)
				)
					throw new AccountError(
						409,
						"Wait for your recording to finish or cancel it before deleting this account.",
					);
				if (
					db
						.prepare(
							"SELECT 1 FROM subscriptions WHERE user_id=? AND mode='stripe-test' AND status NOT IN ('canceled','expired')",
						)
						.get(accountId)
				)
					throw new AccountError(
						409,
						"Wait for the Stripe test checkout to expire or end the test subscription in Stripe. Refresh its status before deleting this account.",
					);
				const removed = db
					.prepare(
						"DELETE FROM users WHERE id=? AND salt=? AND password_hash=?",
					)
					.run(accountId, user.salt, user.password_hash);
				if (!removed.changes)
					throw new AccountError(
						409,
						"Your account credentials changed. Sign in again.",
					);
				db.prepare(
					"DELETE FROM owner_auth.desktop_devices WHERE user_id=?",
				).run(accountId);
				db.prepare("DELETE FROM access_codes WHERE email=?").run(user.email);
				releaseSuccessfulAttempt(attempt);
			});
			setSessionCookie(req, res, "");
			return { account: null, usage: null };
		} finally {
			inFlight--;
		}
	}
	async function dispatch(
		req: IncomingMessage,
		res: ServerResponse,
		readiness?: () => Promise<boolean>,
	) {
		if (hasOwner()) {
			if (!isTls(req))
				throw new AccountError(403, "Use the secure private workspace.");
			requireProtectedStorage();
		}
		if (!sameOrigin(req))
			throw new AccountError(403, "Use this application's local address.");
		const route = req.url?.split("?")[0];
		if (
			devices &&
			isTls(req) &&
			req.method === "POST" &&
			(route === "/api/account/device/start" ||
				route === "/api/account/device/refresh" ||
				route === "/api/account/device/feedback")
		) {
			if (route.endsWith("/feedback")) {
				const input = await body(req, 16384);
				return transaction(() =>
					shared.submit(devices.linkedAccount(input.token), input, true),
				);
			}
			const input = await body(req, 512);
			return devices.issue(route.endsWith("/start"), input.token);
		}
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
		if (
			route === "/api/account/owner" ||
			route === "/api/account/owner/verify" ||
			route === "/api/account/owner/testers"
		) {
			const guardOwner = () => {
				const account = userId(req);
				if (
					!isTls(req) ||
					!account ||
					!owner.isOwner(account) ||
					req.headers["x-firstcut-account"] !== account
				)
					throw new AccountError(404, "Unknown workspace operation.");
				requireProtectedStorage();
				return account;
			};
			const id = guardOwner();
			const digest = sessionDigest(req);
			if (!digest) throw new AccountError(404, "Unknown workspace operation.");
			// Only the separate private dashboard supplies this capability. Neither
			// a forwarded header nor an owner cookie on the public host can enable it.
			const manage =
				readiness &&
				operatorConnection(req) &&
				privateOrigin() === "https://app.vodloot.com" &&
				!billing.enabled &&
				!options.local &&
				process.env.FIRSTCUT_BILLING === "off";
			if (route === "/api/account/owner/testers") {
				if (!manage || req.url !== route || !readiness)
					throw new AccountError(404, "Unknown workspace operation.");
				const verify = () => {
					guardOwner();
					if (!owner.expires(digest))
						throw new AccountError(428, "Verify your owner account again.");
				};
				verify();
				if (req.method !== "GET" && req.method !== "POST")
					throw new AccountError(405, "Use the tester access panel.");
				const input = req.method === "POST" ? await body(req, 2048) : null;
				verify();
				const needsCheck =
					!input || (input.action !== "cancel" && input.action !== "revoke");
				const ready = needsCheck && (await readiness().catch(() => false));
				return transaction(() => {
					// Never keep a write lock during async checks. Authorization, target
					// version and the actual change are checked together afterwards.
					verify();
					if (!input) return { ready, testers: testerRows(digest) };
					if (needsCheck && !ready)
						throw new AccountError(
							503,
							"Check service health and recovery before issuing a link or code.",
						);
					return changeTester(input, digest);
				});
			}
			if (route === "/api/account/owner/verify" && req.method === "POST") {
				const { password } = await body(req, 4096);
				guardOwner();
				if (owner.throttled() || inFlight >= 2)
					throw new AccountError(
						429,
						"Too many attempts. Wait five minutes before retrying.",
					);
				const user = db
					.prepare("SELECT email,salt,password_hash FROM users WHERE id=?")
					.get(id);
				if (!user) throw new AccountError(404, "Unknown workspace operation.");
				const email = String(user.email);
				const attempt = takeAttempt(req, email);
				inFlight++;
				try {
					const matches =
						typeof password === "string" &&
						password.length >= 12 &&
						password.length <= 128 &&
						timingSafeEqual(
							await derive(password, String(user.salt)),
							Buffer.from(String(user.password_hash), "hex"),
						);
					const token = randomBytes(32).toString("hex");
					const fresh = tokenDigest(req, token);
					const status = transaction(() => {
						if (
							guardOwner() !== id ||
							!db
								.prepare(
									"SELECT 1 FROM users WHERE id=? AND salt=? AND password_hash=?",
								)
								.get(id, user.salt, user.password_hash)
						)
							throw new AccountError(404, "Unknown workspace operation.");
						if (owner.throttled()) return 429;
						if (!matches) {
							owner.failed();
							return 403;
						}
						// Never elevate a copied cookie. Only this response receives the new session.
						db.prepare(
							"UPDATE sessions SET digest=?,expires=? WHERE digest=? AND user_id=?",
						).run(fresh, now() + sessionLifetime, digest, id);
						owner.grant(fresh);
						releaseSuccessfulAttempt(attempt);
						return 200;
					});
					if (status !== 200)
						throw new AccountError(
							status,
							status === 429
								? "Too many attempts. Wait five minutes before retrying."
								: "The account password was incorrect.",
						);
					setSessionCookie(req, res, token);
					return { ok: true };
				} finally {
					inFlight--;
				}
			}
			if (route === "/api/account/owner" && req.method === "GET") {
				const state = transaction(() => {
					guardOwner();
					const expiresAt = owner.expires(digest);
					if (!expiresAt)
						throw new AccountError(
							428,
							"Sign in again to view the owner dashboard.",
						);
					return { expiresAt, securityEvents: owner.events() };
				});
				if (directory === null)
					throw new AccountError(404, "Unknown workspace operation.");
				const report = await buildOwnerReport(
					directory,
					state.securityEvents,
					!!devices || !!manage,
				);
				guardOwner();
				if (!owner.expires(digest))
					throw new AccountError(403, "Verification expired. Verify again.");
				const analytics = transaction(() => {
					guardOwner();
					shared.prune();
					return ownerAnalytics(db, billing.view, now(), billing.mode);
				});
				guardOwner();
				if (!owner.expires(digest))
					throw new AccountError(403, "Verification expired.");
				return {
					report: { ...report, analytics },
					expiresAt: state.expiresAt,
					...(manage ? { testerManagement: true } : {}),
				};
			}
			throw new AccountError(404, "Unknown workspace operation.");
		}
		const account = guardUser(req);
		if (
			devices &&
			isTls(req) &&
			route === "/api/account/devices" &&
			(req.method === "POST" || req.method === "GET")
		) {
			const input = req.method === "POST" ? await body(req, 512) : undefined;
			if (guardUser(req) !== account)
				throw new AccountError(412, "Account changed.");
			return transaction(() => devices.manage(account, input));
		}
		if (
			options.local &&
			isTls(req) &&
			route === "/api/account/activation" &&
			(req.method === "GET" || req.method === "POST")
		) {
			const input = req.method === "POST" ? await body(req, 512) : undefined;
			if (guardUser(req) !== account)
				throw new AccountError(412, "Account changed.");
			return options.local.status(input?.action);
		}
		if (
			route === "/api/account/feedback" &&
			req.method === "POST" &&
			isTls(req)
		) {
			const input = await body(req, 16384);
			if (guardUser(req) !== account)
				throw new AccountError(412, "Account changed.");
			if (options.local) {
				const u = usage(account);
				if (!options.local.share || !options.local.current())
					throw new AccountError(403, "Link your device to share feedback.");
				return options.local.share({
					action: "share",
					worked: input.worked,
					obstacle: input.obstacle,
					change: input.change,
					next_use: input.next_use,
					...(input.includeUsage === true
						? {
								includeUsage: true,
								month: month(),
								seconds: u.usedSeconds,
								projects: u.projects,
							}
						: {}),
				});
			}
			return transaction(() => shared.submit(account, input));
		}
		if (route === "/api/account/intel") {
			const check = () => {
				if (guardUser(req) !== account || billing.view(account).plan !== "pro")
					throw new AccountError(
						403,
						"Intel Lite requires Pro or a tester invitation.",
					);
			};
			check();
			if (req.method === "GET") return publications.list(account);
			if (req.method !== "PUT" && req.method !== "DELETE")
				throw new AccountError(405, "Unsupported operation.");
			const input = await body(req, 8192);
			return transaction(() => {
				check();
				return publications.change(account, input, req.method === "DELETE");
			});
		}
		if (route === "/api/account/billing" && billing.enabled && isTls(req)) {
			if (req.method === "GET") return billing.view(account);
			if (req.method === "POST") {
				const input = await body(req, 512);
				const origin = localOrigin(req);
				if (!origin) throw new AccountError(403, "Invalid origin.");
				return billing.change(account, input, origin, () => {
					if (guardUser(req) !== account)
						throw new AccountError(412, "Account changed.");
				});
			}
		}
		if (
			route === "/api/account/delete" &&
			req.method === "POST" &&
			owner.isOwner(account)
		)
			throw new AccountError(
				403,
				"Revoke the owner designation on the account host before deleting this account.",
			);
		if (route === "/api/account/delete" && req.method === "POST")
			return deleteAccount(req, res, account);
		if (route === "/api/account/export" && req.method === "GET") {
			return transaction(() => {
				guardUser(req);
				if (owner.isOwner(account) && !owner.expires(sessionDigest(req) ?? ""))
					throw new AccountError(
						428,
						"Verify in the owner dashboard, then return here to export your workspace.",
					);
				return {
					version: 1,
					...view(account),
					...(!options.local ? { shared: shared.read(account) } : {}),
					...(billing.enabled ? { billing: billing.view(account) } : {}),
					projects: projectRecords(account),
					publications: publications.list(account),
					monthlyUsage: db
						.prepare(
							"SELECT month,seconds FROM usage WHERE user_id=? ORDER BY month",
						)
						.all(account),
					recordingJobs: recordingJobs(account, -1),
				};
			});
		}
		if (route === "/api/account/recording-jobs" && req.method === "GET")
			return { jobs: recordingJobs(account, 10) };
		if (route === "/api/account/projects" && req.method === "GET")
			return { projects: projectRecords(account) };
		const id = route?.match(/^\/api\/account\/projects\/([^/]+)$/)?.[1];
		if (id && uuid.test(id) && req.method === "GET") {
			const entry = db
				.prepare(
					"SELECT payload,revision FROM projects WHERE user_id=? AND id=?",
				)
				.get(account, id);
			if (!entry) throw new AccountError(404, "Project unavailable.");
			return {
				record: JSON.parse(String(entry.payload)),
				revision: entry.revision,
			};
		}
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
				db.prepare(
					"DELETE FROM recording_queue WHERE user_id=? AND id=? AND stage='done'",
				).run(account, id);
				return { ok: true };
			}
			const bytes = Buffer.byteLength(payload);
			checkProjectCapacity(account, bytes, old ? Number(old.bytes) : undefined);
			db.prepare(
				"INSERT INTO projects VALUES(?,?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,bytes=excluded.bytes",
			).run(account, id, revision + 1, payload, bytes);
			publications.prune(account, id, payload);
			return { revision: revision + 1 };
		});
	}
	async function handle(
		req: IncomingMessage,
		res: ServerResponse,
		readiness?: () => Promise<boolean>,
	) {
		res.setHeader("Content-Type", "application/json");
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		try {
			const result = await dispatch(req, res, readiness);
			res.end(JSON.stringify(result));
		} catch (error) {
			const expected =
				error instanceof AccountError ||
				error instanceof BillingError ||
				error instanceof LicenseError ||
				error instanceof PublicationError;
			res.statusCode = expected ? error.status : 500;
			res.end(
				JSON.stringify({
					error: expected ? error.message : "Private workspace request failed.",
				}),
			);
		}
	}
	return {
		licensing: !!devices,
		async updateDevice(req: IncomingMessage) {
			if (
				!devices ||
				!isTls(req) ||
				!sameOrigin(req) ||
				req.method !== "POST" ||
				req.headers.cookie !== undefined
			)
				throw new AccountError(403, "Use the linked desktop.");
			requireProtectedStorage();
			const input = await body(req, 512);
			const platform = input.platform;
			if (
				Object.keys(input).length !== 2 ||
				(platform !== "mac" && platform !== "windows")
			)
				throw new AccountError(400, "Check update request.");
			const id = devices.linkedAccount(input.token);
			const access = billing.view(id);
			if (!access.ownerAccess && !access.tester)
				throw new AccountError(403, "Tester access required.");
			return { id, platform };
		},
		billing,
		hasOwner,
		designateOwner: (rawEmail: string) => {
			requireProtectedStorage();
			return transaction(() => {
				const user = db
					.prepare("SELECT id FROM users WHERE email=?")
					.get(normalizeEmail(rawEmail));
				if (!user)
					throw Error("The selected workspace account does not exist.");
				if (
					db
						.prepare(
							"SELECT 1 FROM subscriptions WHERE user_id=? AND mode='stripe-test' AND status NOT IN ('canceled','expired')",
						)
						.get(user.id)
				)
					throw Error(
						"Close any test checkout or end the test subscription and refresh its status before designating the owner.",
					);
				owner.designate(String(user.id));
				db.prepare("DELETE FROM access_codes WHERE email=?").run(
					normalizeEmail(rawEmail),
				);
			});
		},
		revokeOwner: () =>
			transaction(() => {
				db.prepare(
					"DELETE FROM access_codes WHERE email=(SELECT email FROM users WHERE id=?)",
				).run(owner.ownerId() ?? null);
				owner.revoke();
			}),
		recoverOwner: (rawEmail: string) => {
			requireProtectedStorage();
			return issueCode("recover", rawEmail, "owner");
		},
		recoverTester: (rawEmail: string) => {
			requireProtectedStorage();
			return issueCode("recover", rawEmail, "tester");
		},
		handle,
		userId,
		beginTranscription,
		queue,
		claimRecording: () => {
			const job = queue.claim();
			if (job)
				return { job, handle: tracking(job.user_id, job.id, job.token, true) };
		},
		transcriptionStatus,
		recoverTranscriptions,
		endTest: (email: string) =>
			transaction(() => endInsideTransaction(normalizeEmail(email))),
		issueCode: (kind: CodeKind | "tester", email: string) =>
			issueCode(kind, email),
		close,
	};
}
