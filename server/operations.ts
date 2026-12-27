import type { ServerResponse } from "node:http";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { accountDirectory } from "./accounts.ts";

const operations = new Map([
	["POST /api/account/register", "account.register"],
	["POST /api/account/login", "account.login"],
	["POST /api/account/recover", "account.recover"],
	["POST /api/account/logout", "account.logout"],
	["GET /api/account/export", "account.export"],
	["POST /api/account/delete", "account.delete"],
	["POST /api/transcribe", "recording.import"],
]);

// Use fixed event labels. Never include a request URL, body, username, job ID or headers.
export function auditOperation(
	method: string | undefined,
	path: string | undefined,
	res: ServerResponse,
) {
	let event = operations.get(`${method} ${path}`);
	if (path?.startsWith("/api/account/projects/")) {
		if (method === "PUT") event = "project.save";
		if (method === "DELETE") event = "project.delete";
	}
	if (!event) return;
	res.once("close", () =>
		console.info(
			JSON.stringify({
				time: new Date().toISOString(),
				event,
				status: res.writableFinished ? res.statusCode : "disconnected",
			}),
		),
	);
}

export function workspaceStatus(root: string, directory: string) {
	const path = join(
		accountDirectory(root, realpathSync(directory)),
		"accounts.sqlite",
	);
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		db.exec("PRAGMA query_only=ON; BEGIN");
		const version = db.prepare("PRAGMA user_version").get()?.user_version;
		if (version !== 3)
			throw new Error(
				"Start the current private workspace to apply its database migrations.",
			);
		const month = new Date().toISOString().slice(0, 7);
		const totals = db
			.prepare(`SELECT
			(SELECT COUNT(*) FROM users) AS accounts,
			(SELECT COUNT(*) FROM projects) AS projects,
			(SELECT COALESCE(SUM(seconds),0) FROM usage WHERE month=?) AS committedSeconds,
			(SELECT COALESCE(SUM(seconds),0) FROM transcription_jobs WHERE status='running' AND month=?) AS reservedSeconds`)
			.get(month, month);
		const jobs = db
			.prepare(
				"SELECT status,COUNT(*) AS count FROM transcription_jobs GROUP BY status ORDER BY status",
			)
			.all();
		return { schemaVersion: version, monthUTC: month, ...totals, jobs };
	} finally {
		db.close();
	}
}
