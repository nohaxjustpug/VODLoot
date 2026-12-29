// Exercise the same editor as the packaged app. Only the project's original
// test card is used. Retain short exports outside source control for Apple QA.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { BlobSource, Input, MATROSKA, MP4, QTFF, WEBM } from "mediabunny";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { formats } from "../src/video-export.ts";

const folder = resolve(".tools/exports025");
await mkdir(folder, { recursive: true, mode: 0o700 });
const html = `<!doctype html><html class="desktop"><head><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/src/controls.css"><link rel="stylesheet" href="/desktop/workspace.css"></head><body>
<script type="module">
import {openCutEditor} from "/src/cut-editor.ts";
openCutEditor({id:"fixture", name:"Bright signals",segments:[{start_ms:0,end_ms:2000,id:"a",text:"First cut"}]}, {title:"Opening",start_ms:100,end_ms:1400}, {draft:null,save:async()=>{}});
</script></body></html>`;
const server = await createServer({
	configFile: false,
	logLevel: "error",
	server: { host: "127.0.0.1", port: 0 },
	plugins: [
		{
			name: "video-export-test",
			configureServer(server) {
				server.middlewares.use("/movie-check", (_req, res) => {
					res.setHeader("Content-Type", "text/html");
					res.end(html);
				});
			},
		},
	],
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
	const page = await browser.newPage({
		viewport: { width: 1320, height: 810 },
	});
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.message));
	page.setDefaultTimeout(12000);
	await page.goto(new URL("/movie-check", server.resolvedUrls.local[0]).href);
	const el = (name) => page.locator(`[data-${name}]`);
	await page
		.locator(".cut-source input")
		.setInputFiles(resolve("tests/fixtures/moving-signals.mp4"));
	await el("add").click();
	await el("start").fill("4.1");
	await el("end").fill("5.6");
	await el("add").click();
	assert.equal(await el("output-format").inputValue(), "mp4");
	assert.equal(await el("output-quality").inputValue(), "high");
	const run = async (id, sequence, dimension, name = id) => {
		const profile = formats.find((f) => f.id === id);
		if (
			await el("output-format").locator(`option[value="${id}"]`).isDisabled()
		) {
			assert.ok(!["mp4", "mov"].includes(id));
			console.log("SKIP unavailable codec", id);
			return;
		}
		await el("output-format").selectOption(id);
		const stage = el("export-stage");
		const download = page.waitForEvent("download", { timeout: 30000 });
		void download.catch(() => {});
		await el(sequence ? "export" : "single").click();
		const item = await Promise.race([
			download,
			stage
				.filter({
					hasText:
						/failed|couldn|unavailable|did not|error|invalid|unsupported/i,
				})
				.waitFor()
				.then(async () => {
					throw Error(await stage.textContent());
				}),
		]);
		const file = join(folder, `${name}.${profile.ext}`);
		assert.equal(
			item.suggestedFilename(),
			`Bright signals-${sequence ? "sequence" : "clip"}.${profile.ext}`,
		);
		await item.saveAs(file);
		const data = await readFile(file);
		const input = new Input({
			formats: [MP4, QTFF, MATROSKA, WEBM],
			source: new BlobSource(new Blob([data])),
		});
		try {
			assert.equal(
				await input.getFormat(),
				{ mp4: MP4, mov: QTFF, webm: WEBM, mkv: MATROSKA }[profile.ext],
			);
			const video = await input.getPrimaryVideoTrack(),
				audio = await input.getPrimaryAudioTrack();
			assert.equal(await video.getCodec(), profile.video);
			assert.equal(await audio.getCodec(), profile.audio);
			assert.deepEqual(
				[await video.getDisplayWidth(), await video.getDisplayHeight()],
				dimension,
			);
			const seconds = await input.computeDuration();
			assert.ok(
				Math.abs(seconds - (sequence ? 2.8 : 1.5)) < 0.45,
				`Duration ${seconds}`,
			);
			if (["mp4", "mov"].includes(profile.ext)) {
				assert(data.includes(Buffer.from("moov")));
				assert(!data.includes(Buffer.from("moof")));
				assert(
					data.includes(Buffer.from(profile.video === "avc" ? "avc1" : "hvc1")),
				);
				assert(!data.includes(Buffer.from("avc3")));
			}
			console.log(
				"PASS",
				name,
				sequence ? "sequence" : "clip",
				dimension.join("×"),
				seconds.toFixed(2),
				profile.video,
				profile.audio,
			);
		} finally {
			input.dispose();
		}
	};
	for (const width of [1320, 900, 390, 320]) {
		await page.setViewportSize({ width, height: width > 1000 ? 810 : 680 });
		assert(
			await page
				.locator(".output-options")
				.evaluate(
					(el) =>
						el.scrollWidth <= el.clientWidth + 1 &&
						el.getBoundingClientRect().right <= innerWidth,
				),
		);
		await page
			.locator(".cut-editor")
			.screenshot({ path: join(folder, `controls-${width}.png`) });
	}
	await page.setViewportSize({ width: 1320, height: 810 });
	await run("mp4", false, [160, 96]);
	await el("output-quality").selectOption("maximum");
	await el("output-fps").selectOption("60");
	await run("mov", true, [160, 96]);
	await el("output-fps").selectOption("30");
	await el("output-quality").selectOption("compact");
	await run("webm", true, [160, 96]);
	await run("mkv", false, [160, 96]);
	await el("style-mode").click();
	await page.locator('[data-layout="portrait"]').click();
	await el("output-quality").selectOption("high");
	await run("mp4-hevc", false, [1080, 1920]);
	await run("mov-hevc", true, [1080, 1920]);
	await run("mov", false, [1080, 1920], "portrait");
	await el("output-resolution").selectOption("720");
	await run("mp4", true, [720, 1280], "small");
	if (process.env.VODLOOT_CHECK_UHD === "1") {
		await el("output-resolution").selectOption("2160");
		await el("output-quality").selectOption("maximum");
		await run("mov", false, [2160, 3840], "large");
	}
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
	await server.close();
}
