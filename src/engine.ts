import { maxWindow, radar } from "./radar.ts";
/** Offline transcript analysis. All source text, including instructions, is inert data. */
export interface Segment {
	id: string;
	start_ms: number;
	end_ms: number;
	text: string;
}

export type Grade = "low" | "medium" | "high";
export interface Moment {
	id: string;
	source_id: string;
	start_ms: number;
	end_ms: number;
	title: string;
	excerpt: string;
	context: string;
	reason: string;
	angle: string;
	tags: string[];
	evidence: string[];
	limitations: string[];
	rubric: Record<
		"standalone" | "opening" | "payoff" | "novelty" | "clarity",
		Grade
	>;
	score: number;
}

export const LEGACY_PROVIDER_VERSION = "firstcut-local-rules/1";
export const PROVIDER_VERSION = "firstcut-radar-linear/1";
export const MAX_BYTES = 1024 * 1024;
const MAX_TIME = 4 * 60 * 60 * 1000;
const MAX_SEGMENTS = 5000;

export const SAMPLE = `WEBVTT

00:00.000 --> 00:11.000
Why did the repair club keep a toaster in a biscuit tin? It started with a bet that we could fix breakfast before the kettle boiled.

00:11.000 --> 00:23.000
I lifted the lid expecting a broken spring. Instead, a perfectly toasted receipt popped out. Someone had tested the slot with the warranty.

00:23.000 --> 00:34.000
We kept the receipt on the wall. The toaster went back to its owner in the tin, with a note to try bread next time.

00:42.000 --> 00:54.000
The quietest person at our table designed the best tool we own. June cut a shallow groove across an old wooden ruler.

00:54.000 --> 01:07.000
Every screw sat in that groove in the order it came out. Suddenly six beginners could put a radio back together without guessing.

01:07.000 --> 01:19.000
We give every newcomer a ruler now. It costs less than a screwdriver and teaches the first lesson before we say a word.

01:28.000 --> 01:39.000
How do you know when to stop fixing something? Our midnight rule came from a clock that kept losing exactly seven minutes.

01:39.000 --> 01:53.000
We changed the gears twice before the owner admitted he set it slow. Those seven minutes were his excuse to stay for another cup of tea.

01:53.000 --> 02:05.000
Now we ask what the owner wants to keep before we ask what they want to change. The clock is still slow.`;

const timePattern = String.raw`(?:\d{1,2}:)?\d{1,3}:\d{2}(?:[.,]\d{1,3})?`;
const arrowLine = new RegExp(
	`^(${timePattern})\\s+-->\\s+(${timePattern})(?:\\s+[a-zA-Z]+:[^\\s]+)*$`,
);
const pastedRange = new RegExp(
	`^(${timePattern})(?:\\s*(?:-->|[-–—])\\s*(${timePattern}))?$`,
);
const unbracketed = new RegExp(
	`^(${timePattern}(?:\\s*(?:-->|[-–—])\\s*${timePattern})?)(?:\\s+(.+))?$`,
);

function milliseconds(value: string): number {
	const fields = value.replace(",", ".").split(":").map(Number);
	const seconds = fields.pop() ?? NaN;
	const minutes = fields.pop() ?? NaN;
	if (seconds >= 60 || (fields.length && minutes >= 60))
		throw Error("A timestamp has invalid minutes or seconds.");
	return Math.round(((fields[0] ?? 0) * 3600 + minutes * 60 + seconds) * 1000);
}

interface Cue {
	start: number;
	end?: number;
	text: string;
}
function captions(text: string): Cue[] {
	const blocks = text.split(/\n[ \t]*\n+/);
	const vtt = /^WEBVTT(?:[ \t]|$)/.test(blocks[0].split("\n")[0]);
	if (vtt) {
		const header = blocks.shift() ?? "";
		if (header.includes("-->"))
			throw Error("Add a blank line after the WEBVTT header.");
	}
	return blocks.flatMap((block, i) => {
		const lines = block.trim().split("\n");
		if (vtt && /^(?:NOTE(?:\s|$)|STYLE$|REGION$)/.test(lines[0])) return [];
		if (!lines[0].includes("-->")) lines.shift();
		const match = arrowLine.exec(lines.shift()?.trim() ?? "");
		const body = lines.join(" ").trim();
		if (!match || !body || body.includes("-->"))
			throw Error(
				`Invalid subtitle cue ${i + 1}. Check the time range, text and blank line between cues.`,
			);
		return [
			{
				start: milliseconds(match[1]),
				end: milliseconds(match[2]),
				text: body,
			},
		];
	});
}

