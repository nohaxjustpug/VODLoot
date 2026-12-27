import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";

// This original spoken story exercises recognition without any customer recordings.
const story =
	"Our little workshop opens every Saturday. One morning I brought a clock that ran seven minutes slow. I thought it needed a new spring. Instead we found a paper label stuck behind the dial. When we pulled the label out, the minute hand finally moved freely. We hung the clock beside the door so everyone could see the time.";
const dir = await mkdtemp(join(tmpdir(), "firstcut-recording-test-"));
let server;
let browser;
try {
	const audio = join(dir, "clock.wav");
	const video = join(dir, "clock.mp4");
	const speech = join(dir, "clock.aiff");
	execFileSync("/usr/bin/say", [
		"-v",
		"Samantha",
		"-r",
		"150",
		"-o",
		speech,
		story,
	]);
	execFileSync("/usr/bin/afconvert", [
		"-f",
		"WAVE",
		"-d",
		"LEI16@16000",
		"-c",
		"1",
		speech,
		audio,
	]);
	execFileSync(
		"swift",
		["-suppress-warnings", "tests/fixtures/make-video.swift", audio, video],
		{ timeout: 180000 },
	);
	const audioInfo = execFileSync("/usr/bin/afinfo", [audio], {
		encoding: "utf8",
	});
	const durationMs = Math.round(
		Number(/estimated duration:\s*([0-9.]+)/.exec(audioInfo)?.[1]) * 1000,
	);
	assert.ok(durationMs >= 15000);
	server = await preview({
		preview: { host: "127.0.0.1", port: 0 },
		logLevel: "error",
	});
	const base = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	for (const recording of [audio, video]) {
		const context = await browser.newContext();
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		const requests = [];
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("request", (r) => requests.push(r.url()));
		await page.goto(base);
		await page
			.getByRole("button", { name: "Import recording", exact: true })
			.click();
		const dialog = page.getByRole("dialog");
		await dialog.getByLabel("Recording file").setInputFiles(recording);
		assert.equal(await dialog.getByLabel("Project name").inputValue(), "clock");
		const submit = dialog.getByRole("button", {
			name: "Transcribe and analyze",
		});
		await submit.click();
		assert.equal(
			requests.filter((u) => u.endsWith("/api/transcribe")).length,
			0,
		);
		await dialog.getByRole("checkbox").check();
		const pending = page.waitForResponse(
			(r) => r.url() === `${base}/api/transcribe`,
			{ timeout: 120000 },
		);
		await submit.click();
		const response = await pending;
		if (!response.ok()) {
			await page.locator("#formerror").filter({ hasText: /./ }).waitFor();
			assert.fail(await page.locator("#formerror").innerText());
		}
		await page
			.getByRole("button", { name: "View context", exact: true })
			.first()
			.click();
		await dialog
			.getByRole("heading", { name: "Automatic transcript" })
			.waitFor();
		await page.keyboard.press("Escape");
		await page
			.getByRole("button", { name: "Save to Vault", exact: true })
			.first()
			.click();
		await page.getByRole("link", { name: "Vault", exact: true }).click();
		const download = page.waitForEvent("download");
		await page.getByRole("button", { name: "Export JSON" }).click();
		const rows = JSON.parse(
			await readFile(await (await download).path(), "utf8"),
		);
		assert.equal(rows.length, 1);
		assert.equal(rows[0].transcript_origin, "whisper-local");
		assert.equal(rows[0].sample, false);
		assert.match(rows[0].context, /clock/i);
		assert.match(rows[0].context, /workshop/i);
		assert.ok(
			rows[0].start_ms >= 0 &&
				rows[0].end_ms <= durationMs + 50 &&
				rows[0].end_ms > rows[0].start_ms,
		);
		assert.equal(
			requests.filter((u) => /^https?:/.test(u) && new URL(u).origin !== base)
				.length,
			0,
		);
		assert.deepEqual(errors, []);
		console.log(
			`PASS real ${recording.split(".").at(-1).toUpperCase()} → local Whisper → Radar → Vault → JSON`,
		);
		await context.close();
	}
} finally {
	await browser?.close();
	await server?.close();
	await rm(dir, { recursive: true, force: true });
}
