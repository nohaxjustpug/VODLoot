import assert from "node:assert/strict";
import { test } from "node:test";
import {
	analyze,
	LEGACY_PROVIDER_VERSION,
	legacyAnalyze,
	PROVIDER_VERSION,
	parseTranscript,
	SAMPLE,
} from "../src/engine.ts";

test("paid promotions and housekeeping stay outside a question and its eventual resolution", () => {
	const cues =
		parseTranscript(`00:00-00:18 Get a free trial with our sponsor. Use code PLANET today!
00:18-00:27 How did we make a sundial work inside a building?
00:27-00:40 The first version had a sliding base because
00:40-00:50 the windows were high above the floor and
00:50-01:02 we finally found the right spot at the top of the stairs.
01:02-01:21 Thanks for watching! Like and subscribe.`);
	const picks = analyze(cues, "s");
	assert.equal(picks.length, 1);
	assert.deepEqual(picks[0].evidence, ["s2", "s3", "s4", "s5"]);
	assert.match(picks[0].reason, /because|finally/);
	assert.equal(picks[0].rubric.payoff, "high");
	assert.deepEqual(legacyAnalyze(cues, "s")[0].evidence, ["s2", "s3", "s4"]);
});
test("preserve older provider and separate new results", () => {
	assert.equal(LEGACY_PROVIDER_VERSION, "firstcut-local-rules/1");
	assert.notEqual(PROVIDER_VERSION, LEGACY_PROVIDER_VERSION);
	const cues = parseTranscript(SAMPLE);
	assert.deepEqual(
		legacyAnalyze(cues, "s").map((m) => m.id),
		["s/s1-s3", "s/s7-s9", "s/s4-s6"],
	);
	assert.deepEqual(
		analyze(cues, "s").map((m) => m.id),
		["s/s1-s3", "s/s7-s9", "s/s4-s6"],
	);
});
test("avoid a recap containing the same quotation inside a longer introduction", () => {
	const quote =
		"The blue boat hit the dock so hard that the front door of the boathouse flew open.";
	const cues = parseTranscript(`00:00-00:20 ${quote}
00:30-01:00 To recap, as we said earlier, this was a very unusual weekend at the pier. ${quote}`);
	const picks = analyze(cues, "s");
	assert.equal(picks.length, 1);
	assert.equal(picks[0].excerpt, quote);
});
test("adaptive windows cross a batch boundary with dense subtitles", () => {
	const cues = Array.from({ length: 85 }, (_, i) => ({
		start_ms: i * 500,
		end_ms: (i + 1) * 500,
		id: `p${i}`,
		text:
			i < 45
				? "[silence]"
				: i === 45
					? "Why does the game need a timer?"
					: i === 84
						? "The timer finally stopped the loop."
						: "play",
	}));
	const [pick] = analyze(cues, "s");
	assert.equal(pick.evidence[0], "p45");
	assert.equal(pick.evidence.at(-1), "p84");
	assert.equal(pick.evidence.length, 40);
});
test("no candidate for sponsor or filler alone", () => {
	for (const text of [
		"Um well um yeah right, um.",
		"This episode is brought to you by the bakery.",
	]) {
		assert.deepEqual(analyze(parseTranscript(`00:00-00:20 ${text}`), "s"), []);
	}
});

test("a broadcast setup question is not a story hook, but dialogue can be", () => {
	for (const check of [
		"Hello, can anyone hear us?",
		"Can you all see my screen?",
		"Is this microphone working now?",
	]) {
		const picks = analyze(
			parseTranscript(`00:00-00:18 ${check}
00:26-00:35 The trap door opened under the magician.
00:35-00:45 The audience finally saw who was holding the rabbit.`),
			"broadcast",
		);
		assert.deepEqual(
			picks.map((p) => p.evidence),
			[["s2", "s3"]],
		);
	}
	const quoted = analyze(
		parseTranscript(
			'00:00-00:19 The first words from the moon were "Can you hear me?"',
		),
		"dialogue",
	);
	assert.equal(quoted.length, 1);
});