function pasted(text: string): Cue[] {
	return text
		.split("\n")
		.filter((line) => line.trim())
		.map((line, i) => {
			const trimmed = line.trim();
			const parts = trimmed.startsWith("[")
				? /^\[([^\]]+)\]\s*(.*)$/.exec(trimmed)
				: unbracketed.exec(trimmed);
			const range = parts && pastedRange.exec(parts[1]);
			if (!range || !parts)
				throw Error(
					`Line ${i + 1} needs a timestamp, for example [00:00–00:25] followed by text.`,
				);
			const body = (parts[2] ?? "").trim();
			if (/^(?:-->|[-–—])(?:\s|\d|$)/.test(body))
				throw Error(`Invalid end time on line ${i + 1}.`);
			return {
				start: milliseconds(range[1]),
				end: range[2] ? milliseconds(range[2]) : undefined,
				text: body,
			};
		});
}

export function parseTranscript(input: string): Segment[] {
	if (
		typeof input !== "string" ||
		input.length > MAX_BYTES ||
		new TextEncoder().encode(input).length > MAX_BYTES
	)
		throw Error("Use a transcript of 1 MiB or less.");
	const text = input
		.replace(/^\uFEFF/, "")
		.replace(/\r\n?/g, "\n")
		.trim();
	if (
		!text ||
		Array.from(text).some(
			(char) => char < " " && char !== "\n" && char !== "\t",
		)
	)
		throw Error("Provide a readable timestamped text transcript.");
	const isSubtitle =
		/^WEBVTT\b/.test(text) ||
		text.split("\n").some((line) => arrowLine.test(line.trim()));
	const cues = isSubtitle ? captions(text) : pasted(text);
	if (!cues.length || cues.length > MAX_SEGMENTS + 1)
		throw Error("Use between 1 and 5,000 timed cues.");
	const segments: Segment[] = [];
	const known = new Set<string>();
	let previousStart = -1;
	for (const [i, cue] of cues.entries()) {
		if (cue.start < previousStart || cue.start > MAX_TIME)
			throw Error(`Cue ${i + 1} is out of order or past the four-hour limit.`);
		previousStart = cue.start;
		if (
			!cue.text &&
			!isSubtitle &&
			i === cues.length - 1 &&
			cue.end === undefined
		)
			continue;
		const end = cue.end ?? cues[i + 1]?.start;
		if (end === undefined)
			throw Error(
				"Supply an end time for the last line or add a final timestamp on its own.",
			);
		if (end <= cue.start || end > MAX_TIME || !cue.text)
			throw Error(
				`Cue ${i + 1} needs text and a positive time range within four hours.`,
			);
		if (cue.text.length > 8000)
			throw Error(
				`Cue ${i + 1} is too long. Split it into shorter timed passages.`,
			);
		const key = JSON.stringify([cue.start, end, cue.text]);
		if (known.has(key)) continue;
		known.add(key);
		segments.push({
			id: `s${segments.length + 1}`,
			start_ms: cue.start,
			end_ms: end,
			text: cue.text,
		});
	}
	if (!segments.length || segments.length > MAX_SEGMENTS)
		throw Error("Use between 1 and 5,000 timed cues.");
	return segments;
}

/** Providers may propose evidence, never set source times or write source quotations. */
export interface Provider {
	propose(
		chunk: readonly Readonly<Segment>[],
		minMs: number,
		maxMs: number,
	): unknown;
}

const speech = (text: string) =>
	text.replace(/\[[^[\]]*\]|\([^()]*\)/g, " ").match(/[\p{L}\p{N}]+/gu) ?? [];
const chunkSize = 64;
const overlap = 16;

export const mockProvider: Provider = {
	propose(chunk, minMs, maxMs) {
		const picks: string[][] = [];
		for (let i = 0; i < chunk.length; i++) {
			const ids: string[] = [];
			let end = chunk[i].start_ms;
			let eligible = false;
			for (const cue of chunk.slice(i, i + overlap + 1)) {
				if (cue.start_ms - end > 5000 || cue.start_ms < end) break;
				end = cue.end_ms;
				const duration = end - chunk[i].start_ms;
				if (duration > maxMs) break;
				ids.push(cue.id);
				eligible = duration >= minMs;
				if (eligible && duration >= 30_000) break;
			}
			if (eligible) picks.push(ids);
		}
		return picks;
	},
};

