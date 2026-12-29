import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { PassThrough, Readable } from "node:stream";
import test from "node:test";
import { createAccounts } from "../server/accounts.ts";
import { pcmBytes, pcmHeader, pcmLimit } from "../server/portable.ts";
import { recordingQueue } from "../server/recording-queue.ts";
import {
	receiveTemporarySpeech,
	recognizeTemporarySpeech,
	speechDeadlineMs,
	speechOptions,
	temporaryTranscript,
} from "../server/temporary-speech.ts";
import { ImportError, type Progress } from "../server/transcribe.ts";
import { MAX_BYTES } from "../src/engine.ts";
import { proRecordingMinutes } from "../src/recording-limits.ts";

const speech = Buffer.from(
	"524946462600000057415645666d74201000000001000100803e0000007d0000020010006461746102000000ff7f",
	"hex",
);
const progress = (): Progress => ({ stage: "uploading", percent: null });
const status = (expected: number) => (error: unknown) =>
	error instanceof ImportError && error.status === expected;

test("desktop deadline allows slow 30-minute jobs independent of account tier", () => {
	assert.equal(speechDeadlineMs(1), 5 * 60_000);
	assert.equal(speechDeadlineMs(1800), 92 * 60_000);
	assert.equal(speechDeadlineMs(5400), 272 * 60_000);
	for (const duration of [0, -1, NaN, Infinity, 5401])
		assert.throws(() => speechDeadlineMs(duration), status(415));
});

test("fast transcription limits search and detailed keeps the original decoder", () => {
	assert.deepEqual(speechOptions(false, "avx2"), [
		"-bs",
		"1",
		"-bo",
		"1",
		"-ng",
	]);
	assert.deepEqual(speechOptions(false, "metal"), ["-bs", "1", "-bo", "1"]);
	assert.deepEqual(speechOptions(true, "cpu"), ["-ng"]);
	assert.deepEqual(speechOptions(true, "metal"), []);
});

function receive(
	data: Buffer,
	declared = data.length,
	stage = progress(),
	minutes?: number,
) {
	const req = Object.assign(
		Readable.from([data.subarray(0, 12), data.subarray(12)]),
		{
			headers: { "content-length": String(declared) },
		},
	) as unknown as IncomingMessage;
	return receiveTemporarySpeech(
		req,
		new AbortController().signal,
		stage,
		minutes,
	);
}

test("temporary speech accepts split canonical mono WAV and defaults to Trial length", async () => {
	const stage = progress();
	const audio = await receive(speech, speech.length, stage);
	assert.deepEqual(audio.wav, speech);
	assert.equal(audio.duration, 1 / 16000);
	assert.equal(stage.percent, 100);
	await assert.rejects(receive(speech, pcmLimit + 2), status(413));
	await assert.rejects(receive(speech, Number.NaN), status(415));
	await assert.rejects(receive(speech, speech.length + 2), status(415));
	await assert.rejects(
		receive(Buffer.concat([speech, speech]), speech.length),
		status(415),
	);
	await assert.rejects(receive(Buffer.from(speech).fill(0, 44)), status(422));
	for (const byte of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
		const invalid = Buffer.from(speech);
		invalid[byte] ^= 1;
		await assert.rejects(receive(invalid), status(415));
	}
});

test("the in-memory path allows the Pro duration only with sufficient plan limits", async () => {
	const maximum = pcmBytes(proRecordingMinutes);
	const header = Buffer.from(speech.subarray(0, 44));
	header.writeUInt32LE(maximum - 8, 4);
	header.writeUInt32LE(maximum - 44, 40);
	assert.equal(pcmHeader(header, maximum), null);
	assert.equal(pcmHeader(header, maximum, proRecordingMinutes)?.duration, 5400);
	await assert.rejects(
		receive(speech, maximum + 2, progress(), proRecordingMinutes + 1),
		status(413),
	);
	await assert.rejects(
		receive(speech, maximum, progress(), Number.NaN),
		status(413),
	);
});

