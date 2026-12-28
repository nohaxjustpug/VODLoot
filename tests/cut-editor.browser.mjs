import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

// Original six-second H.264/AAC test card: red/320 Hz, green/530 Hz, blue/790 Hz.
// A white stripe travels across each color. Select blue first, then red, excluding green.
const fixture = fileURLToPath(
	new URL("./fixtures/moving-signals.mp4", import.meta.url),
);
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><title>VODLoot editor fixture</title><script type="module">
import { clearRecordings, openCutEditor } from "/src/cut-editor.ts";
let draft = null;
function open() {
    clearRecordings();
    openCutEditor({id:"test",name:"Moving signals"},{title:"Red",start_ms:250,end_ms:1250},{
        draft,
        save: async value => { draft = structuredClone(value); }
    });
}
document.querySelector("button").onclick = open;
</script><button>Open fixture</button>`;
const server = await createServer({
	configFile: false,
	logLevel: "error",
	server: { host: "127.0.0.1", port: 0 },
	plugins: [
		{
			name: "fixture",
			configureServer(server) {
				server.middlewares.use("/editor-fixture", (_request, response) => {
					response.setHeader("Content-Type", "text/html");
					response.end(html);
				});
			},
		},
	],
});

// Decode the actual download in a new media element and a separate audio decoder.
async function inspect(page, download, expected) {
	const encoded = (await readFile(await download.path())).toString("base64");
	return page.evaluate(
		async ({ encoded, expected }) => {
			const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
			const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
			const video = document.createElement("video");
			const audio = new AudioContext();
			try {
				const loaded = new Promise((resolve, reject) => {
					video.onloadedmetadata = resolve;
					video.onerror = () =>
						reject(new Error("Cannot decode exported video"));
				});
				video.src = url;
				await loaded;
				const canvas = document.createElement("canvas");
				canvas.width = video.videoWidth;
				canvas.height = video.videoHeight;
				const context = canvas.getContext("2d", { willReadFrequently: true });
				const sound = await audio.decodeAudioData(bytes.buffer);
				const pixels = [],
					tones = [],
					stripes = [];
				for (const time of expected) {
					const moved = new Promise((resolve) => {
						video.onseeked = resolve;
					});
					video.currentTime = time;
					await moved;
					context.drawImage(video, 0, 0);
					const rgb = context.getImageData(5, 5, 1, 1).data;
					pixels.push([...rgb].slice(0, 3));
					const line = context.getImageData(0, 48, canvas.width, 1).data;
					let stripe = -1;
					for (let x = 0; x < canvas.width; x++) {
						if (Math.min(...line.slice(4 * x, 4 * x + 3)) > 175) {
							stripe = x;
							break;
						}
					}
					stripes.push(stripe);
					// Use a short, DC-independent rising zero-crossing count for the pure test tone.
					const channel = sound.getChannelData(0);
					const start = Math.floor(time * sound.sampleRate);
					const samples = Math.floor(0.1 * sound.sampleRate);
					let crossings = 0,
						energy = 0;
					for (let i = start + 1; i < start + samples; i++) {
						if (channel[i - 1] <= 0 && channel[i] > 0) crossings++;
						energy += channel[i] ** 2;
					}
					if (energy / samples < 0.0001)
						throw new Error("Silent exported audio");
					tones.push((crossings * sound.sampleRate) / samples);
				}
				return {
					width: video.videoWidth,
					height: video.videoHeight,
					duration: sound.duration,
					pixels,
					tones,
					stripes,
				};
			} finally {
				video.removeAttribute("src");
				video.load();
				URL.revokeObjectURL(url);
				await audio.close();
			}
		},
		{ encoded, expected },
	);
}

// Observe even the short setup/finalization phases without delaying the real encoder.
async function observeProgress(dialog) {
	return dialog.evaluateHandle((editor) => {
		const bar = editor.querySelector(
			'progress[aria-label="MP4 export progress"]',
		);
		const video = editor.querySelector("video");
		const samples = [];
		let previous = "";
		const observer = new MutationObserver(() => {
			if (!bar?.checkVisibility()) return;
			const status = editor.innerText;
			const stage =
				status.match(
					/Preparing MP4|Finalizing MP4|Exporting cut \d+ of \d+/i,
				)?.[0] ?? "";
			const percent = bar.hasAttribute("value")
				? Math.round(bar.position * 100)
				: null;
			const key = JSON.stringify([stage, percent]);
			if (key === previous) return;
			previous = key;
			samples.push({
				stage,
				percent,
				sourceTime: video.currentTime,
				visiblePercent: status.match(/(?:^|\s)(\d+)%/)?.[1],
				animation: getComputedStyle(bar).animationName,
			});
		});
		observer.observe(editor, {
			childList: true,
			attributes: true,
			subtree: true,
		});
		return {
			finish() {
				observer.disconnect();
				return samples;
			},
		};
	});
}

function checkProgress(samples, sequence) {
	for (const stage of ["Preparing MP4", "Finalizing MP4"]) {
		assert.ok(
			samples.some((s) => s.stage === stage && s.percent === null),
			stage,
		);
	}
	assert.ok(
		samples.every((s) => s.animation === "none"),
		"reduced-motion mode leaves the progress indicator static between updates",
	);
	const measured = samples.filter((s) => s.percent !== null);
	assert.ok(
		measured.every((s) => Math.abs(Number(s.visiblePercent) - s.percent) <= 1),
		"visible percentages match the accessible progressbar",
	);
	for (let i = 1; i < measured.length; i++) {
		assert.ok(
			measured[i].percent >= measured[i - 1].percent,
			"overall progress moved backwards",
		);
	}
	// Unequal durations and reversed source positions distinguish measured work
	// from either a percentage of the original source or an equal share per cut.
	const cuts = sequence
		? [
				[4.25, 5.75],
				[0.25, 1.25],
			]
		: [[4.25, 5.75]];
	let completed = 0;
	const total = cuts.reduce((sum, [start, end]) => sum + end - start, 0);
	for (const [index, [start, end]] of cuts.entries()) {
		const midCut = measured.filter(
			(s) =>
				s.stage === `Exporting cut ${index + 1} of ${cuts.length}` &&
				s.sourceTime > start + 0.12 &&
				s.sourceTime < end - 0.12,
		);
		assert.ok(
			midCut.length >= 2,
			`missing intermediate progress in cut ${index + 1}`,
		);
		for (const s of midCut) {
			const expected = (100 * (completed + s.sourceTime - start)) / total;
			assert.ok(
				Math.abs(s.percent - expected) < 5,
				`displayed ${s.percent}%, expected ${expected.toFixed(1)}% at ${s.sourceTime.toFixed(3)}s`,
			);
		}
		completed += end - start;
	}
}

let browser;
try {
	await server.listen();
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const page = await browser.newPage({
		viewport: { width: 390, height: 844 },
		reducedMotion: "reduce",
	});
	page.setDefaultTimeout(15000);
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	await page.goto(
		new URL("/editor-fixture", server.resolvedUrls.local[0]).href,
	);
	await page.getByRole("button", { name: "Open fixture" }).click();
	const dialog = page.getByRole("dialog", { name: "Cut editor" });
	const progress = dialog.getByRole("progressbar", {
		name: "MP4 export progress",
	});
	const downloads = [];
	page.on("download", (file) => downloads.push(file.suggestedFilename()));
	const source = dialog.getByLabel("Attach authorized source video");
	const button = (name) => dialog.getByRole("button", { name, exact: true });
	// A user can correct an accidental file choice before saving their first cut.
	await source.setInputFiles(
		fileURLToPath(new URL("../examples/clock-workshop.mp4", import.meta.url)),
	);
	await dialog.getByText(/clock-workshop.mp4 ·/).waitFor();
	await source.setInputFiles(fixture);
	await button("Add to sequence").click();
	await dialog.getByLabel("Cut title").fill("Blue");
	await dialog.getByLabel("Start (seconds)").fill("4.25");
	await dialog.getByLabel("End (seconds)").fill("5.75");
	await button("Add to sequence").click();
	await button("Move up").last().click();
	assert.match(await dialog.locator("li").first().innerText(), /1\. Blue/);
	await button("Play sequence").click();
	await dialog.getByText("Preview finished.").waitFor();
	assert.equal(await progress.isVisible(), false);
	await button("Export this clip").focus();
	await page.keyboard.press("Enter");
	await progress.waitFor();
	await page.waitForFunction(() => {
		const bar = document.querySelector(
			'progress[aria-label="MP4 export progress"]',
		);
		return bar?.position > 0.1 && bar.position < 0.95;
	});
	const cancel = button("Cancel export");
	assert.ok(
		await cancel.evaluate((el) => document.activeElement === el),
		"keyboard focus follows export to its cancel control",
	);
	await page.keyboard.press("Enter");
	await dialog.getByText("Export canceled.", { exact: true }).waitFor();
	assert.equal(await progress.isVisible(), false);
	assert.equal(await button("Export this clip").isEnabled(), true);
	assert.equal(downloads.length, 0);
	console.log(
		"PASS cancel after measured progress using keyboard at 390 px with reduced motion",
	);
	for (const [action, samples, colors, duration] of [
		["Export this clip", [0.35, 0.85], ["blue", "blue"], 1.5],
		[
			"Export sequence",
			[0.35, 0.85, 1.85, 2.15],
			["blue", "blue", "red", "red"],
			2.5,
		],
	]) {
		const trace = await observeProgress(dialog);
		const downloading = page.waitForEvent("download");
		await button(action).click();
		await progress.waitFor();
		assert.ok(
			await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
			"progress overflow on mobile",
		);
		const bounds = await progress.boundingBox();
		assert.ok(
			bounds &&
				bounds.x >= 0 &&
				bounds.x + bounds.width <= 390.5 &&
				bounds.y >= 0 &&
				bounds.y + bounds.height <= 844.5,
			"meter visible on the mobile screen",
		);
		if (process.env.FIRSTCUT_SCREENSHOTS === "1" && action === "Export sequence") {
			await page.waitForFunction(() => document.querySelector("progress")?.position > 0.2);
			await page.screenshot({ path: "evidence/export-progress.png" });
		}
		const download = await downloading;
		await dialog
			.getByText("MP4 download requested.", { exact: true })
			.waitFor();
		const observed = await trace.evaluate((t) => t.finish());
		await trace.dispose();
		checkProgress(observed, action === "Export sequence");
		assert.equal(await progress.isVisible(), false);
		const media = await inspect(page, download, samples);
		assert.deepEqual([media.width, media.height], [160, 96]);
		assert.ok(Math.abs(media.duration - duration) < 0.3, JSON.stringify(media));
		for (const [i, color] of colors.entries()) {
			const [r, g, b] = media.pixels[i];
			assert.ok(
				color === "blue"
					? b > 150 && g < 90 && r < 90
					: r > 150 && g < 90 && b < 90,
				JSON.stringify(media),
			);
			assert.ok(
				Math.abs(media.tones[i] - (color === "blue" ? 790 : 320)) < 25,
				JSON.stringify(media),
			);
			assert.ok(media.stripes[i] >= 0, JSON.stringify(media));
		}
		assert.notEqual(
			media.stripes[0],
			media.stripes[1],
			"moving picture in exported cut",
		);
		console.log(
			`PASS ${action}: ${media.width}×${media.height}; ${media.duration.toFixed(3)}s; ${colors.join("/")} pictures with moving stripe; ${media.tones.join("/")} Hz.`,
		);
	}
	assert.equal(
		downloads.length,
		2,
		"only the successful clip and sequence downloads were requested",
	);
	await button("Close editor").click();
	await page.getByRole("button", { name: "Open fixture" }).click();
	await dialog.getByText(/Reattach moving-signals/).waitFor();
	await source.setInputFiles(
		fileURLToPath(new URL("../examples/clock-workshop.mp4", import.meta.url)),
	);
	await dialog.getByText(/differs from the draft source/).waitFor();
	await source.setInputFiles(fixture);
	await button("Edit").first().click();
	await dialog.getByLabel("Start (seconds)").fill("4.5");
	await button("Save cut changes").click();
	assert.match(await dialog.locator("li").first().innerText(), /0:04.50/);
	await button("Remove").last().click();
	assert.equal(await dialog.locator("li").count(), 1);
	let lateDownloads = 0;
	page.on("download", () => {
		lateDownloads++;
	});
	await button("Export sequence").click();
	await dialog.getByText(/Exporting cut/).waitFor();
	await page.evaluate(async () => {
		(await import("/src/cut-editor.ts")).clearRecordings();
	});
	await dialog.waitFor({ state: "detached" });
	// Observe past the end of the canceled cut while the next user is active.
	await page.getByRole("button", { name: "Open fixture" }).click();
	await dialog.getByText(/Reattach moving-signals/).waitFor();
	await page.waitForTimeout(1800);
	assert.equal(
		lateDownloads,
		0,
		"session cleanup suppresses in-flight media export",
	);
	assert.deepEqual(errors, []);
	console.log(
		"PASS source reattachment, trim, draft ordering, sequence playback, edit and remove.",
	);
} finally {
	await browser?.close();
	await server.close();
}
