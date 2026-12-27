import type { DatabaseSync } from "node:sqlite";
import { isDeadWorker, workerStarted } from "./transcription-jobs.ts";

export function capacity(name: string, fallback: number, ceiling: number) {
	const value = process.env[name];
	if (value === undefined) return fallback;
	if (!/^[1-9]$/.test(value) || Number(value) > ceiling)
		throw new Error(`Set ${name} to a whole number between 1 and ${ceiling}.`);
	return Number(value);
}
export const workerCount = capacity(
	"FIRSTCUT_WORKERS",
	process.platform === "linux" ? 1 : 2,
	2,
);
export const queueSchema = `
	CREATE TABLE recording_queue (
		user_id TEXT NOT NULL, id TEXT NOT NULL, token TEXT NOT NULL UNIQUE,
		title TEXT NOT NULL, format TEXT NOT NULL, duration REAL NOT NULL,
		submitted INTEGER NOT NULL, started INTEGER, retries INTEGER NOT NULL DEFAULT 0,
		stage TEXT NOT NULL DEFAULT 'queued', percent INTEGER, error TEXT,
		PRIMARY KEY(user_id,id),
		FOREIGN KEY(user_id,id) REFERENCES transcription_jobs(user_id,id) ON DELETE CASCADE
	);
`;

const live = `FROM recording_queue q JOIN transcription_jobs t USING(user_id,id)
	WHERE t.status='running' AND t.attempt=q.token`;
const waiting = `${live} AND q.started IS NULL ORDER BY q.submitted,q.rowid`;
type Job = {
	user_id: string;
	id: string;
	token: string;
	title: string;
	format: string;
	duration: number;
	submitted: number;
	started: number | null;
	percent: number | null;
};
type Transaction = <T>(fn: () => T) => T;

export function queueMetrics(db: DatabaseSync, time = Date.now()) {
	const counts = db
		.prepare(`SELECT COUNT(started) AS processing, COUNT(*)-COUNT(started) AS waiting,
		MIN(CASE WHEN started IS NULL THEN submitted END) AS oldest ${live}`)
		.get();
	const recent = db
		.prepare(`SELECT COUNT(*) AS samples, AVG(started-submitted) AS waitMs,
		AVG(t.updated_at-started) AS timeMs, SUM(t.updated_at-started)*1.0/SUM(t.seconds) AS msPerSecond
		FROM recording_queue q JOIN transcription_jobs t USING(user_id,id)
		WHERE t.status='succeeded' AND q.started IS NOT NULL AND t.updated_at>q.started AND q.retries=0 AND t.updated_at>=?`)
		.get(time - 30 * 86400000);
	return {
		processing: Number(counts?.processing),
		waiting: Number(counts?.waiting),
		oldest: Number(counts?.oldest),
		samples: Number(recent?.samples),
		waitMs: Number(recent?.waitMs),
		timeMs: Number(recent?.timeMs),
		msPerSecond: Number(recent?.msPerSecond),
	};
}

