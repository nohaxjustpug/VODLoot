import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
	BlobSource,
	BufferTarget,
	EncodedAudioPacketSource,
	Mp4OutputFormat,
	Output,
	EncodedPacketSink,
	Input,
	MP4,
} from "mediabunny";
import { extractAudio } from "../src/extract-audio.ts";
import { prepareSpeech } from "../src/prepare-speech.ts";

const bytes = readFileSync(
	new URL("../examples/clock-workshop.mp4", import.meta.url),
);
const original = new File([bytes], "private-title.mp4");

async function inspect(file: File) {
	const input = new Input({ source: new BlobSource(file), formats: [MP4] });
	try {
		const track = await input.getPrimaryAudioTrack();
		assert.ok(track);
		assert.equal(await track.getCodec(), "aac");
		const packets = [];
		for await (const packet of new EncodedPacketSink(track).packets())
			packets.push({ timestamp: packet.timestamp, data: packet.data });
		return {
			packets,
			tracks: (await input.getTracks()).length,
			end: await track.computeDuration(),
		};
	} finally {
		input.dispose();
	}
}

test("private MP4 import copies only AAC packets with original timing and measured progress", async () => {
	const progress: number[] = [];
	const audio = await extractAudio(
		original,
		new AbortController().signal,
		(p) => progress.push(p),
	);
	assert.ok(audio);
	assert.equal(audio.name, "audio.m4a");
	assert.equal(audio.type, "audio/mp4");
	const result = await inspect(audio);
	assert.equal(result.tracks, 1);
	assert.equal(result.end, 19.615);
	assert.deepEqual(result.packets, (await inspect(original)).packets);
	assert.equal(progress[0], 0);
	assert.equal(progress.at(-1), 100);
	assert.ok(progress.length > 2);
	assert.ok(progress.every((p, i) => !i || p > progress[i - 1]));
});

test("large MOV import reads audio and seeks past padding to the metadata", async () => {
	// Share one zero-filled Blob across all parts. No large test file on disk.
	const unit = new Blob([new Uint8Array(1024 ** 2)]);
	const moov = bytes.indexOf("moov") - 4;
	assert.ok(moov > 0);
	const free = Buffer.alloc(8);
	free.writeUInt32BE(512 * unit.size + free.length);
	free.write("free", 4);
	const file = new File(
		[
			bytes.subarray(0, moov),
			free,
			...Array(512).fill(unit),
			bytes.subarray(moov),
		],
		"large.MOV",
	);
	file.arrayBuffer = () => {
		throw Error("Cannot read a whole video into memory");
	};
	const result = await extractAudio(
		file,
		new AbortController().signal,
		() => {},
	);
	assert.ok(result && result.size < original.size);
	assert.deepEqual(
		(await inspect(result)).packets,
		(await inspect(original)).packets,
	);
});

test("unsupported and malformed recordings return no upload", async () => {
	for (const file of [
		new File([bytes], "audio.wav"),
		new File([bytes.subarray(0, 64)], "broken.mp4"),
		new File([], "empty.mov"),
	]) {
		const progress: number[] = [];
		assert.equal(
			await extractAudio(file, new AbortController().signal, (p) =>
				progress.push(p),
			),
			null,
		);
		assert.ok(!progress.includes(100));
	}
});

test("canceling before or during extraction stops progress without requesting fallback", async () => {
	for (const early of [true, false]) {
		const controller = new AbortController();
		const progress: number[] = [];
		if (early) controller.abort();
		await assert.rejects(
			extractAudio(original, controller.signal, (p) => {
				progress.push(p);
				if (p >= 25) controller.abort();
			}),
			{ name: "AbortError" },
		);
		assert.equal(progress.at(-1), early ? undefined : 25);
	}
});

test("an exact-limit video may have AAC padding, but neither import path cuts off excess audio", async () => {
	const signal = new AbortController().signal;
	const result = await extractAudio(original, signal, () => {}, 19.615 / 60);
	assert.ok(result);
	assert.equal((await inspect(result)).end, 19.615);
	for (const prepare of [extractAudio, prepareSpeech]) {
		await assert.rejects(
			prepare(original, signal, () => {}, 19.614 / 60),
			/split it/,
		);
	}
});

test("a simulated 90-minute AAC timeline needs Starter and keeps its full duration", async () => {
	// Stretch a single sample's timing for a demux test without encoding a long movie.
	const input = new Input({ source: new BlobSource(original), formats: [MP4] });
	try {
		const track = await input.getPrimaryAudioTrack();
		assert.ok(track);
		const decoderConfig = await track.getDecoderConfig();
		const first = await new EncodedPacketSink(track).getFirstPacket();
		assert.ok(decoderConfig && first);
		const source = new EncodedAudioPacketSource("aac");
		const target = new BufferTarget();
		const output = new Output({ format: new Mp4OutputFormat(), target });
		output.addAudioTrack(source);
		await output.start();
		await source.add(first.clone({ timestamp: 0, duration: 5400 }), {
			decoderConfig,
		});
		await output.finalize();
		assert.ok(target.buffer);
		const file = new File([target.buffer], "timeline.mp4");
		const signal = new AbortController().signal;
		for (const prepare of [extractAudio, prepareSpeech])
			await assert.rejects(
				prepare(file, signal, () => {}),
				/30-minute limit/,
			);
		const result = await extractAudio(file, signal, () => {}, 90);
		assert.ok(result);
		assert.equal((await inspect(result)).end, 5400);
	} finally {
		input.dispose();
	}
});
