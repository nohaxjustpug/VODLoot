// Run after build and speech setup on encrypted storage (including TMPDIR).
// node tests/starter-live.mjs cancels once recognition starts. Set
// FIRSTCUT_TEST_LONG=1 to finish the entire 90-minute synthetic recording.
// No Stripe keys or customer files. On Linux install espeak-ng.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { request as https } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { testTls } from "./test-tls.mjs";

const full = process.env.FIRSTCUT_TEST_LONG === "1";
const seconds = 90 * 60;
const bytesPerSecond = 32000;
const queue = "/api/transcribe/queue";
const billing = "/api/account/billing";

async function workshop(root) {
	const wav = join(root, "workshop.wav");
	if (process.platform === "darwin") {
		execFileSync(
			"/usr/bin/afconvert",
			[
				"-f",
				"WAVE",
				"-d",
				"LEI16@16000",
				"-c",
				"1",
				"examples/clock-workshop.mp4",
				wav,
			],
			{ timeout: 60000 },
		);
	} else {
		// The same original story as tests/recording.mjs.
		execFileSync(
			"espeak-ng",
			[
				"-v",
				"en-us",
				"-s",
				"150",
				"-w",
				wav,
				"Our little workshop opens every Saturday. One morning I brought a clock that ran seven minutes slow. I thought it needed a new spring. Instead we found a paper label stuck behind the dial. When we pulled the label out, the minute hand finally moved freely. We hung the clock beside the door so everyone could see the time.",
			],
			{ timeout: 60000 },
		);
	}
	const source = await readFile(wav);
	const fmt = source.indexOf("fmt ");
	const data = source.indexOf("data") + 8;
	assert.ok(fmt >= 12 && data > fmt);
	assert.equal(source.readUInt16LE(fmt + 10), 1);
	assert.equal(source.readUInt16LE(fmt + 22), 16);
	const rate = source.readUInt32LE(fmt + 12);
	const samples = source.readUInt32LE(data - 4) / 2;
	assert.ok(
		rate >= 16000 && samples > rate && data + samples * 2 <= source.length,
	);
	const mono = Buffer.alloc(2 * Math.floor((samples * 16000) / rate));
	for (let i = 0; i < mono.length; i += 2)
		mono.writeInt16LE(
			source.readInt16LE(data + 2 * Math.floor((i * rate) / bytesPerSecond)),
			i,
		);
	// Reuse immutable Blob parts instead of retaining a second full-length WAV.
	const speech = new Blob([mono]);
	const bytes = seconds * bytesPerSecond;
	const header = Buffer.alloc(44);
	header.write("RIFF");
	header.writeUInt32LE(bytes + 36, 4);
	header.write("WAVEfmt ", 8);
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20);
	header.writeUInt16LE(1, 22);
	header.writeUInt32LE(16000, 24);
	header.writeUInt32LE(bytesPerSecond, 28);
	header.writeUInt16LE(2, 32);
	header.writeUInt16LE(16, 34);
	header.write("data", 36);
	header.writeUInt32LE(bytes, 40);
	const parts = [header];
	for (let n = 0, size = 0; size < bytes; n++) {
		const pause = new Blob([Buffer.alloc((2 + (n % 5)) * bytesPerSecond)]);
		parts.push(speech, pause);
		size += speech.size + pause.size;
	}
	return new Blob(parts).slice(0, 44 + bytes);
}

