import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { BufferSource, Input, MP4 } from "mediabunny";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { createAccounts } from "../server/accounts.ts";
import { queueMetrics } from "../server/queue-store.ts";
import { testTls } from "./test-tls.mjs";

const root = await mkdtemp(join(tmpdir(), "firstcut-queue-drill-"));
const directory = join(root, "private");
const video = "examples/clock-workshop.mp4";
const fixture = await readFile(video);
// The optional boundary drill repeats the original workshop, with one static frame.
// This exercises a real 30-minute audio timeline without a customer recording.
async function longVideo() {
	const sample = join(root, "sample.wav");
	execFileSync("/usr/bin/afconvert", [
		"-f",
		"WAVE",
		"-d",
		"LEI16@16000",
		"-c",
		"1",
		video,
		sample,
	]);
	const wav = await readFile(sample);
	const data = wav.indexOf("data");
	assert.ok(data > 0);
	const speech = wav.subarray(data + 8, data + 8 + wav.readUInt32LE(data + 4));
	const bytes = 1800 * 16000 * 2;
	const timeline = Buffer.alloc(data + 8 + bytes);
	wav.copy(timeline, 0, 0, data + 8);
	timeline.writeUInt32LE(timeline.length - 8, 4);
	timeline.writeUInt32LE(bytes, data + 4);
	timeline.fill(speech, data + 8);
	const source = join(root, "long.wav");
	const target = join(root, "long.mp4");
	await writeFile(source, timeline);
	execFileSync(
		"swift",
		["-suppress-warnings", "tests/fixtures/make-video.swift", source, target],
		{ timeout: 180000 },
	);
	return target;
}
const queue = "/api/transcribe/queue";
const errors = [];
let browser, server, operator;

