import {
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

export function buildProject(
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
