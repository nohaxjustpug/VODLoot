import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import test from "node:test";
import { checkRequest, makeTranscript } from "../server/transcribe.ts";
import { maxRecordingBytes } from "../src/recording-limits.ts";
import { parseTranscript } from "../src/engine.ts";

const valid = {
	host: "127.0.0.1:44173",
	origin: "http://127.0.0.1:44173",
	"x-firstcut-rights": "confirmed",
	"x-firstcut-format": "wav",
};
function request(
	headers: Record<string, string>,
	remoteAddress = "127.0.0.1",
	method = "POST",
) {
	return { headers, socket: { remoteAddress }, method } as IncomingMessage;
}

test("recording import verifies same-origin loopback access and permission", () => {
	assert.equal(checkRequest(request(valid)), "wav");
	assert.throws(
		() => checkRequest(request({ ...valid, origin: "https://other.invalid" })),
		/localhost/,
	);
	assert.throws(
		() =>
			checkRequest(
				request({
					...valid,
					host: "other.invalid",
					origin: "http://other.invalid",
				}),
			),
		/localhost/,
	);
	assert.throws(() => checkRequest(request(valid, "192.0.2.10")), /localhost/);
	assert.throws(
		() => checkRequest(request({ ...valid, "x-firstcut-rights": "" })),
		/permission/,
	);
	assert.throws(() => checkRequest(request(valid, "127.0.0.1", "GET")), /form/);
});

test("recording import rejects unsupported formats and advertised oversize uploads", () => {
	assert.throws(
		() => checkRequest(request({ ...valid, "x-firstcut-format": "txt" })),
		/Choose a WAV/,
	);
	assert.throws(
		() =>
			checkRequest(
				request({ ...valid, "content-length": String(maxRecordingBytes + 1) }),
			),
		/32 GiB/,
	);
});

test("large recordings are accepted through the inclusive 32 GiB boundary", () => {
	for (const bytes of [250 * 1024 ** 2 + 1, 5 * 1024 ** 3, 32 * 1024 ** 3]) {
		assert.equal(
			checkRequest(request({ ...valid, "content-length": String(bytes) })),
			"wav",
		);
	}
});

test("estimated speech cues stay inside the recording and retain recognized words", () => {
	const cues = parseTranscript(
		makeTranscript(
			"WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nA blue envelope.\n\n00:00:04.000 --> 00:00:08.000\nExtra.",
			3.125,
		),
	);
	assert.deepEqual(
		cues.map((c) => [c.start_ms, c.end_ms, c.text]),
		[[0, 3125, "A blue envelope."]],
	);
	assert.throws(() => makeTranscript("WEBVTT\n", 8));
});
