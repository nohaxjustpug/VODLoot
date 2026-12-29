// Original synthetic media only. Browser preparation can run independently;
// the complete run requires an approved encrypted rehearsal workspace.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { testTls } from "./test-tls.mjs";

const seconds = 90 * 60;
const maxBytes = 44 + seconds * 32000;
const prepOnly = process.env.FIRSTCUT_PREP_ONLY === "1";
const slowMbps = Number(process.env.FIRSTCUT_UPLOAD_MBPS ?? 5);
assert.ok(Number.isFinite(slowMbps) && slowMbps > 0);
const root = await mkdtemp(join(tmpdir(), "firstcut-starter-browser-"));
const directory = join(root, "private");
const recording = join(root, "workshop-90m.mp4");
let host, browser, operator;
try {
	if (!prepOnly) assertEncryptedVolume(root);
	// Use the project's own original spoken fixture, repeating its speech.
	// A low-resolution, 1 fps slate avoids unrelated heavy video encoding.
	execFileSync(
		"ffmpeg",
		[
			"-hide_banner",
			"-loglevel",
			"error",
			"-f",
			"lavfi",
			"-i",
			"color=c=black:s=160x90:r=1",
			"-stream_loop",
			"-1",
			"-i",
			"examples/clock-workshop.mp4",
			"-map",
			"0:v",
			"-map",
			"1:a",
			"-t",
			String(seconds),
			"-c:v",
			"libx264",
			"-pix_fmt",
			"yuv420p",
			"-preset",
			"ultrafast",
			"-c:a",
			"aac",
			"-ar",
			"16000",
			"-ac",
			"1",
			"-b:a",
			"32k",
			"-movflags",
			"+faststart",
			recording,
		],
		{ timeout: 300000 },
	);
	const duration = Number(
		execFileSync(
			"ffprobe",
			[
				"-v",
				"error",
				"-show_entries",
				"format=duration",
				"-of",
				"csv=p=0",
				recording,
			],
			{ encoding: "utf8" },
		),
	);
	assert.equal(duration, seconds);
	console.log("90-minute original synthetic MP4 generated", { duration });
	let base, certPin;
	if (prepOnly) {
		host = await createServer({
			server: { host: "127.0.0.1", port: 0 },
			logLevel: "error",
		});
		await host.listen();
		base = `http://127.0.0.1:${host.httpServer.address().port}`;
	} else {
		const { cert, key, pin } = testTls(root);
		certPin = pin;
		Object.assign(process.env, {
			FIRSTCUT_ACCOUNT_DIR: directory,
			FIRSTCUT_TLS_CERT: cert,
			FIRSTCUT_TLS_KEY: key,
			FIRSTCUT_BILLING: "local",
		});
		// Do not weaken encrypted-volume, disk or speech-tool preflight.
		host = await startHost(44175, undefined, "portable");
		operator = createAccounts(directory);
		base = "https://127.0.0.1:44175";
	}
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: certPin ? [`--ignore-certificate-errors-spki-list=${certPin}`] : [],
	});
	const page = await browser.newPage();
	page.setDefaultTimeout(20000);
	const button = (name) => page.getByRole("button", { name, exact: true });
	await page.goto(base);
	if (prepOnly) {
		await page.evaluate(() => {
			const input = document.createElement("input");
			input.type = "file";
			input.id = "qa-source";
			document.body.append(input);
		});
		await page.locator("#qa-source").setInputFiles(recording);
		const measured = await page.evaluate(async () => {
			const { prepareSpeech } = await import("/src/prepare-speech.ts");
			const file = document.querySelector("#qa-source").files[0];
			const started = performance.now();
			let progress = 0;
			const wav = await prepareSpeech(
				file,
				new AbortController().signal,
				(p) => {
					progress = p;
				},
				90,
			);
			const header = new DataView(await wav.slice(0, 44).arrayBuffer());
			return {
				ms: Math.round(performance.now() - started),
				bytes: wav.size,
				progress,
				channels: header.getUint16(22, true),
				rate: header.getUint32(24, true),
				bits: header.getUint16(34, true),
			};
		});
		assert.equal(measured.bytes, maxBytes);
		assert.equal(measured.channels, 1);
		assert.equal(measured.rate, 16000);
		assert.equal(measured.bits, 16);
		assert.equal(measured.progress, 100);
		console.log(
			"PASS browser preparation ONLY; no upload, queue, recognition or billing tested",
			measured,
		);
	} else {
		assert.equal(
			await page.evaluate(async () => (await fetch("/api/workspace-mode")).ok),
			true,
		);
		await button("Create account").click();
		const email = "starter-browser@example.invalid";
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page
			.getByLabel("Invitation code")
			.fill(operator.issueCode("invite", email));
		await page
			.getByLabel("Password", { exact: true })
			.fill("Disposable QA only 981!");
		await button("Create account").click();
		await page.getByRole("heading", { name: "Radar", exact: true }).waitFor();
		await page.getByRole("link", { name: "VODLoot Radar", exact: true }).waitFor();
		const session = () =>
			page.evaluate(
				async () => await (await fetch("/api/account/session")).json(),
			);
		const initialSession = await session();
		const owner = initialSession.account.id;
		assert.equal(initialSession.usage.maxSeconds, 7200);
		assert.equal(initialSession.usage.maxRecordingMinutes, 30);
		const read = (path) =>
			page.evaluate(
				async ({ path, owner }) =>
					await (
						await fetch(path, { headers: { "X-Firstcut-Account": owner } })
					).json(),
				{ path, owner },
			);
		await page.goto(`${base}/#plans`);
		await page.getByText("Local simulation · No payment form or charge.").waitFor();
		const starterCard = page.locator("section.starter-plan");
		await starterCard.getByRole("button", { name: "Simulate upgrade", exact: true }).click();
		await button("Confirm test payment").click();
		await page.getByRole("heading", { name: "Choose a plan" }).waitFor();
		await starterCard.getByText("Current plan", { exact: true }).waitFor();
		await page.goto(`${base}/#settings`);
		await page
			.locator("#account-usage")
			.filter({ hasText: "90 minutes per recording" })
			.waitFor();
		const { usage: starterUsage } = await session();
		assert.equal(starterUsage.maxSeconds, 36000);
		assert.equal(starterUsage.maxRecordingMinutes, 90);
		const billing = await read("/api/account/billing");
		assert.equal(billing.mode, "local");
		assert.equal(billing.plan, "starter");
		assert.equal(billing.status, "active");
		await page.getByRole("link", { name: "Radar", exact: true }).click();
		const dialog = page.getByRole("dialog");
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Network.enable");
		const throttle = (mbps) =>
			cdp.send("Network.emulateNetworkConditions", {
				offline: false,
				latency: 100,
				downloadThroughput: 10_000_000,
				uploadThroughput: (mbps * 1_000_000) / 8,
			});
		const isUpload = (r) =>
			r.url() === `${base}/api/transcribe` && r.method() === "POST";
		async function submit() {
			await button("Import recording").click();
			await dialog.getByLabel("Recording file").setInputFiles(recording);
			await dialog.getByRole("checkbox").check();
			const pending = page.waitForRequest(isUpload, { timeout: 600000 });
			const started = Date.now();
			await dialog
				.getByRole("button", { name: "Transcribe and analyze" })
				.click();
			const request = await pending;
			assert.equal(request.headers()["x-firstcut-format"], "wav");
			const id = request.headers()["x-firstcut-job"];
			assert.ok(id);
			console.log("Browser prepared PCM", { ms: Date.now() - started, id });
			return { id, request };
		}
		// Interrupt during a throttled upload, before 172.8 MB can be sent.
		await throttle(5);
		const stopped = await submit();
		await delay(1500);
		await cdp.send("Network.emulateNetworkConditions", {
			offline: true,
			latency: 0,
			downloadThroughput: 0,
			uploadThroughput: 0,
		});
		await dialog
			.locator("#formerror")
			.filter({
				hasText: /Connection lost|transcription service is unavailable/i,
			})
			.waitFor();
		await throttle(5);
		await page.keyboard.press("Escape");
		await dialog.waitFor({ state: "hidden" });
		const spool = join(directory, "recording-work");
		for (
			let i = 0;
			i < 200 &&
			(
				await readdir(spool).catch((err) => {
					if (err.code === "ENOENT") return [];
					throw err;
				})
			).length;
			i++
		)
			await delay(100);
		assert.deepEqual(
			await readdir(spool).catch((err) => {
				if (err.code === "ENOENT") return [];
				throw err;
			}),
			[],
		);
		assert.equal((await session()).usage.usedSeconds, 0);
		assert.ok(
			!(await read("/api/transcribe/queue")).jobs.some(
				(job) =>
					job.id === stopped.id &&
					["queued", "running", "succeeded"].includes(job.state),
			),
		);
		console.log("PASS interrupted upload cleanup and zero usage");
		await throttle(slowMbps);
		const progressSamples = [];
		page.on("response", async (r) => {
			if (new URL(r.url()).pathname !== "/api/transcribe/progress" || !r.ok()) return;
			const time = performance.now();
			try {
				const progress = await r.json();
				if (progress.stage === "uploading" && Number.isFinite(progress.percent)) {
					progressSamples.push({ time, percent: progress.percent, id: new URL(r.url()).searchParams.get("job") });
				}
			} catch {
				// A progress response may disappear when the upload finishes.
			}
		});
		const accepted = page.waitForResponse((r) => isUpload(r.request()), {
			timeout: 900000,
		});
		const resumed = await submit();
		const uploadStart = performance.now();
		const response = await accepted;
		assert.equal(
			response.status(),
			202,
			"Slow upload not admitted; measure failure and investigate before claiming support",
		);
		assert.equal((await response.json()).id, resumed.id);
		const admissionMs = performance.now() - uploadStart;
		const headers = await resumed.request.allHeaders();
		const declaredBytes = Number(headers["content-length"]);
		assert.equal(declaredBytes, maxBytes, "Cannot verify upload rate without exact payload size");
		const samples = progressSamples
			.filter((sample) => sample.id === resumed.id && sample.percent > 0 && sample.percent < 100)
			.sort((a, b) => a.time - b.time);
		const first = samples[0];
		const last = samples.at(-1);
		assert.ok(first && last && last.percent - first.percent >= 30 && last.time > first.time,
			"Upload accepted but rate cannot be verified: insufficient server byte-progress samples");
		const measuredMbps = declaredBytes * (last.percent - first.percent) / 100 * 8 / ((last.time - first.time) / 1000) / 1_000_000;
		const admissionMbps = declaredBytes * 8 / (admissionMs / 1000) / 1_000_000;
		console.log("Upload admitted and rate measured", {
			configuredMbps: slowMbps, measuredMbps, admissionMbps, admissionMs,
			firstPercent: first.percent, lastPercent: last.percent,
		});
		assert.ok(measuredMbps <= slowMbps * 1.25,
			"Effective upload rate exceeded configured throttle; slow-network test is not valid");
		assert.ok(measuredMbps >= slowMbps * 0.5,
			"Effective upload rate fell below configured scenario; investigate actual connection");
		await dialog.waitFor({ state: "hidden" });
		let prior;
		const queuedAt = Date.now();
		for (;;) {
			const job = (await read("/api/transcribe/queue")).jobs.find(
				(j) => j.id === resumed.id,
			);
			assert.ok(job, "Admitted recording missing from queue");
			if (job.stage !== prior)
				console.log("Queue stage", {
					stage: job.stage,
					ms: Date.now() - queuedAt,
				});
			prior = job.stage;
			if (job.state === "succeeded") break;
			assert.ok(
				["queued", "running"].includes(job.state),
				job.error ?? job.state,
			);
			assert.ok(Date.now() - queuedAt < 3600000, "Recognition timeout");
			await delay(1000);
		}
		await button("Save to Vault").first().waitFor({ timeout: 60000 });
		await button("Save to Vault").first().click();
		await page.getByRole("link", { name: "Vault", exact: true }).click();
		const download = page.waitForEvent("download");
		await button("Export JSON").click();
		const rows = JSON.parse(
			await readFile(await (await download).path(), "utf8"),
		);
		assert.equal(rows.length, 1);
		assert.equal(rows[0].transcript_origin, "whisper-local");
		assert.ok(
			rows[0].end_ms > rows[0].start_ms && rows[0].end_ms <= seconds * 1000,
		);
		assert.equal((await session()).usage.usedSeconds, seconds);
		assert.equal((await read("/api/account/projects")).projects.length, 1);
		assert.deepEqual(await readdir(spool), []);
		console.log(
			"PASS MP4 → browser PCM → HTTPS queue → Whisper → Radar → Vault JSON; exactly one project and 5400 seconds used",
		);
	}
} finally {
	await browser?.close();
	operator?.close();
	await host?.close();
	await rm(root, { recursive: true, force: true });
}