const root = await mkdtemp(join(tmpdir(), "firstcut-starter-"));
const directory = join(root, "private");
let server, operator;
try {
	const { cert, key } = testTls(root);
	setDefaultCACertificates([
		...getCACertificates(),
		await readFile(cert, "utf8"),
	]);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_BILLING: "local",
	});
	server = await startHost();
	operator = createAccounts(directory);
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	const email = "starter@example.invalid";
	const registration = await fetch(`${base}/api/account/register`, {
		method: "POST",
		headers: { Origin: base, "Content-Type": "application/json" },
		signal: AbortSignal.timeout(15000),
		body: JSON.stringify({
			email,
			password: randomUUID(),
			code: operator.issueCode("invite", email),
		}),
	});
	assert.equal(registration.status, 200);
	const auth = {
		Origin: base,
		Cookie: registration.headers.getSetCookie()[0].split(";")[0],
		"X-Firstcut-Account": (await registration.json()).account.id,
	};
	async function request(path, options = {}, status = 200) {
		const response = await fetch(base + path, {
			...options,
			headers: { ...auth, ...options.headers },
			redirect: "error",
			signal: AbortSignal.timeout(60000),
		});
		const data = await response.json();
		assert.equal(response.status, status, data.error ?? path);
		return data;
	}
	async function usage(minutes, usedSeconds) {
		const { usage } = await request("/api/account/session");
		assert.equal(usage.maxRecordingMinutes, minutes);
		assert.equal(usage.usedSeconds, usedSeconds);
	}
	async function change(action, status, plan) {
		const { revision } = await request(billing);
		const result = await request(billing, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action, revision }),
		});
		assert.equal(result.mode, "local");
		assert.equal(result.status, status);
		assert.equal(result.plan, plan);
	}
	const upload = (id) => ({
		"Content-Type": "application/octet-stream",
		"X-Firstcut-Queue": "1",
		"X-Firstcut-Format": "wav",
		"X-Firstcut-Job": id,
		"X-Firstcut-Project": "Workshop",
		"X-Firstcut-Rights": "confirmed",
	});
	// Bypass the client and require the server to reject the declared size
	// before the client has to send any speech data.
	async function refuse(minutes) {
		const response = await new Promise((resolve, reject) => {
			const req = https(
				`${base}/api/transcribe`,
				{
					method: "POST",
					agent: false,
					signal: AbortSignal.timeout(10000),
					headers: {
						...auth,
						...upload(randomUUID()),
						"Content-Length": 44 + (minutes * 60 + 1) * bytesPerSecond,
					},
				},
				resolve,
			);
			req.on("error", reject);
			req.flushHeaders();
		});
		let text = "";
		for await (const chunk of response) text += chunk;
		assert.equal(response.statusCode, 413, text);
		assert.match(JSON.parse(text).error, new RegExp(String(minutes)));
	}
	await usage(30, 0);
	await refuse(30);
	await change("checkout", "active", "starter");
	await usage(90, 0);
	await refuse(90);
	assert.deepEqual((await request(queue)).jobs, []);

	const id = randomUUID();
	const audio = await workshop(root);
	assert.equal(audio.size, 44 + seconds * bytesPerSecond);
	const start = Date.now();
	const accepted = await request(
		"/api/transcribe",
		{ method: "POST", headers: upload(id), body: audio },
		202,
	);
	assert.equal(accepted.id, id);
	for (;;) {
		const [job] = (await request(queue)).jobs;
		assert.equal(job?.id, id);
		if (full && job.state === "succeeded") break;
		assert.ok(
			["queued", "running"].includes(job.state),
			job.error ?? job.state,
		);
		if (!full && job.stage === "transcribing") {
			await usage(90, seconds);
			await request(`${queue}?job=${id}`, { method: "DELETE" });
			assert.equal((await request(queue)).jobs[0].state, "canceled");
			break;
		}
		assert.ok(
			Date.now() - start < (full ? 3600000 : 90000),
			"Recognition timeout",
		);
		await delay(full ? 1000 : 100);
	}
	const elapsedMs = Date.now() - start;
	const { projects } = await request("/api/account/projects");
	assert.equal(projects.length, full ? 1 : 0);
	if (full) {
		const { project } = projects[0].record;
		assert.equal(project.id, id);
		assert.equal(project.status, "succeeded");
		assert.ok(project.segments.at(-1).end_ms > (seconds - 60) * 1000);
		assert.ok(project.moments.length > 0);
	}
	const used = full ? seconds : 0;
	await usage(90, used);
	await change("cancel", "canceling", "starter");
	await usage(90, used);
	await change("refund", "refunded", "trial");
	await usage(30, used);
	await refuse(30);
	const spool = join(directory, "recording-work");
	for (let i = 0; i < 100 && (await readdir(spool)).length; i++)
		await delay(50);
	assert.deepEqual(await readdir(spool), []);
	console.log(
		"PASS local billing on loopback, 30/90 minute caps, cancellation, refund and cleanup",
		{ seconds, recognition: full ? "completed" : "canceled", elapsedMs },
	);
} finally {
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
