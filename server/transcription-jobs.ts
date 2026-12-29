import { execFileSync } from "node:child_process";
import type { DatabaseSync } from "node:sqlite";
import { windowsProcessStart } from "./windows-storage.ts";

export const transcriptionJobsSchema = `
	CREATE TABLE transcription_jobs (
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		id TEXT NOT NULL,
		status TEXT NOT NULL CHECK(status IN ('running','succeeded','failed','canceled','interrupted')),
		worker_pid INTEGER NOT NULL CHECK(worker_pid>0),
		worker_started TEXT NOT NULL,
		attempt TEXT NOT NULL,
		month TEXT,
		seconds INTEGER NOT NULL DEFAULT 0 CHECK(seconds>=0),
		updated_at INTEGER NOT NULL,
		PRIMARY KEY(user_id,id),
		CHECK((seconds=0 AND month IS NULL) OR (seconds>0 AND month IS NOT NULL))
	);
	CREATE INDEX transcription_running ON transcription_jobs(user_id,month) WHERE status='running';
	CREATE INDEX transcription_recent ON transcription_jobs(user_id,updated_at DESC);
`;

function processStart(pid: number) {
	try {
		if (process.platform === "win32") return windowsProcessStart(pid);
		return execFileSync("/bin/ps", ["-p", String(pid), "-o", "lstart="], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 1000,
			env: { LC_ALL: "C", TZ: "UTC" },
		}).trim();
	} catch {
		return "";
	}
}

let currentStart: string | undefined;
export function workerStarted() {
	currentStart ??= processStart(process.pid);
	return currentStart;
}

export function isDeadWorker(pid: number, started?: string): boolean {
	if (!Number.isSafeInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
	} catch (error) {
		// Permission or observation errors cannot establish that the worker has stopped.
		return error instanceof Error && "code" in error && error.code === "ESRCH";
	}
	if (!started) return false;
	const observed = pid === process.pid ? workerStarted() : processStart(pid);
	return Boolean(observed && observed !== started);
}

// The copy is offline. Its outstanding reservations never became committed usage.
export function interruptRestoredTranscriptions(db: DatabaseSync) {
	db.prepare(
		"UPDATE transcription_jobs SET status='interrupted', updated_at=? WHERE status='running'",
	).run(Date.now());
}
