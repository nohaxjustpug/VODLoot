import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { BlobSource, Input, MP4, QTFF } from "mediabunny";
import { finalizeMovie } from "../src/finalize-video.ts";
import {
	formats,
	rates,
	recordingType,
	renderSize,
} from "../src/video-export.ts";

test("MP4 and QuickTime request AAC and avc1 exclusively and reject lossy fallback choices", () => {
	for (const target of formats.slice(0, 2)) {
		const attempted: string[] = [];
		const match = recordingType(target, 1080, 1920, 30, (type) => {
			attempted.push(type);
			return (
				type === "video/mp4" || type.includes("avc3") || type.includes("opus")
			);
		});
		assert.equal(match, undefined);
		assert(attempted.length >= 1);
		for (const type of attempted)
			assert.match(type, /^video\/mp4;codecs=avc1\.[\da-f]{6},mp4a\.40\.2$/i);
		assert.match(
			recordingType(target, 3840, 2160, 60, () => true) || "",
			/640034/,
		);
	}
});
test("output dimensions keep the aspect ratio within an even 4K frame", () => {
	assert.deepEqual(renderSize([160, 96], "2160"), [160, 96]);
	assert.deepEqual(renderSize([1920, 1080], "720"), [1280, 720]);
	assert.deepEqual(renderSize([1080, 1920], "720"), [720, 1280]);
	assert.deepEqual(renderSize([4320, 7680], "edit"), [2160, 3840]);
	assert.deepEqual(renderSize([1080, 1080], "edit"), [1080, 1080]);
	assert.deepEqual(renderSize([3840, 2160], "1080"), [1920, 1080]);
	assert.throws(() => renderSize([0, 0], "edit"));
});
test("higher-quality and high-frame-rate choices raise video bitrate targets", () => {
	const low = rates("compact", 1080, 1920, 30);
	const normal = rates("high", 1080, 1920, 30);
	const max = rates("maximum", 1080, 1920, 30);
	assert(
		low.videoBitsPerSecond < normal.videoBitsPerSecond &&
			normal.videoBitsPerSecond < max.videoBitsPerSecond,
	);
	assert(max.audioBitsPerSecond > normal.audioBitsPerSecond);
	assert(
		rates("high", 1920, 1080, 60).videoBitsPerSecond >
			normal.videoBitsPerSecond,
	);
	assert.equal(rates("maximum", 3840, 2160, 60).videoBitsPerSecond, 150000000);
});
test("finalization writes indexed MP4 and MOV, refuses a mislabeled codec and honors cancellation", async () => {
	const blob = new Blob([await readFile("tests/fixtures/moving-signals.mp4")], {
		type: "video/mp4",
	});
	for (const [index, format] of [MP4, QTFF].entries()) {
		const file = await finalizeMovie(
			blob,
			formats[index],
			new AbortController().signal,
		);
		const reader = new Input({
			source: new BlobSource(file),
			formats: [MP4, QTFF],
		});
		try {
			assert.equal(await reader.getFormat(), format);
			assert.equal(
				await (await reader.getPrimaryVideoTrack())?.getCodec(),
				"avc",
			);
			assert.equal(
				await (await reader.getPrimaryAudioTrack())?.getCodec(),
				"aac",
			);
			assert(Math.abs((await reader.computeDuration()) - 6) < 0.1);
		} finally {
			reader.dispose();
		}
	}
	await assert.rejects(
		finalizeMovie(blob, formats[2], new AbortController().signal),
		/did not produce/,
	);
	await assert.rejects(finalizeMovie(blob, formats[0], AbortSignal.abort()), {
		name: "AbortError",
	});
});
