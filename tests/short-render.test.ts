import assert from "node:assert/strict";
import test from "node:test";
import { captionTrack } from "../src/short-render.ts";

const sample = {
	start_ms: 500,
	end_ms: 4500,
	text: "  This   is our first\nlook at the clock. ",
};

test("automatic captions use source time, omit gaps and keep words intact", () => {
	const track = captionTrack([
		sample,
		{ start_ms: 5000, end_ms: 5600, text: "  " },
	]);
	assert.equal(track(499, "pop"), undefined);
	assert.deepEqual(track(500, "pop"), {
		words: ["This", "is", "our"],
		active: 0,
		progress: 0,
	});
	assert.equal(track(1250, "pop")?.active, 1);
	assert.equal(track(1250, "pop")?.progress, 0.5);
	assert.deepEqual(track(2000, "pop")?.words, ["first", "look", "at"]);
	assert.deepEqual(track(2000, "clean")?.words, ["This", "is", "our", "first"]);
	assert.equal(track(2500, "off"), undefined);
	assert.deepEqual(track(4499, "ink")?.words, ["look", "at", "the", "clock."]);
	for (const ms of [4500, 4800, 5123])
		assert.equal(track(ms, "pop"), undefined);
	assert.equal(captionTrack([])(900, "ink"), undefined);
});

test("reordered cuts prune the caption to the visible part without modifying the transcript", () => {
	const track = captionTrack([Object.freeze({ ...sample })]);
	const piece = { start_ms: 1500, end_ms: 3500, title: "Trimmed" };
	assert.equal(track(1499, "pop", piece), undefined);
	assert.deepEqual(track(3499, "pop", piece)?.words, ["at"]);
	assert.equal(track(3500, "pop", piece), undefined);
	assert.deepEqual(track(1500, "pop", piece)?.words, ["our", "first", "look"]);
	assert.deepEqual(track(1500, "ink", piece)?.words, [
		"our",
		"first",
		"look",
		"at",
	]);
	assert.equal(track(1500, "ink")?.active, 2);
});

test("the latest active cue wins and a longer overlapping cue can resume", () => {
	const track = captionTrack([
		{ start_ms: 100, end_ms: 3500, text: "Long" },
		{ start_ms: 200, end_ms: 900, text: "Short" },
		{ start_ms: 550, end_ms: 690, text: "Third" },
	]);
	for (const [ms, word] of [
		[300, "Short"],
		[580, "Third"],
		[690, "Short"],
		[900, "Long"],
	] as const)
		assert.deepEqual(track(ms, "ink")?.words, [word]);
});