export function queueStore(
	db: DatabaseSync,
	transaction: Transaction,
	now: () => number,
) {
	const peek = db.prepare(`SELECT q.* ${waiting} LIMIT 1`);
	const running = db.prepare(`SELECT q.* ${live} AND started IS NOT NULL`);
	// Old private clients keep the request open. Their reservations also
	// occupy a speech slot, but unsubmitted uploads do not.
	const occupied = db.prepare(`SELECT count(*) AS n FROM transcription_jobs t
        LEFT JOIN recording_queue q ON q.token=t.attempt
        WHERE t.status='running' AND (q.started IS NOT NULL OR (q.token IS NULL AND t.seconds>0))`);
	function full() {
		return Number(occupied.get()?.n) >= workerCount;
	}
	function claim() {
		if (!peek.get()) return;
		return transaction(() => {
			if (full()) return;
			const job = peek.get() as Job | undefined;
			if (!job) return;
			const time = now();
			db.prepare(
				"UPDATE recording_queue SET started=?,stage='decoding' WHERE token=?",
			).run(time, job.token);
			db.prepare(
				"UPDATE transcription_jobs SET worker_pid=?,worker_started=?,updated_at=? WHERE user_id=? AND id=?",
			).run(process.pid, workerStarted(), time, job.user_id, job.id);
			return job;
		});
	}
	function restart(token: string) {
		const row = db
			.prepare(
				`SELECT q.retries,q.user_id,q.id ${live} AND token=? AND started IS NOT NULL`,
			)
			.get(token);
		if (!row) return;
		if (Number(row.retries) >= 2) {
			db.prepare(
				"UPDATE transcription_jobs SET status='failed',updated_at=? WHERE user_id=? AND id=?",
			).run(now(), row.user_id, row.id);
			db.prepare(
				"UPDATE recording_queue SET stage='done',percent=NULL,error='Processing was repeatedly interrupted. Import the recording again.' WHERE token=?",
			).run(token);
			return;
		}
		db.prepare(
			"UPDATE recording_queue SET started=NULL,percent=NULL,stage='queued',retries=retries+1 WHERE token=?",
		).run(token);
	}
	function recover() {
		transaction(() => {
			for (const row of db
				.prepare(
					`SELECT q.token,t.worker_pid,t.worker_started ${live} AND started IS NOT NULL`,
				)
				.all()) {
				if (isDeadWorker(Number(row.worker_pid), String(row.worker_started)))
					restart(String(row.token));
			}
		});
	}
	function active(token: string) {
		return !!db.prepare(`SELECT 1 ${live} AND token=?`).get(token);
	}
	function cancel(owner: string, id: string) {
		return transaction(() => {
			const row = db
				.prepare(`SELECT token ${live} AND q.user_id=? AND q.id=?`)
				.get(owner, id);
			if (!row) return;
			db.prepare(
				"UPDATE transcription_jobs SET status='canceled',updated_at=? WHERE user_id=? AND id=?",
			).run(now(), owner, id);
			db.prepare(
				"UPDATE recording_queue SET stage='done',percent=NULL WHERE token=?",
			).run(row.token);
			return String(row.token);
		});
	}
	function list(owner: string) {
		const workers = running.all() as Job[];
		const pending = db.prepare(`SELECT q.* ${waiting}`).all() as Job[];
		const speed = queueMetrics(db, now()).msPerSecond;
		const lanes = workers.map((job) => {
			const elapsed = now() - Number(job.started);
			if (job.percent && job.percent < 100)
				return (elapsed * (100 - job.percent)) / job.percent;
			return speed ? Math.max(1000, job.duration * speed - elapsed) : Infinity;
		});
		while (lanes.length < Number(occupied.get()?.n)) lanes.push(Infinity);
		while (lanes.length < workerCount) lanes.push(0);
		const waits = new Map<
			string,
			{ position: number; waitSeconds: number | null }
		>();
		for (const [i, job] of pending.entries()) {
			const delay = Math.min(...lanes);
			waits.set(job.token, {
				position: i + 1,
				waitSeconds: Number.isFinite(delay) ? Math.ceil(delay / 1000) : null,
			});
			lanes[lanes.indexOf(delay)] += speed ? job.duration * speed : Infinity;
		}
		return db
			.prepare(`SELECT q.id,q.title AS name, q.stage,q.percent,q.submitted AS created,t.updated_at AS updated,
			q.error, q.token, CASE WHEN t.status='running' AND q.started IS NULL THEN 'queued' ELSE t.status END AS state
			FROM recording_queue q JOIN transcription_jobs t USING(user_id,id) WHERE q.user_id=?
			AND (t.status='running' OR t.updated_at>?) ORDER BY (t.status='running') DESC,t.updated_at DESC,q.rowid DESC LIMIT 24`)
			.all(owner, now() - 30 * 86400000)
			.map(({ token, id, ...row }) => ({
				...row,
				id: String(id),
				...(waits.get(String(token)) ?? { position: null, waitSeconds: null }),
			}));
	}
	function progress(token: string, stage: string, percent: number | null) {
		db.prepare(
			"UPDATE recording_queue SET stage=?, percent=? WHERE token=? AND stage!='done'",
		).run(stage, percent, token);
	}
	return {
		full,
		claim,
		recover,
		active,
		cleanup: (token: string, discard: (token: string) => void) =>
			transaction(() => {
				if (!active(token)) discard(token);
			}),
		progress,
		cancel,
		list,
		requeue: (token: string) => transaction(() => restart(token)),
	};
}
