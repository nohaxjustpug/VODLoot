import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import {
	handleProgress,
	handleRecording,
	readWhisperProgress,
} from "../server/transcribe.ts";

const id = "12345678-1234-4123-8123-123456789012";
const host = "127.0.0.1:44173";

function poll(
	job = id,
	headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
) {
	let status = 0;
	let body = "";
	const req = {
		method: "GET",
		url: `/api/transcribe/progress?job=${job}`,
		headers: { host, ...headers },
		socket: { remoteAddress: "127.0.0.1" },
	} as IncomingMessage;
	const res = {
		writeHead(code: number, headers: Record<string, string>) {
			status = code;
			assert.equal(headers["Cache-Control"], "no-store");
		},
		end(text: string) {
			body = text;
		},
	} as ServerResponse;
	handleProgress(req, res);
	return { status, body: JSON.parse(body) };
}

test("native recognition callback handles split lines and ignores unrelated output", () => {
	const values: number[] = [];
	const consume = readWhisperProgress((v) => values.push(v));
	consume("unrelated 77%\nwhisper_print_progress_call");
	consume(
		"back: progress =  16%\nwhisper_print_progress_callback: progress = 111%\n",
	);
	consume("whisper_print_progress_callback: progress = 100%\n");
	assert.deepEqual(values, [16, 100]);
});

test("recording progress requires loopback same-origin request and active ID", () => {
	assert.equal(poll(id, { origin: "https://example.invalid" }).status, 403);
	assert.equal(poll(id, {}).status, 403);
	assert.equal(poll("bad").status, 400);
	assert.equal(poll().status, 404);
});

test(
	"upload progress reports measured bytes, isolates jobs and disappears after cancel",
	{ skip: process.platform !== "darwin" },
	async () => {
		const root = await mkdtemp(join(tmpdir(), "firstcut-progress-test-"));
		const tools = join(root, ".tools", "speech");
		const input = new PassThrough();
		const response = new PassThrough();
		const request = Object.assign(input, {
			headers: {
				host,
				origin: `http://${host}`,
				"x-firstcut-format": "wav",
				"x-firstcut-job": id,
				"x-firstcut-rights": "confirmed",
				"content-length": "100",
			},
			method: "POST",
			socket: { remoteAddress: "127.0.0.1" },
		});
		let running: Promise<void> | undefined;
		try {
			await mkdir(tools, { recursive: true });
			await writeFile(join(tools, "whisper-cli"), "", { mode: 0o700 });
			await writeFile(join(tools, "model.bin"), "");
			running = handleRecording(
				request as unknown as IncomingMessage,
				response as unknown as ServerResponse,
				root,
			);
			input.write(Buffer.alloc(37));
			const waitUntil = Date.now() + 2000;
			while (poll().body.percent !== 37 && Date.now() < waitUntil)
				await delay(5);
			assert.deepEqual(poll(), {
				status: 200,
				body: { stage: "uploading", percent: 37 },
			});
			assert.equal(poll("22345678-1234-4123-8123-123456789012").status, 404);
		} finally {
			response.destroy();
			await running;
			await rm(root, { recursive: true, force: true });
		}
		assert.equal(poll().status, 404);
	},
);
