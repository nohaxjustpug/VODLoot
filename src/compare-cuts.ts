import type { Moment, Segment } from "./engine.ts";

export type CutChoice = "tight" | "context" | "original";

/** Compare adjacent verbatim cues without changing the ranked candidate. */
export function compareCuts(segments: Segment[], moment: Moment) {
	const index = segments.findIndex((cue) => cue.id === moment.evidence[0]);
	const first = segments[index];
	const next = segments[index + 1];
	if (
		index < 0 ||
		!first ||
		!next ||
		next.start_ms < first.end_ms ||
		next.start_ms - first.end_ms > 5000
	)
		return null;
	function option(cues: Segment[], choice: CutChoice): Moment {
		return {
			...moment,
			start_ms: cues[0].start_ms,
			end_ms: cues[cues.length - 1].end_ms,
			excerpt: cues.map((cue) => cue.text).join(" "),
			evidence: cues.map((cue) => cue.id),
			context: segments
				.slice(Math.max(0, index - 1), index + cues.length + 1)
				.map((cue) => cue.text)
				.join("\n"),
			limitations: [
				...moment.limitations,
				`Manually selected ${choice} variant; score and rubric describe the original ranked candidate.`,
			],
		};
	}
	return {
		tight: option([first], "tight"),
		context: option([first, next], "context"),
		original: moment,
	};
}