try {
	const { cert, key, pin } = testTls(root);
	setDefaultCACertificates([
		...getCACertificates(),
		await readFile(cert, "utf8"),
	]);
	process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
	process.env.FIRSTCUT_ACCOUNT_DIR = directory;
	process.env.FIRSTCUT_TLS_CERT = cert;
	process.env.FIRSTCUT_TLS_KEY = key;
	server = await preview({
		preview: { host: "127.0.0.1", port: 0 },
		logLevel: "error",
	});
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	operator = createAccounts(directory);
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});

	async function register(name) {
		const context = await browser.newContext();
		context.setDefaultTimeout(15000);
		context.on("page", (page) =>
			page.on("pageerror", (error) => errors.push(error.message)),
		);
		const page = await context.newPage();
		const email = `${name}@example.invalid`;
		await page.goto(`${base}/#register`);
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page
			.getByLabel("Password", { exact: true })
			.fill("Queue drill disposable password 1!");
		await page
			.getByLabel("Invitation code")
			.fill(operator.issueCode("invite", email));
		await page
			.getByRole("button", { name: "Create account", exact: true })
			.click();
		await page.getByRole("heading", { name: "Radar", exact: true }).waitFor();
		const id = await page.evaluate(
			async () =>
				(await (await fetch("/api/account/session")).json()).account.id,
		);
		const cookie = (await context.cookies()).find(
			(c) => c.name === "firstcut_session",
		);
		assert.ok(cookie?.secure);
		const request = (path, options = {}) =>
			fetch(base + path, {
				...options,
				signal: AbortSignal.timeout(15000),
				headers: {
					Origin: base,
					Cookie: `${cookie.name}=${cookie.value}`,
					"X-Firstcut-Account": id,
					...options.headers,
				},
			});
		async function get(path) {
			const response = await request(path);
			assert.equal(response.status, 200, path);
			return response.json();
		}
		function post(job) {
			return request("/api/transcribe", {
				method: "POST",
				body: fixture,
				headers: {
					"Content-Type": "application/octet-stream",
					"X-Firstcut-Queue": "1",
					"X-Firstcut-Rights": "confirmed",
					"X-Firstcut-Format": "mp4",
					"X-Firstcut-Job": job,
					"X-Firstcut-Project": encodeURIComponent(`${name} workshop`),
				},
			});
		}
		async function submit() {
			const id = randomUUID();
			const response = await post(id);
			assert.equal(response.status, 202);
			assert.equal((await response.json()).id, id);
			return id;
		}
		return {
			context,
			page,
			request,
			get,
			post,
			submit,
			jobs: async () => (await get(queue)).jobs,
			cancel: (id) => request(`${queue}?job=${id}`, { method: "DELETE" }),
		};
	}

	const a = await register("queue-alpha");
	const b = await register("queue-bravo");
	assert.equal(
		(await fetch(base + queue, { headers: { Origin: base } })).status,
		401,
	);

	// Submit through two independent signed-in sessions without waiting for recognition.
	const start = performance.now();
	const [first, second] = await Promise.all([a.submit(), b.submit()]);
	const [third, fourth] = await Promise.all([a.submit(), b.submit()]);
	const canceled = await a.submit();
	const waiting = (await a.jobs()).find((job) => job.id === canceled);
	assert.equal(waiting?.state, "queued");
	assert.ok(waiting.position >= 1);
	assert.ok(waiting.waitSeconds === null || waiting.waitSeconds >= 0);
	assert.ok([403, 404].includes((await b.cancel(canceled)).status));
	assert.ok((await a.cancel(canceled)).ok);
	assert.equal((await a.post(first)).status, 409);
	assert.equal((await b.post(second)).status, 409);
	const starts = [first, third, second, fourth];
	let peak = 0,
		peakSpeech = 0;
	const requestTimes = [];
	const completed = new Map();
	while (completed.size < starts.length) {
		assert.ok(performance.now() - start < 120000, "queue failed to drain");
		const before = performance.now();
		const [left, right] = await Promise.all([a.jobs(), b.jobs()]);
		requestTimes.push(performance.now() - before);
		assert.ok(left.every((job) => [first, third, canceled].includes(job.id)));
		assert.ok(right.every((job) => [second, fourth].includes(job.id)));
		const jobs = [...left, ...right];
		const running = jobs.filter((job) => job.state === "running");
		assert.ok(running.length <= 2);
		peak = Math.max(peak, running.length);
		peakSpeech = Math.max(
			peakSpeech,
			running.filter((job) => job.stage === "transcribing").length,
		);
		for (const job of jobs) {
			if (job.id === canceled) continue;
			assert.ok(
				job.percent === null || (job.percent >= 0 && job.percent <= 100),
			);
			assert.ok(
				["queued", "running", "succeeded"].includes(job.state),
				job.error ?? job.state,
			);
			if (job.state === "succeeded" && !completed.has(job.id))
				completed.set(job.id, Math.round(performance.now() - start));
		}
		if (completed.size < starts.length) await delay(50);
	}
	assert.equal(peak, 2);
	assert.equal(peakSpeech, 2);
	assert.equal(
		(await a.jobs()).find((job) => job.id === canceled)?.state,
		"canceled",
	);
	assert.equal((await a.post(first)).status, 409);
	assert.ok(
		[403, 404].includes(
			(await b.request(`/api/account/projects/${first}`)).status,
		),
	);
	for (const user of [a, b]) {
		const { usage } = await user.get("/api/account/session");
		assert.equal(usage.projects, 2);
		assert.equal(usage.usedSeconds, 40);
		const { projects } = await user.get("/api/account/projects");
		for (const {
			record: { project },
		} of projects) {
			assert.equal(project.status, "succeeded");
			assert.ok(project.moments.length > 0);
		}
	}
	const metricsDb = new DatabaseSync(join(directory, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		const stats = queueMetrics(metricsDb);
		assert.equal(stats.samples, 4);
		assert.ok(stats.timeMs > 0 && stats.waitMs > 0 && stats.msPerSecond > 0);
		assert.equal(stats.processing + stats.waiting, 0);
	} finally {
		metricsDb.close();
	}
	requestTimes.sort((a, b) => a - b);
	console.log(
		"PASS two-account queue with original 20 s fixtures",
		JSON.stringify({
			peakRunning: peak,
			peakTranscribing: peakSpeech,
			observedCompletionMs: [...completed.values()],
			pairedQueueReads: requestTimes.length,
			medianPairMs: Number(
				requestTimes[Math.floor(requestTimes.length / 2)].toFixed(1),
			),
			maxPairMs: Number(requestTimes.at(-1).toFixed(1)),
		}),
	);

	// UI handoff: close the only tab in a fresh session immediately after acceptance.
	// A separate process is not required for the test harness to retain the session cookie.
	const long = process.env.FIRSTCUT_TEST_LONG === "1";
	const browserSource = long ? await longVideo() : video;
	const sourceBytes = (await stat(browserSource)).size;
	const c = await register("queue-charlie");
	const page = c.page;
	await page
		.getByRole("button", { name: "Import recording", exact: true })
		.click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Recording file").setInputFiles(browserSource);
	await dialog.getByRole("checkbox").check();
	const response = page.waitForResponse(
		(r) =>
			r.url() === `${base}/api/transcribe` && r.request().method() === "POST",
	);
	const uploadStart = performance.now();
	await dialog.getByRole("button", { name: "Transcribe and analyze" }).click();
	const accepted = await response;
	assert.equal(accepted.status(), 202);
	const headers = await accepted.request().allHeaders();
	assert.equal(headers["x-firstcut-queue"], "1");
	assert.equal(headers["x-firstcut-format"], "m4a");
	const uploaded = Number(headers["content-length"]);
	assert.ok(
		uploaded > 0 && (long || uploaded < sourceBytes),
		`Browser uploaded ${uploaded} / ${sourceBytes} bytes`,
	);
	// A single static picture can cost fewer bytes than an M4A container's extra metadata.
	const { id } = await accepted.json();
	await page.close();
	const closedAt = Math.round(performance.now() - uploadStart);
	const work = join(directory, "recording-work");
	const pending = (await readdir(work)).filter((name) =>
		name.startsWith("pending-"),
	);
	assert.equal(pending.length, 1);
	const body = await readFile(join(work, pending[0]));
	assert.equal(body?.length, uploaded);
	const media = new Input({ source: new BufferSource(body), formats: [MP4] });
	try {
		assert.equal((await media.getTracks()).length, 1);
		assert.equal(await (await media.getPrimaryAudioTrack()).getCodec(), "aac");
		if (long) assert.equal(await media.computeDuration(), 1800);
	} finally {
		media.dispose();
	}
	let state;
	const percentages = new Set();
	do {
		state = (await c.jobs()).find((job) => job.id === id);
		assert.ok(
			state && ["queued", "running", "succeeded"].includes(state.state),
			state?.error,
		);
		assert.ok(
			performance.now() - uploadStart < (long ? 1200000 : 120000),
			"detached job failed to finish",
		);
		if (state.stage === "transcribing" && state.percent !== null)
			percentages.add(state.percent);
		if (state.state !== "succeeded") await delay(long ? 400 : 50);
	} while (state.state !== "succeeded");
	const readyAt = Math.round(performance.now() - uploadStart);
	const { record } = await c.get(`/api/account/projects/${id}`);
	assert.equal(record.project.status, "succeeded");
	assert.match(record.project.text, /workshop|clock/i);
	if (long) {
		assert.equal((await c.get("/api/account/session")).usage.usedSeconds, 1800);
		assert.ok(percentages.size > 1);
		console.log(
			"PASS 30-minute speech boundary",
			percentages.size,
			"distinct progress readings",
		);
	}
	const reopened = await c.context.newPage();
	await reopened.goto(`${base}/#radar`);
	await reopened
		.getByRole("button", { name: "Edit clip", exact: true })
		.first()
		.waitFor();
	assert.equal(await reopened.getByLabel("Source project").inputValue(), id);
	await reopened
		.getByRole("button", { name: "Save to Vault", exact: true })
		.first()
		.click();
	await reopened
		.getByRole("button", { name: "Saved to Vault", exact: true })
		.first()
		.waitFor();
	if (long) {
		// Use the same fixture for a second job and cancel from a narrow screen.
		await reopened.setViewportSize({ width: 320, height: 720 });
		await reopened
			.getByRole("button", { name: "Import recording", exact: true })
			.click();
		const next = reopened.getByRole("dialog");
		await next.getByLabel("Recording file").setInputFiles(browserSource);
		await next.getByRole("checkbox").check();
		await next.getByRole("button", { name: "Transcribe and analyze" }).click();
		const meter = reopened.locator("#recording-queue progress");
		await meter.waitFor();
		await reopened.getByRole("link", { name: "Vault", exact: true }).click();
		await reopened.getByRole("link", { name: /Recording queue/ }).click();
		await reopened
			.locator("#recording-queue progress[value]")
			.waitFor({ timeout: 60000 });
		assert.ok(
			await reopened.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
		await reopened
			.locator("#recording-queue")
			.getByRole("button", { name: "Cancel", exact: true })
			.click();
		await reopened
			.locator("#recording-queue")
			.getByText("Canceled", { exact: true })
			.waitFor();
		assert.equal((await c.get("/api/account/session")).usage.usedSeconds, 1800);
		console.log("PASS 320px progress, navigation, cancellation and usage");
	}
	assert.deepEqual(errors, []);
	console.log(
		"PASS browser extraction, closed tab, reopened Radar and Vault",
		JSON.stringify({
			sourceBytes,
			audioBytes: uploaded,
			closedAtMs: closedAt,
			observedReadyMs: readyAt,
		}),
	);
} finally {
	await browser?.close();
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
