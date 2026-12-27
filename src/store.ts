import {
	privateAccounts,
	privateIds,
	readPrivate,
	writePrivate,
	removePrivate,
} from "./account-client.ts";
import type { CutDraft } from "./cut-draft.ts";
import {
	analyze,
	parseTranscript,
	PROVIDER_VERSION,
	SAMPLE,
	type Moment,
	type Segment,
} from "./engine.ts";

type TranscriptOrigin = "supplied" | "whisper-local";

export interface Project {
	transcriptOrigin: TranscriptOrigin;
	id: string;
	name: string;
	text: string;
	segments: Segment[];
	moments: Moment[];
	status: "queued" | "running" | "succeeded" | "failed" | "canceled";
	error: string;
	created: string;
	processed: string | null;
	authorized: boolean;
	sample: boolean;
	provider: string;
	duration?: { minMs: number; maxMs: number };
}

interface Annotation {
	tags: string[];
	notes: string;
	status: "planned" | "used" | "skipped";
}

export interface Saved extends Annotation {
	projectId: string;
	momentId: string;
	moment: Moment;
}

interface Rating {
	useful: boolean;
	reason: string;
	minutes: number;
}

export interface RecordV1 {
	cutDraft?: CutDraft;
	version: 1;
	project: Project;
	annotations: Record<string, Annotation>;
	ratings: Record<string, Rating>;
}

const prefix = "firstcut:v1:project:";
const active = new Map<string, Promise<Project>>();

function read(id: string): RecordV1 {
	if (privateAccounts) return readPrivate(id);
	const data = localStorage.getItem(prefix + id);
	if (!data) throw new Error("This project has been removed.");
	const record: RecordV1 = JSON.parse(data);
	if (record.version !== 1 || record.project.id !== id)
		throw new Error("Unrecognized project format.");
	record.project.transcriptOrigin ??= "supplied";
	return record;
}

function write(record: RecordV1) {
	if (privateAccounts) return writePrivate(record);
	writeLocal(record);
}

function writeLocal(record: RecordV1) {
	try {
		localStorage.setItem(prefix + record.project.id, JSON.stringify(record));
	} catch {
		throw new Error(
			"Browser storage is unavailable or full. Export saved moments and remove unused projects, or import a shorter transcript.",
		);
	}
}

export function listProjects(): Project[] {
	if (privateAccounts)
		return privateIds()
			.map((id) => readPrivate(id).project)
			.sort((a, b) => b.created.localeCompare(a.created));
	const result: Project[] = [];
	for (let i = 0; i < localStorage.length; i++) {
		const key = localStorage.key(i);
		if (key?.startsWith(prefix))
			result.push(read(key.slice(prefix.length)).project);
	}
	return result.sort((a, b) => b.created.localeCompare(a.created));
}

function buildProject(
	name: string,
	text: string,
	authorized: boolean,
	sample = false,
	duration = { minMs: 15000, maxMs: 90000 },
	transcriptOrigin: TranscriptOrigin = "supplied",
): Project {
	if (!authorized)
		throw new Error("Confirm you have permission to analyze this transcript.");
	if (sample && text !== SAMPLE)
		throw new Error("Sample mode requires the original sample transcript.");
	const title = name.trim();
	if (!title || title.length > 120)
		throw new Error("Use a project name between 1 and 120 characters.");
	if (
		!Number.isSafeInteger(duration.minMs) ||
		!Number.isSafeInteger(duration.maxMs) ||
		duration.minMs < 1000 ||
		duration.maxMs < duration.minMs ||
		duration.maxMs > 14400000
	)
		throw new Error("Choose a positive duration range within four hours.");
	const segments = parseTranscript(text);
	const project: Project = {
		id: crypto.randomUUID(),
		name: title,
		text,
		segments,
		moments: [],
		status: "queued",
		error: "",
		authorized: true,
		sample,
		created: new Date().toISOString(),
		processed: null,
		provider: PROVIDER_VERSION,
		transcriptOrigin,
		duration,
	};
	return project;
}

export function importProject(
	...args: Parameters<typeof buildProject>
): Project {
	if (privateAccounts) throw new Error("Use the signed-in project importer.");
	const project = buildProject(...args);
	writeLocal({ version: 1, project, annotations: {}, ratings: {} });
	return project;
}

export async function createProject(
	...args: Parameters<typeof buildProject>
): Promise<Project> {
	const project = buildProject(...args);
	await write({ version: 1, project, annotations: {}, ratings: {} });
	return project;
}

