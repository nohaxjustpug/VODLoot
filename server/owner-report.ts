import {
	accessSync,
	constants,
	existsSync,
	lstatSync,
	realpathSync,
	statfsSync,
} from "node:fs";
import { join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { studyCounts } from "../scripts/cohort-report.mjs";
import { backupEvidence } from "./backup-evidence.ts";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
import { queueMetrics, workerCount } from "./queue-store.ts";

type Row = { label: string; value: string };
type Section = { title: string; rows: Row[] };
function row(label: string, value: string | number): Row {
	return { label, value: String(value) };
}
function stamp(ms: number | null) {
	return ms ? new Date(ms).toISOString() : "No verified run recorded";
}
function minutes(seconds: unknown) {
	return `${(Number(seconds) / 60).toFixed(1)} min`;
}
function studyRows(): Row[] {
	const file = process.env.FIRSTCUT_STUDY_CSV;
	if (!file) return [row("Consented study", "No private ledger connected")];
	try {
		const st = lstatSync(file),
			actual = realpathSync(file);
		if (
			!st.isFile() ||
			st.nlink !== 1 ||
			st.uid !== process.getuid?.() ||
			(st.mode & 0o077) !== 0 ||
			st.size > 2 * 1024 * 1024 ||
			actual.startsWith(realpathSync(process.cwd()) + sep)
		)
			throw Error();
		assertEncryptedVolume(actual);
		const s = studyCounts(actual, new Date().toISOString().slice(0, 10));
		return [
			row("Consenting participants", s.enrolled),
			row("First reviewable analysis", s.analysis),
			row("Exported from an activated project", s.exports),
			row("Returned on day seven", s.d7),
			row("Day-seven window still open", s.awaiting),
		];
	} catch {
		return [
			row(
				"Consented study",
				"Unavailable. Check the private ledger, file permissions and reporting date.",
			),
		];
	}
}

export function buildOwnerReport(
	directory: string,
	securityEvents: { at: number; event: string }[],
	accountOnly = false,
) {
	const generatedAt = Date.now(),
		month = new Date(generatedAt).toISOString().slice(0, 7);
	const db = new DatabaseSync(join(directory, "accounts.sqlite"), {
		readOnly: true,
	});
	const sections: Section[] = [];
	try {
		db.exec("PRAGMA query_only=ON; BEGIN");
		const count = (sql: string, ...params: string[]) =>
			Number(db.prepare(sql).get(...params)?.n ?? 0);
		const free = statfsSync(directory);
		const gb = (free.bavail * free.bsize) / 1024 ** 3;
		let ready = true;
		try {
			for (const file of [
				...(process.platform === "linux"
					? []
					: ["/usr/bin/afinfo", "/usr/bin/afconvert"]),
				join(process.cwd(), ".tools/speech/whisper-cli"),
			])
				accessSync(file, constants.X_OK);
			accessSync(
				join(process.cwd(), ".tools/speech/model.bin"),
				constants.R_OK,
			);
		} catch {
			ready = false;
		}
		const history = backupEvidence(directory);
		const capacity = queueMetrics(db);
		const job = (state: string) =>
			Number(
				db
					.prepare(
						"SELECT count(*) AS n FROM transcription_jobs WHERE status=? AND (status='running' OR updated_at>=?)",
					)
					.get(state, generatedAt - 30 * 86400000)?.n ?? 0,
			);
		sections.push({
			title: "Service health",
			rows: [
				...(accountOnly
					? [
							row("Processing", "Recordings stay on the desktop"),
							row("Device licenses", "Enabled · refresh every 15 minutes"),
						]
					: [
							row(
								"Speech tools",
								ready ? "Installed on this host" : "Setup incomplete",
							),
							row(
								"Background workers",
								`${capacity.processing} of ${workerCount} active`,
							),
							row("Waiting", capacity.waiting),
							row(
								"Oldest pending upload",
								capacity.oldest
									? `${Math.max(0, Math.round((generatedAt - capacity.oldest) / 1000))} s`
									: "Queue empty",
							),
							row(
								"Average wait and processing time · 30 days",
								capacity.samples
									? `${(capacity.waitMs / 1000).toFixed(1)} s waiting · ${(capacity.timeMs / 1000).toFixed(1)} s processing · ${capacity.samples} completed without restart`
									: "No completed background imports yet",
							),
							row(
								"Processing speed",
								capacity.msPerSecond
									? `${(1000 / capacity.msPerSecond).toFixed(1)}× playback speed`
									: "Awaiting measurements",
							),
							row(
								"Recording outcomes in the past 30 days (latest per job)",
								`${job("succeeded")} completed · ${job("failed")} failed · ${job("interrupted")} interrupted · ${job("canceled")} canceled`,
							),
						]),
				row(
					"Free space on data volume",
					gb.toFixed(1) +
						" GiB" +
						(!accountOnly && gb < 33
							? " · below room for a maximum-size upload"
							: ""),
				),
				row("Last encrypted backup (UTC)", stamp(history.lastBackupAt)),
				row("Last verified restore (UTC)", stamp(history.lastRestoreAt)),
			],
		});
		const usage = [
			row("UTC month", month),
			row(
				"Committed transcription",
				minutes(
					count("SELECT SUM(seconds) AS n FROM usage WHERE month=?", month),
				),
			),
			row(
				"Reserved transcription",
				minutes(
					count(
						"SELECT SUM(seconds) AS n FROM transcription_jobs WHERE month=? AND status='running'",
						month,
					),
				),
			),
		];
		const beta = [
			row("Current accounts", count("SELECT COUNT(*) AS n FROM users")),
			row("Current projects", count("SELECT COUNT(*) AS n FROM projects")),
			row(
				"Pending invitations",
				Number(
					db
						.prepare(
							"SELECT COUNT(*) AS n FROM access_codes WHERE kind='invite' AND expires>?",
						)
						.get(generatedAt)?.n,
				),
			),
		];
		const opsPath = join(directory, "ops.sqlite");
		if (existsSync(opsPath)) {
			const ops = new DatabaseSync(opsPath, { readOnly: true });
			try {
				ops.exec("PRAGMA query_only=ON; BEGIN");
				const total = (event: string, period: string) =>
					Number(
						ops
							.prepare("SELECT n FROM counts WHERE month=? AND event=?")
							.get(period, event)?.n ?? 0,
					);
				const since = Number(
					ops.prepare("SELECT since FROM measurement").get()?.since,
				);
				usage.push(
					row("Counters started (UTC)", stamp(since)),
					row(
						"Completed import requests this month",
						total("import.completed", month),
					),
					row(
						"Size, duration or quota refusals this month",
						total("import.limited", month),
					),
					row("Busy import requests this month", total("import.busy", month)),
					row(
						"Server errors on imports this month",
						total("import.server-error", month),
					),
				);
				beta.push(
					row(
						"Invitations redeemed this month since counters started",
						total("invite.redeemed", month),
					),
				);
				const bill = ops
					.prepare("SELECT month,cents FROM bills ORDER BY month DESC LIMIT 1")
					.get();
				if (bill) {
					const period = String(bill.month),
						dollars = Number(bill.cents) / 100,
						completed = total("import.completed", period);
					usage.push(
						row(
							"Latest operator-entered bill",
							`${period} · $${dollars.toFixed(2)} USD`,
						),
						row(
							"Operating cost per completed import",
							since <= Date.parse(`${period}-01T00:00:00Z`) && completed > 0
								? `$${(dollars / completed).toFixed(2)} USD (${completed} imports)`
								: "Unavailable for this billing period",
						),
					);
				} else
					usage.push(
						row(
							"Operating cost per completed import",
							"No actual bill recorded",
						),
					);
			} finally {
				ops.close();
			}
		} else usage.push(row("Operations counters", "Collection has not started"));
		sections.push(
			{
				title: accountOnly ? "Web usage and cost" : "Usage and cost",
				rows: usage,
			},
			{ title: "Beta progress", rows: [...beta, ...studyRows()] },
			{
				title: "Security activity",
				rows: securityEvents.length
					? securityEvents.map((e) =>
							row(new Date(e.at).toISOString(), e.event),
						)
					: [row("Recent access events", "No recorded events")],
			},
		);
		return { generatedAt, sections };
	} finally {
		db.close();
	}
}