function outline(
	group: Segment[],
	noveltyByCue: Map<string, number>,
): Pick<
	Moment,
	"score" | "rubric" | "angle" | "reason" | "tags" | "limitations"
> {
	const first = group[0].text;
	const excerpt = group.map((c) => c.text).join(" ");
	const words = speech(excerpt);
	const isQuestion = first.includes("?");
	const turnaround =
		/\b(instead|until|suddenly|finally|because|turned out|before|now|but)\b/i.test(
			excerpt,
		);
	const dependent = /^(?:he|she|it|that|those|they|this|then|and|so)\b/i.test(
		first,
	);
	const novelty =
		group.reduce((sum, cue) => sum + (noveltyByCue.get(cue.id) ?? 0), 0) /
		group.length;
	const rubric: Moment["rubric"] = {
		standalone: dependent ? "low" : "medium",
		opening: isQuestion ? "high" : "medium",
		payoff: turnaround ? "high" : "low",
		clarity:
			words.length >= 12 && /[.!?]["”']?$/.test(excerpt) ? "high" : "medium",
		novelty: novelty >= 0.75 ? "high" : novelty >= 0.35 ? "medium" : "low",
	};
	const grades = { low: 0, medium: 1, high: 2 };
	return {
		rubric,
		score: Object.values(rubric).reduce(
			(sum, grade) => sum + grades[grade] * 10,
			0,
		),
		tags: [
			isQuestion ? "Question" : "Story",
			turnaround ? "Turnaround" : "Observation",
		],
		reason:
			(isQuestion
				? "A question gives the opening a clear entry point."
				: "The passage offers a continuous excerpt for review.") +
			(turnaround
				? " A change in the wording suggests a possible turn in the story."
				: " Check whether the ending delivers a complete thought."),
		angle: isQuestion
			? "Open with the question, then hold the answer until the final beat."
			: turnaround
				? "Lead with the setup and let the change of direction land in the speaker’s own words."
				: "Frame the observation as one takeaway and keep its explanation beside it.",
		limitations: [
			dependent
				? "The opening may refer to earlier material. Review the preceding cue."
				: "Review the adjacent cues before cutting.",
			"Text-only heuristic. Delivery and visual context require human review.",
		],
	};
}

function shingles(words: string[]): Set<string> {
	return new Set(
		words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`),
	);
}

function nearDuplicate(
	a: Set<string>,
	b: Set<string>,
	detectRecap: boolean,
): boolean {
	// A longer recap often adds an introduction around the same quote.
	if (detectRecap && Math.min(a.size, b.size) >= 10) {
		const [shorter, longer] = a.size < b.size ? [a, b] : [b, a];
		let matches = 0;
		for (const phrase of shorter) if (longer.has(phrase)) matches++;
		return matches / shorter.size >= 0.8;
	}
	if (Math.min(a.size, b.size) < Math.max(a.size, b.size) * 0.8) return false;
	let common = 0;
	for (const phrase of a) if (b.has(phrase)) common++;
	return common / (a.size + b.size - common) >= 0.8;
}

type Options = { minMs?: number; maxMs?: number; provider?: Provider };
export function legacyAnalyze(
	segments: Segment[],
	sourceId: string,
	options: Options = {},
): Moment[] {
	return select(segments, sourceId, options, true);
}
export function analyze(
	segments: Segment[],
	sourceId: string,
	options: Options = {},
): Moment[] {
	return select(segments, sourceId, options, false);
}
function select(
	segments: Segment[],
	sourceId: string,
	options: Options,
	legacy: boolean,
) {
	const { minMs = 15000, maxMs = 90000, provider = mockProvider } = options;
	if (
		!sourceId.trim() ||
		!Number.isSafeInteger(minMs) ||
		!Number.isSafeInteger(maxMs) ||
		minMs <= 0 ||
		minMs > maxMs ||
		maxMs > MAX_TIME
	)
		throw Error("Check the source ID and candidate duration settings.");
	const index = new Map(segments.map((s, i) => [s.id, i]));
	// Repeated three-word phrases across different cues reduce the novelty grade.
	const phrasesByCue = segments.map((cue) =>
		shingles(speech(cue.text.toLowerCase())),
	);
	const frequencies = new Map<string, number>();
	for (const phrases of phrasesByCue) {
		for (const phrase of phrases)
			frequencies.set(phrase, (frequencies.get(phrase) ?? 0) + 1);
	}
	const noveltyByCue = new Map(
		segments.map((cue, i) => {
			const phrases = phrasesByCue[i];
			const unique = [...phrases].filter(
				(phrase) => frequencies.get(phrase) === 1,
			).length;
			return [cue.id, phrases.size ? unique / phrases.size : 0];
		}),
	);
	// The built-in ranker scans forward independently from each start, up to
	// maxWindow cues past the batch boundary. External providers only receive
	// their frozen chunk. Both paths pass through the same validation below.
	const model = legacy ? undefined : radar(segments, noveltyByCue);
	const adaptive = model && !options.provider;
	const extra = adaptive ? maxWindow - 1 : overlap;
	const ranked: Moment[] = [];
	const seen = new Set<string>();
	for (
		let offset = 0;
		offset < segments.length;
		offset += chunkSize - overlap
	) {
		const chunk = segments.slice(offset, offset + chunkSize - overlap + extra);
		const proposed = adaptive
			? chunk.slice(0, chunkSize - overlap).flatMap((_, i) => {
					const start = offset + i;
					const end = model.window(start, minMs, maxMs);
					return end < 0
						? []
						: [segments.slice(start, end + 1).map((c) => c.id)];
				})
			: provider.propose(
					chunk.map((cue) => Object.freeze({ ...cue })),
					minMs,
					maxMs,
				);
		if (!Array.isArray(proposed) || proposed.length > chunkSize * (overlap + 1))
			throw Error("Provider returned invalid candidate groups.");
		for (const ids of proposed) {
			if (
				!Array.isArray(ids) ||
				!ids.length ||
				ids.length > extra + 1 ||
				ids.some((id) => typeof id !== "string")
			)
				throw Error("Invalid provider evidence.");
			const firstIndex = index.get(ids[0]) ?? -1;
			const lastIndex = firstIndex + ids.length - 1;
			const group = segments.slice(firstIndex, lastIndex + 1);
			if (
				firstIndex < offset ||
				lastIndex >= offset + chunk.length ||
				group.some((s, i) => s.id !== ids[i])
			)
				throw Error("Provider evidence does not match contiguous source cues.");
			const first = group[0];
			const last = group[group.length - 1];
			const duration = last.end_ms - first.start_ms;
			if (
				duration < minMs ||
				duration > maxMs ||
				group.some(
					(s, i) =>
						i > 0 &&
						(s.start_ms < group[i - 1].end_ms ||
							s.start_ms - group[i - 1].end_ms > 5000),
				)
			)
				throw Error(
					"Provider evidence is outside the duration or continuity limits.",
				);
			const id = `${sourceId}/${first.id}-${last.id}`;
			if (seen.has(id)) continue;
			seen.add(id);
			const excerpt = group.map((c) => c.text).join(" ");
			if (speech(excerpt).length < 5) continue;
			const context = segments
				.slice(Math.max(0, firstIndex - 1), lastIndex + 2)
				.map((c) => c.text)
				.join("\n");
			const title =
				first.text.match(/^.{1,80}?(?:[.!?](?=\s|$)|$)/u)?.[0] ??
				`${first.text.slice(0, 72).replace(/\s+\S*$/, "")}…`;
			ranked.push({
				id,
				source_id: sourceId,
				title,
				excerpt,
				context,
				start_ms: first.start_ms,
				end_ms: last.end_ms,
				evidence: [...ids],
				...(model
					? model.explain(firstIndex, lastIndex)
					: outline(group, noveltyByCue)),
			});
		}
		if (!adaptive && offset + chunkSize >= segments.length) break;
	}
	ranked.sort(
		(a, b) =>
			b.score - a.score || a.start_ms - b.start_ms || b.end_ms - a.end_ms,
	);
	const result: Moment[] = [];
	const signatures: Set<string>[] = [];
	for (const pick of ranked) {
		if (
			result.some(
				(other) => pick.start_ms < other.end_ms && pick.end_ms > other.start_ms,
			)
		)
			continue;
		const signature = shingles(speech(pick.excerpt.toLowerCase()));
		if (signatures.some((other) => nearDuplicate(signature, other, !legacy)))
			continue;
		signatures.push(signature);
		result.push(pick);
		if (result.length === 30) break;
	}
	return result;
}