async function processProject(id: string): Promise<Project> {
	let record = read(id);
	if (record.project.status === "succeeded") return record.project;
	record.project.status = "running";
	record.project.error = "";
	await write(record);
	// Yield one paint so keyboard and screen-reader users can observe job status.
	await new Promise((resolve) => setTimeout(resolve, 40));
	record = read(id);
	try {
		record.project.moments = analyze(
			record.project.segments,
			id,
			record.project.duration,
		);
		record.project.status = "succeeded";
		record.project.processed = new Date().toISOString();
		await write(record);
	} catch (error) {
		if (privateAccounts) throw error;
		record.project.status = "failed";
		record.project.moments = [];
		record.project.error =
			error instanceof Error
				? error.message
				: "Analysis failed. Retry the project.";
		await write(record);
		throw new Error(record.project.error);
	}
	return record.project;
}

export function isAnalysisActive(id: string) {
	return active.has(id);
}

export function runAnalysis(id: string): Promise<Project> {
	let job = active.get(id);
	if (!job) {
		job = processProject(id).finally(() => active.delete(id));
		active.set(id, job);
	}
	return job;
}

export function removeProject(id: string) {
	if (privateAccounts) return removePrivate(id);
	localStorage.removeItem(prefix + id);
}

function findMoment(record: RecordV1, id: string) {
	const moment = record.project.moments.find((m) => m.id === id);
	if (!moment) throw new Error("This moment does not belong to this project.");
	return moment;
}

export function saveMoment(
	projectId: string,
	momentId: string,
	patch: Partial<Annotation> = {},
) {
	const record = read(projectId);
	const moment = findMoment(record, momentId);
	const current = record.annotations[momentId] ?? {
		tags: moment.tags,
		status: "planned",
		notes: "",
	};
	const next = { ...current, ...patch };
	if (!["planned", "used", "skipped"].includes(next.status))
		throw new Error("Choose a valid status.");
	if (
		next.notes.length > 4000 ||
		next.tags.length > 20 ||
		next.tags.some((t) => t.length > 80)
	) {
		throw new Error(
			"Use up to 4,000 characters of notes and 20 tags of up to 80 characters each.",
		);
	}
	next.tags = [...new Set(next.tags.map((t) => t.trim()).filter(Boolean))];
	record.annotations[momentId] = next;
	return write(record);
}

export function unsaveMoment(projectId: string, momentId: string) {
	const record = read(projectId);
	delete record.annotations[momentId];
	return write(record);
}

export function listSaved(projectId?: string): Saved[] {
	const ids = projectId ? [projectId] : listProjects().map((p) => p.id);
	return ids.flatMap((id) => {
		const record = read(id);
		return Object.entries(record.annotations).map(([momentId, annotation]) => ({
			...annotation,
			projectId: id,
			momentId,
			moment: findMoment(record, momentId),
		}));
	});
}

export function feedback(
	projectId: string,
	momentId: string,
	useful: boolean,
	reason: string,
	minutes: number,
) {
	const record = read(projectId);
	findMoment(record, momentId);
	if (
		!Number.isFinite(minutes) ||
		minutes < 0 ||
		minutes > 1440 ||
		reason.length > 2000
	) {
		throw new Error("Use 0–1,440 minutes and a reason under 2,001 characters.");
	}
	record.ratings[momentId] = { useful, reason, minutes };
	return write(record);
}

function csvCell(value: string | number) {
	const raw = String(value);
	const safe = /^\s*[=+@-]|^[\t\r\n]/u.test(raw) ? `'${raw}` : raw;
	return `"${safe.replaceAll('"', '""')}"`;
}

export function exportSaved(
	projectId: string | undefined,
	format: "csv" | "json",
): string {
	const records = new Map<string, RecordV1>();
	const rows = listSaved(projectId).map(
		({ moment, projectId: id, tags, status, notes }) => {
			const record = records.get(id) ?? read(id);
			records.set(id, record);
			const project = record.project;
			return {
				...moment,
				project: project.name,
				sample: project.sample,
				provider: project.provider,
				transcript_origin: project.transcriptOrigin,
				tags,
				status,
				notes,
				feedback: record.ratings[moment.id] ?? null,
			};
		},
	);
	if (format === "json") return JSON.stringify(rows, null, 2);
	const columns = [
		"project",
		"source_id",
		"id",
		"start_ms",
		"end_ms",
		"title",
		"excerpt",
		"context",
		"reason",
		"angle",
		"evidence",
		"limitations",
		"rubric",
		"score",
		"tags",
		"status",
		"notes",
		"feedback",
		"sample",
		"provider",
		"transcript_origin",
	] as const;
	const lines = rows.map((row) =>
		columns
			.map((col) => {
				const v = row[col];
				return csvCell(
					typeof v === "string" || typeof v === "number"
						? v
						: JSON.stringify(v),
				);
			})
			.join(","),
	);
	return [columns.join(","), ...lines].join("\r\n");
}

export function getCutDraft(projectId: string): CutDraft | null {
	return read(projectId).cutDraft ?? null;
}

export async function saveCutDraft(
	projectId: string,
	draft: CutDraft,
): Promise<void> {
	const record = read(projectId);
	record.cutDraft = draft;
	await write(record);
}
