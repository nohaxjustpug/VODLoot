import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { ownerFootage } from "../desktop/owner-footage.mjs";
import { createBackgroundServer } from "../server/backgrounds.ts";

const { clips, folder: root } = ownerFootage();
const serveBackground = createBackgroundServer(clips);

// Original test card: red/320 Hz, green/530 Hz, blue/790 Hz, two seconds each.
// Use blue then red as the foreground, the full card as the independent loop.
const fixture = fileURLToPath(
	new URL("./fixtures/moving-signals.mp4", import.meta.url),
);
const html = `<!doctype html><title>Short export test</title><link rel="stylesheet" href="/style.css">
<button>Open fixture</button><script type="module">
import { openCutEditor } from "/src/cut-editor.ts";
document.querySelector("button").onclick = () => openCutEditor({
  id:"signals", name:"Signals", segments:[
    {id:"red",start_ms:250,end_ms:1350,text:"Red motion"},
    {id:"blue",start_ms:4250,end_ms:5650,text:"Blue signal"}
  ]
}, {title:"Blue",start_ms:4250,end_ms:5750}, {draft:null, save:async () => {}});
</script>`;
const server = await createServer({
	configFile: false,
	define: { __VODLOOT_OWNER_CLIPS__: JSON.stringify(clips) },
	publicDir: false,
	logLevel: "error",
	server: { host: "127.0.0.1", port: 0 },
	plugins: [
		{
			name: "short-fixture",
			configureServer(server) {
				// Use the same gated asset list and byte ranges as the packaged player.
				server.middlewares.use((request, response, next) => {
					if (request.url?.startsWith("/backgrounds/"))
						return serveBackground(root, request, response);
					next();
				});
				server.middlewares.use("/short-fixture", (_request, response) => {
					response.setHeader("Content-Type", "text/html");
					response.end(html);
				});
			},
		},
	],
});

// Inspect the encoded download, never the editor preview or its audio graph.
async function inspect(page, download, times, sequence) {
	const encoded = (await readFile(await download.path())).toString("base64");
	return page.evaluate(
		async ({ encoded, times, sequence }) => {
			const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
			const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
			const video = document.createElement("video");
			const audio = new AudioContext();
			try {
				const loaded = new Promise((resolve, reject) => {
					video.onloadedmetadata = resolve;
					video.onerror = () => reject(new Error("Cannot decode MP4"));
				});
				video.src = url;
				await loaded;
				const canvas = document.createElement("canvas");
				canvas.width = video.videoWidth;
				canvas.height = video.videoHeight;
				const ctx = canvas.getContext("2d", { willReadFrequently: true });
				const sound = await audio.decodeAudioData(bytes.buffer);
				const samples = [];
				const tile = document.createElement("canvas");
				tile.width = 96;
				tile.height = 60;
				const region = tile.getContext("2d", { willReadFrequently: true });
				let previous;
				for (const time of times) {
					const moved = new Promise((resolve, reject) => {
						video.onseeked = resolve;
						video.onerror = () => reject(new Error("Cannot seek exported MP4"));
					});
					video.currentTime = time;
					await moved;
					ctx.drawImage(video, 0, 0);
					// Average samples across a row ignore the test card's moving white stripe.
					const color = (y) => {
						const rgb = [0, 0, 0];
						const row = ctx.getImageData(0, y, canvas.width, 1).data;
						for (let i = 0; i < row.length; i += 4) {
							for (let j = 0; j < 3; j++) rgb[j] += row[i + j] / canvas.width;
						}
						const strongest = Math.max(...rgb);
						// Reject blank frames and neutral pixels, even when red wins a tie.
						return strongest - Math.min(...rgb) > 80
							? rgb.indexOf(strongest)
							: -1;
					};
					// Read the top of the centered caption over the controlled source
					// card. Leave a guard band above the colorful footage at y=960.
					const seam = ctx.getImageData(0, 902, 1080, 50).data;
					let accent = 0,
						x = 0;
					for (let i = 0; i < seam.length; i += 4) {
						const r = seam[i],
							g = seam[i + 1],
							b = seam[i + 2];
						const mint = r < 170 && g > 190 && b > 160;
						const lemon = r > 210 && g > 170 && b < 145;
						if (sequence ? mint : lemon) {
							accent++;
							x += (i / 4) % 1080;
						}
					}
					// Sample inside the bottom video, clear of the captions and the
					// credit strip. Ignore small compression differences on static pixels.
					region.drawImage(
						video,
						60,
						1090,
						960,
						600,
						0,
						0,
						tile.width,
						tile.height,
					);
					const pixels = region.getImageData(
						0,
						0,
						tile.width,
						tile.height,
					).data;
					let changed = 0;
					if (previous) {
						for (let i = 0; i < pixels.length; i += 4) {
							const delta =
								Math.abs(pixels[i] - previous[i]) +
								Math.abs(pixels[i + 1] - previous[i + 1]) +
								Math.abs(pixels[i + 2] - previous[i + 2]);
							if (delta > 54) changed++;
						}
					}
					previous = pixels;
					// Measure the three known tones over 100 ms. A mixed background
					// would introduce a substantial second component even at low volume.
					const strength = (hz) => {
						const channel = sound.getChannelData(0);
						const start = Math.round(time * sound.sampleRate);
						const length = Math.round(sound.sampleRate / 10);
						let real = 0,
							imaginary = 0;
						for (let i = 0; i < length; i++) {
							const phase = (2 * Math.PI * hz * i) / sound.sampleRate;
							real += channel[start + i] * Math.cos(phase);
							imaginary += channel[start + i] * Math.sin(phase);
						}
						return Math.hypot(real, imaginary) / length;
					};
					samples.push({
						upper: color(110),
						lower: color(1600),
						accent,
						highlightX: x / (accent || 1),
						motion: changed / (tile.width * tile.height),
						tones: [320, 530, 790].map(strength),
					});
				}
				return {
					width: canvas.width,
					height: canvas.height,
					duration: sound.duration,
					samples,
				};
			} finally {
				video.removeAttribute("src");
				video.load();
				URL.revokeObjectURL(url);
				await audio.close();
			}
		},
		{ encoded, times, sequence },
	);
}

