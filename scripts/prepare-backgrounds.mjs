// Run from the repository root with the directory containing the two
// original Wikimedia WebMs. This utility never fetches assets.
// Drop: The Coaster Scoop, Tumbili Kings Dominion POV, CC BY 3.0
// https://commons.wikimedia.org/wiki/File:Tumbili_Kings_Dominion_POV.webm
// Garden: William Chyr, Manifold Garden B-roll, CC BY-SA 4.0
// https://commons.wikimedia.org/wiki/File:Manifold_Garden_B-roll.webm
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const folder = process.argv[2];
assert(
	folder,
	"Usage: node scripts/prepare-backgrounds.mjs <directory with Drop.webm and Garden.webm>",
);
const output = fileURLToPath(
	new URL("../desktop/backgrounds/", import.meta.url),
);
const bundle = fileURLToPath(
	new URL(
		"../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs",
		import.meta.url,
	),
);
const clips = [
	{
		name: "Drop",
		start: 5,
		end: 23,
		poster: 18,
		bitrate: 5200000,
		sha256: "327619123251b9324137b70e4412ffe571c0778d60b922701e671d520be00cea",
	},
	{
		name: "Garden",
		start: 138,
		end: 165,
		poster: 153,
		bitrate: 3600000,
		sha256: "5cdcdf6eab192ce44b8119fac507cb1773e2b96acbb069a2b874eaa1f5070766",
	},
];
for (const clip of clips) {
	const hash = createHash("sha256");
	for await (const bytes of createReadStream(
		resolve(folder, `${clip.name}.webm`),
	))
		hash.update(bytes);
	assert.equal(hash.digest("hex"), clip.sha256, "Original file mismatch");
}
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
	...(process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" }),
	args: [
		"--disable-background-networking",
		"--host-resolver-rules=MAP * ~NOTFOUND",
	],
});
try {
	const page = await browser.newPage({ offline: true });
	// Provide a secure context for WebCodecs without a network listener.
	await page.route("**/*", (route) => {
		const url = route.request().url();
		if (url === "https://prep.invalid/")
			return route.fulfill({
				contentType: "text/html",
				body: '<!doctype html><input type="file">',
			});
		if (url === "https://prep.invalid/encoder.mjs")
			return route.fulfill({ path: bundle, contentType: "text/javascript" });
		return route.abort();
	});
	await page.goto("https://prep.invalid/");
	for (const clip of clips) {
		await page
			.locator("input")
			.setInputFiles(resolve(folder, `${clip.name}.webm`));
		console.log("Encoding", clip.name);
		const { mp4, jpg, duration } = await page.evaluate(
			async ({ start, end, poster, bitrate }) => {
				const {
					BlobSource,
					BufferSource,
					BufferTarget,
					Conversion,
					Input,
					Mp4OutputFormat,
					Output,
					WEBM,
					MP4,
				} = await import("/encoder.mjs");
				const input = new Input({
					formats: [WEBM],
					source: new BlobSource(document.querySelector("input").files[0]),
				});
				const target = new BufferTarget();
				const output = new Output({
					format: new Mp4OutputFormat({ fastStart: "in-memory" }),
					target,
				});
				const job = await Conversion.init({
					input,
					output,
					trim: { start, end },
					copy: false,
					tags: {},
					video: {
						width: 1280,
						height: 720,
						fit: "contain",
						frameRate: 30,
						codec: "avc",
						bitrate,
						keyFrameInterval: 1,
					},
					audio: { discard: true },
				});
				if (!job.isValid)
					throw Error("Install a Chrome build supporting H.264 WebCodecs.");
				await job.execute();
				input.dispose();
				const encoded = new Input({
					formats: [MP4],
					source: new BufferSource(target.buffer),
				});
				const tracks = await encoded.getTracks();
				const duration = await encoded.computeDuration();
				if (
					tracks.length !== 1 ||
					(await tracks[0].getCodec()) !== "avc" ||
					Math.abs(duration - (end - start)) > 0.04
				)
					throw Error("Unexpected output duration, codec or track count");
				encoded.dispose();
				const blob = new Blob([target.buffer], { type: "video/mp4" });
				const url = URL.createObjectURL(blob);
				const video = document.createElement("video");
				video.muted = true;
				await new Promise((ok, fail) => {
					video.onloadeddata = ok;
					video.onerror = () => fail(new Error("Cannot decode MP4"));
					video.src = url;
				});
				if (video.videoWidth !== 1280 || video.videoHeight !== 720)
					throw Error("Unexpected dimensions");
				const canvas = document.createElement("canvas");
				canvas.width = 400;
				canvas.height = 225;
				const ctx = canvas.getContext("2d");
				ctx.imageSmoothingQuality = "high";
				await new Promise((ok, fail) => {
					video.onseeked = ok;
					video.onerror = () => fail(new Error("Cannot seek MP4"));
					video.currentTime = poster - start;
				});
				ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
				const jpg = canvas.toDataURL("image/jpeg", 0.93).split(",")[1];
				URL.revokeObjectURL(url);
				const mp4 = await new Promise((ok, fail) => {
					const reader = new FileReader();
					reader.onload = () => ok(reader.result.split(",")[1]);
					reader.onerror = () => fail(reader.error);
					reader.readAsDataURL(blob);
				});
				return { mp4, jpg, duration };
			},
			clip,
		);
		const video = Buffer.from(mp4, "base64");
		const moov = video.indexOf("moov");
		assert.ok(
			moov > 0 && moov < video.indexOf("mdat"),
			"Fast start metadata missing",
		);
		for (const [ext, data] of [
			["mp4", video],
			["jpg", Buffer.from(jpg, "base64")],
		]) {
			const filename = `${clip.name.toLowerCase()}.${ext}`;
			await writeFile(resolve(output, filename), data);
			console.log(filename, {
				bytes: data.length,
				sha256: createHash("sha256").update(data).digest("hex"),
				duration,
			});
		}
	}
} finally {
	await browser.close();
}
