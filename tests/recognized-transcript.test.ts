import assert from "node:assert/strict";
import test from "node:test";
import { makeRecognizedTranscript } from "../server/recognized-transcript.ts";
import { parseTranscript } from "../src/engine.ts";

const fixture =
	"WEBVTT\n\n00:00:00.000 --> 00:00:01.200\n One valid passage.\n\n00:00:01.200 --> 00:00:01.200\n Untimed tail.\n\n00:00:01.200 --> 00:00:01.600\n \n\n00:00:01.600 --> 00:00:03.500\n Last passage.";
test("machine boundary artifacts do not discard correctly timed neighbors", () => {
	assert.throws(() => parseTranscript(fixture));
	const cues = parseTranscript(makeRecognizedTranscript(fixture, 3.25));
	assert.deepEqual(
		cues.map((c) => [c.start_ms, c.end_ms, c.text]),
		[
			[0, 1200, "One valid passage."],
			[1600, 3250, "Last passage."],
		],
	);
});
test("invalid payloads and all-unusable recognizer output produce distinct errors", () => {
	assert.throws(
		() =>
			makeRecognizedTranscript(
				"WEBVTT\n\n00:00:02.300 --> 00:00:01.200\nBackwards.",
				12,
			),
		/invalid timestamp/,
	);
	assert.throws(
		() =>
			makeRecognizedTranscript(
				"WEBVTT\n\n00:00:01.200 --> 00:00:01.200\nNo duration.",
				12,
			),
		/no speech with a usable time range/,
	);
	assert.throws(
		() =>
			makeRecognizedTranscript(
				"WEBVTT\n\n00:00:15.000 --> 00:00:16.000\nAfter end.",
				12,
			),
		/no speech within/,
	);
});