test("canceling a temporary upload unwinds the stream and prevents recognition", async () => {
	const controller = new AbortController();
	const req = Object.assign(new PassThrough(), {
		headers: { "content-length": String(speech.length) },
	});
	const pending = receiveTemporarySpeech(
		req as unknown as IncomingMessage,
		controller.signal,
		progress(),
	);
	req.write(speech.subarray(0, 10));
	controller.abort();
	await assert.rejects(pending);
	assert.ok(req.destroyed);
	let reserved = false;
	await assert.rejects(
		recognizeTemporarySpeech(
			speech,
			"",
			controller.signal,
			progress(),
			() => {
				reserved = true;
			},
			1,
		),
		{ name: "AbortError" },
	);
	assert.equal(reserved, false);
});

test("temporary recognition verifies duration and reserves usage before starting a worker", async () => {
	const signal = new AbortController().signal;
	const reserved: number[] = [];
	const denied = new Error("over quota");
	const reserve = (seconds: number) => {
		reserved.push(seconds);
		throw denied;
	};
	await assert.rejects(
		recognizeTemporarySpeech(
			speech.subarray(1),
			"",
			signal,
			progress(),
			reserve,
			1,
		),
		status(415),
	);
	assert.deepEqual(reserved, []);
	await assert.rejects(
		recognizeTemporarySpeech(speech, "", signal, progress(), reserve, 1),
		denied,
	);
	assert.deepEqual(reserved, [1]);
});

test("a restored desktop queue without audio releases the reservation and allows reimport", (t) => {
	const previous = process.env.FIRSTCUT_BILLING;
	process.env.FIRSTCUT_BILLING = "off";
	t.after(() => {
		if (previous === undefined) delete process.env.FIRSTCUT_BILLING;
		else process.env.FIRSTCUT_BILLING = previous;
	});
	const owner = randomUUID(),
		id = randomUUID();
	let db: DatabaseSync | undefined;
	const accounts = createAccounts(null, Date.now, undefined, {}, (memory) => {
		db = memory;
		memory
			.prepare(
				"INSERT INTO users VALUES(?, 'trial@example.invalid', 'fixture','fixture')",
			)
			.run(owner);
		return { persist: () => {} };
	});
	t.after(() => accounts.close());
	assert.ok(db);
	accounts
		.beginTranscription(owner, id, true, true)
		.enqueue("Missing audio", "wav", 30, () => {});
	const claim = accounts.claimRecording();
	assert.ok(claim);
	claim.handle.reserve(30);
	claim.handle.detach();
	accounts.queue.requeue(claim.job.token);
	const service = recordingQueue("", null, accounts, () => {});
	try {
		assert.equal(accounts.transcriptionStatus(owner, id), "failed");
		assert.equal(db.prepare("SELECT 1 FROM usage").get(), undefined);
		assert.equal(db.prepare("SELECT 1 FROM projects").get(), undefined);
		assert.equal(accounts.queue.active(claim.job.token), false);
		accounts.beginTranscription(owner, id, true, true).finish("canceled");
	} finally {
		service.close();
	}
});

test("Whisper console timestamps normalize line endings, clamp boundaries and reject untrusted output", () => {
	const lines = [
		"",
		"[00:00:00.000 --> 00:00:01.000]   The first step.",
		"[00:00:01.000 --> 00:00:01.000]  Duplicate.",
		"[00:00:01.000 --> 00:00:03.000]    The last step.",
		"",
	];
	for (const ending of ["\n", "\r\n"])
		assert.equal(
			temporaryTranscript(lines.join(ending), 2),
			"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nThe first step.\n\n00:00:01.000 --> 00:00:02.000\nThe last step.",
		);
	for (const bad of [
		"",
		"no times",
		"[]",
		"[00:00:80.001 --> 00:00:81.000]  Invalid.",
		"[00:00:05.000 --> 00:00:01.000]  Reversed.",
		`${lines.join("\n")}unrecognized line`,
	])
		assert.throws(() => temporaryTranscript(bad, 3), status(422));
	assert.throws(
		() => temporaryTranscript("x".repeat(MAX_BYTES + 1), 3),
		status(413),
	);
});