function checkSource(sample, color) {
	assert.equal(sample.upper, color, "Unexpected source frame");
	const main = sample.tones[color];
	assert.ok(main > 0.01, "No audible foreground tone");
	for (const [i, level] of sample.tones.entries()) {
		if (i !== color)
			assert.ok(level < main / 10, "Unexpected audio mixed into export");
	}
}

let browser;
try {
	await server.listen();
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [
			"--disable-background-networking",
			"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
		],
	});
	const page = await browser.newPage({
		viewport: { width: 1250, height: 860 },
	});
	page.setDefaultTimeout(15000);
	const errors = [];
	const footage = new Set();
	const downloads = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("download", (download) =>
		downloads.push(download.suggestedFilename()),
	);
	page.on("response", (response) => {
		const path = new URL(response.url()).pathname;
		if (
			response.ok() &&
			response.request().resourceType() === "media" &&
			response.headers()["content-type"]?.startsWith("video/mp4")
		)
			footage.add(path);
	});
	await page.goto(new URL("/short-fixture", server.resolvedUrls.local[0]).href);
	await page.getByRole("button", { name: "Open fixture" }).click();
	const dialog = page.getByRole("dialog", { name: "Cut editor" });
	const field = (selector) => dialog.locator(selector);
	await dialog
		.getByLabel("Attach authorized source video")
		.setInputFiles(fixture);
	await field("[data-add]").click();
	await field("[data-title]").fill("Red");
	await field("[data-start]").fill("0.25");
	await field("[data-end]").fill("1.75");
	await field("[data-add]").click();
	await field("[data-style-mode]").click();
	await field('[data-layout="split"]').click();
	await field('[data-current="gta-01"]').waitFor();
	assert.equal(await field("[data-short-offset]").inputValue(), "0");
	await field("[data-caption-mode]").click();
	await field('[data-captions="pop"]').click();
	await field('[data-accent="#ffdf57"]').click();
	await field("video").evaluate((video) => {
		video.muted = true;
	});
	async function exportAndRead(sequence, times) {
		const [download] = await Promise.all([
			page.waitForEvent("download"),
			field(sequence ? "[data-export]" : "[data-single]").click(),
		]).catch(async (error) => {
			throw new Error(
				"Download failed. " +
					(await field("[data-export-stage]").textContent()) +
					" " +
					errors.join(" "),
				{ cause: error },
			);
		});
		assert.equal(
			download.suggestedFilename(),
			sequence ? "Signals-sequence.mp4" : "Signals-clip.mp4",
		);
		assert.equal(
			await field("video").evaluate((video) => video.muted),
			true,
			"Preview mute must be restored",
		);
		const result = await inspect(page, download, times, sequence);
		assert.equal(result.width, 1080);
		assert.equal(result.height, 1920);
		assert.ok(
			Math.abs(result.duration - (sequence ? 3 : 1.5)) < 0.35,
			"Unexpected audio duration",
		);
		return result.samples;
	}
	async function checkBackground(name) {
		const samples = await exportAndRead(false, [0.32, 0.72, 1.31]);
		assert(footage.has(`/backgrounds/${name}.mp4`), `Missing ${name} footage`);
		for (const frame of samples) checkSource(frame, 0);
		for (const { motion } of samples.slice(1))
			assert(
				motion > 0.03,
				`Frozen ${name} background. Changed fraction ${motion}`,
			);
		return samples;
	}
	const [first, next, gap] = await checkBackground("gta-01");
	assert.ok(first.accent > 1000 && next.accent > 1000, "Missing Pop captions");
	assert.ok(
		next.highlightX > first.highlightX + 60,
		"Active word did not advance",
	);
	assert.ok(gap.accent < 100, "Caption leaked into silence");

	await field("[data-style-mode]").click();
	await field("[data-browse-backgrounds]").click();
	const library = page.getByRole("dialog", { name: "Background library" });
	assert.equal(await library.locator("[data-library-item]").count(), 20);
	assert.equal(
		await library
			.locator('[data-library-item="garden"], [data-library-item="drop"]')
			.count(),
		0,
	);
	for (const { id, seconds } of clips) {
		const item = library.locator(`[data-library-item="${id}"]`);
		await item.click();
		await item.locator("img").evaluate((image) => image.decode());
		await library.locator("[data-library-use]:enabled").waitFor();
		await page.waitForFunction(
			(name) => {
				const video = document.querySelector(".background-picker[open] video");
				return (
					video?.currentSrc.endsWith(`/${name}.mp4`) &&
					video.muted &&
					video.readyState >= 2 &&
					video.videoWidth > 0
				);
			},
			id,
			{ timeout: 8000 },
		);
		const length = await library
			.locator("video")
			.evaluate((video) => video.duration);
		assert.ok(Math.abs(length - seconds) < 1, `Unexpected duration for ${id}`);
	}
	console.log("PASS all 20 video previews, durations and thumbnail decodes");
	await library.locator('[data-library-item="extra-03"]').click();
	await page.keyboard.press("Escape");
	await library.waitFor({ state: "detached" });
	assert.equal(
		await field("[data-browse-backgrounds]").getAttribute("data-current"),
		"gta-01",
	);
	await field("[data-browse-backgrounds]").click();
	await library.locator("[data-library-search]").fill("minecraft");
	assert.equal(await library.locator("[data-library-item]:visible").count(), 4);
	await library.locator('[data-library-item="extra-03"]').click();
	await library.locator("[data-library-use]").click();
	assert.equal(await field("[data-short-offset]").inputValue(), "0");
	assert.equal(
		await field("[data-clip-title]").textContent(),
		clips.find((clip) => clip.id === "extra-03").title,
	);
	await checkBackground("extra-03");

	await field("[data-browse-backgrounds]").click();
	await library.locator("[data-library-file]").click();
	assert.equal(await field("[data-short-offset]").inputValue(), "0");
	assert.ok(await field("[data-short-file]").isDisabled());
	await field("[data-single]").click();
	await field("[data-export-stage]")
		.filter({ hasText: "Attach a permitted" })
		.waitFor();
	await field("[data-short-rights]").check();
	await field("[data-short-file]").setInputFiles(fixture);
	await field('[data-short-status][data-result="ready"]').waitFor();
	await field("[data-caption-mode]").click();
	await field('[data-captions="ink"]').click();
	await field('[data-accent="#77f3cc"]').click();
	const [blue, red] = await exportAndRead(true, [0.46, 2.29]);
	checkSource(blue, 2);
	checkSource(red, 0);
	assert.equal(blue.lower, 0, "Loop must start from zero");
	assert.equal(red.lower, 1, "Loop must continue across the cut");
	assert.ok(blue.accent > 1000 && red.accent > 1000, "Missing Ink captions");
	await field("[data-style-mode]").click();
	await field('[data-layout="portrait"]').click();
	await field("[data-single]").click();
	await field("[data-export-stage]")
		.filter({ hasText: "Exporting cut" })
		.waitFor();
	await page.evaluate(() => {
		Object.defineProperty(document, "hidden", {
			configurable: true,
			value: true,
		});
		document.dispatchEvent(new Event("visibilitychange"));
		Reflect.deleteProperty(document, "hidden");
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await field("[data-export-stage]")
		.filter({ hasText: "Export stopped" })
		.waitFor();
	await field("[data-caption-mode]").click();
	await field('[data-captions="clean"]').click();
	await exportAndRead(false, [0.48]);
	assert.deepEqual(downloads, [
		"Signals-clip.mp4",
		"Signals-clip.mp4",
		"Signals-sequence.mp4",
		"Signals-clip.mp4",
	]);
	assert.deepEqual(errors, []);
	console.log(
		"PASS decoded short MP4s with timed captions, Mega Ramp and Parkour motion, continuous custom background, source-only audio and mute restoration",
	);
} finally {
	await browser?.close();
	await server.close();
}
