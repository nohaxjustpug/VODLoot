import { MAX_BYTES, parseTranscript } from "../src/engine.ts";

function formatTime(ms: number) {
	return new Date(ms).toISOString().slice(11, 23);
}

// whisper.cpp's VTT writer can emit boundary artifacts alongside usable cues.
// Only the machine-output path normalizes them; transcript file imports stay strict.
export function makeRecognizedTranscript(
	text: string,
	seconds: number,
): string {
	if (!Number.isFinite(seconds) || seconds <= 0)
		throw new Error("The recording duration could not be measured.");
	if (Buffer.byteLength(text, "utf8") > MAX_BYTES)
		throw new Error(
			"The generated transcript exceeds the 1 MiB project limit. Split the recording and retry.",
		);
	const [header, ...blocks] = text
		.replace(/\r\n?/g, "\n")
		.trim()
		.split(/\n[ \t]*\n+/);
	if (header !== "WEBVTT")
		throw new Error("The recognizer returned an invalid WebVTT header.");
	const retained: string[] = [];
	const limit = Math.floor(seconds * 1000);
	for (const [index, block] of blocks.entries()) {
		const [range, ...lines] = block.split("\n");
		// Require the precise hh:mm:ss.mmm syntax emitted by whisper.cpp before
		// comparing these fixed-width values or dropping an empty cue.
		const match =
			/^(\d{2}:[0-5]\d:[0-5]\d\.\d{3}) --> (\d{2}:[0-5]\d:[0-5]\d\.\d{3})$/.exec(
				range,
			);
		if (!match || match[2] < match[1])
			throw new Error(
				`The recognizer returned an invalid timestamp in cue ${index + 1}.`,
			);
		if (match[1] === match[2] || !lines.join(" ").trim()) continue;
		retained.push(block);
	}
	if (!retained.length)
		throw new Error(
			"The recognizer returned no speech with a usable time range.",
		);
	const segments = parseTranscript(`WEBVTT\n\n${retained.join("\n\n")}`);
	const bounded: string[] = [];
	for (const segment of segments) {
		const end = Math.min(segment.end_ms, limit);
		if (segment.start_ms < end) {
			bounded.push(
				`${formatTime(segment.start_ms)} --> ${formatTime(end)}\n${segment.text}`,
			);
		}
	}
	if (!bounded.length)
		throw new Error(
			"The recognizer returned no speech within the recording duration.",
		);
	return `WEBVTT\n\n${bounded.join("\n\n")}`;
}
