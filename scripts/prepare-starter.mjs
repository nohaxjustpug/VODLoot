// Offline, owner-only preparation. From the repository root run
// node scripts/prepare-starter.mjs <input folder> [private filenames.json]
// Default filenames are ramp.mp4 and parkour-1.mp4 through parkour-4.mp4.
// The optional JSON array lists those five basenames in the same order.
// No release or public distribution is authorized by this tool.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	BufferSource,
	BufferTarget,
	EncodedPacketSink,
	EncodedVideoPacketSource,
	FilePathSource,
	Input,
	MP4,
	Mp4OutputFormat,
	Output,
} from "mediabunny";
import { chromium } from "playwright-core";

const [, , folder, list] = process.argv;
assert(
	folder,
	"Pass an input folder and optionally a JSON array of five basenames",
);
const names = list
	? JSON.parse(await readFile(list, "utf8"))
	: [
			"ramp.mp4",
			...Array.from({ length: 4 }, (_, i) => `parkour-${i + 1}.mp4`),
		];
const hashes = [
	"6e07aadcc3387fab10d816331638f0096a62ffb760c5298fc1ee0f1084f2e7e7",
	"da0f8842cefff6adc3ff9fcd25767cf413eda11b02b4b4786bf7bb199cd8a994",
	"80736934443f1c3b096e1f974c45c61eaa9e38b60734e10622eb287d1264e6f8",
	"714f52eac78b5a8b0a53ab7fc7be9fa7b9b16d8aa93aed912a306d6fd2187511",
	"6833f4f18d233b109682bd5989a5bda3f113286c2b8e6fde84c8066594a51582",
];
assert(Array.isArray(names) && names.length === hashes.length);
for (const [index, name] of names.entries()) {
	assert(typeof name === "string" && /^[\w ().-]+\.mp4$/i.test(name));
	const path = resolve(folder, name);
	assert((await lstat(path)).isFile());
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path)) hash.update(chunk);
	assert.equal(
		hash.digest("hex"),
		hashes[index],
		`Unrecognized source #${index + 1}`,
	);
}

// Reviewed at 30 s intervals through the full hour and more closely over
// each candidate. Times mark the nearest keyframe, length, then cover shot.
const ramp = [
	["Rainbow Freefall", 20, 25, 37.4],
	["Halfpipe Dive", 238, 20, 247],
	["Midair Barrel Roll", 395, 25, 414],
	["Tower Drop", 431, 20, 444],
	["Monster Truck Bounce", 618, 25, 633],
	["Blue Comet", 709, 25, 713.5],
	["Neon Staircase", 907, 25, 914.7],
	["Skyway Spin", 1135, 25, 1144],
	["Star Ramp", 1373, 25, 1381],
	["Redline Descent", 1485, 25, 1486],
	["Taxi Tumble", 1814, 25, 1833],
	["Coastal Drift", 2184, 25, 2186],
	["Cliffside Corkscrew", 2310, 25, 2323],
	["Bullseye Run", 2771, 25, 2788.5],
	["City Plunge", 3182, 20, 3192],
	["Monster Truck Rodeo", 3293, 25, 3310],
];
const parkour = [
	["Cherry Cavern", 25.5],
	["Crystal Ruins", 37.7],
	["Sunset Islands", 13.3],
	["Lava Bridge", 9.2],
];
const clips = [
	...ramp.map(([title, start, length, poster], index) => ({
		id: `gta-${String(index + 1).padStart(2, "0")}`,
		title,
		start,
		length,
		poster,
		sourceIndex: 0,
		category: "Mega Ramp",
	})),
	...parkour.map(([title, poster], index) => ({
		id: `extra-0${index + 1}`,
		title,
		start: 0,
		poster,
		sourceIndex: index + 1,
		category: "Parkour",
	})),
];
const root = fileURLToPath(new URL("../.tools/starter-024/", import.meta.url));
const destination = resolve(root, "footage");
await mkdir(destination, { recursive: true, mode: 0o700 });
assert(
	(await lstat(root)).isDirectory() && (await lstat(destination)).isDirectory(),
);

async function prepare(clip) {
	const source = names[clip.sourceIndex];
	const input = new Input({
		formats: [MP4],
		source: new FilePathSource(resolve(folder, source)),
	});
	try {
		const track = await input.getPrimaryVideoTrack();
		assert(track && (await track.getCodec()) === "avc");
		const sink = new EncodedPacketSink(track);
		const options = { verifyKeyPackets: true };
		const first = await sink.getKeyPacket(clip.start + 1, options);
		const stop = clip.length
			? await sink.getKeyPacket(clip.start + clip.length + 1, options)
			: undefined;
		assert(first && Math.abs(first.timestamp - clip.start) < 1);
		if (clip.length)
			assert(
				stop && Math.abs(stop.timestamp - first.timestamp - clip.length) < 1,
			);
		const expected =
			(stop?.timestamp ?? (await track.computeDuration())) - first.timestamp;
		assert(
			clip.poster > first.timestamp && clip.poster < first.timestamp + expected,
		);
		const target = new BufferTarget();
		const output = new Output({
			format: new Mp4OutputFormat({ fastStart: "in-memory" }),
			target,
		});
		const video = new EncodedVideoPacketSource("avc");
		output.addVideoTrack(video);
		const decoderConfig = await track.getDecoderConfig();
		assert(decoderConfig);
		// Copy the original encoded picture stream on GOP boundaries. Omit audio,
		// other tracks, source containers and their descriptive metadata.
		await output.start();
		let count = 0;
		for await (const packet of sink.packets(first, stop)) {
			const timestamp = packet.timestamp - first.timestamp;
			assert(timestamp >= 0);
			await video.add(
				packet.clone({ timestamp }),
				count === 0 ? { decoderConfig } : undefined,
			);
			count++;
		}
		video.close();
		await output.finalize();
		const bytes = Buffer.from(target.buffer);
		assert(
			bytes.indexOf("moov") > 0 &&
				bytes.indexOf("moov") < bytes.indexOf("mdat"),
		);
		const encoded = new Input({
			formats: [MP4],
			source: new BufferSource(bytes),
		});
		try {
			const tracks = await encoded.getTracks();
			assert.equal(tracks.length, 1);
			assert.equal(await tracks[0].getCodec(), "avc");
			const seconds = await encoded.computeDuration();
			assert(
				Math.abs(seconds - expected) < 0.04,
				`Duration mismatch for ${clip.id}`,
			);
			assert.equal(await tracks[0].getFirstTimestamp(), 0);
			const filename = resolve(destination, `${clip.id}.mp4`);
			await writeFile(filename, bytes, { mode: 0o600 });
			const entry = {
				id: clip.id,
				title: clip.title,
				category: clip.category,
				seconds: Number(seconds.toFixed(3)),
				start: Number(first.timestamp.toFixed(3)),
				source,
			};
			console.log(clip.id, entry.start, entry.seconds, count, bytes.length);
			return {
				entry,
				filename,
				poster: clip.poster - first.timestamp,
				bytes: bytes.length,
			};
		} finally {
			encoded.dispose();
		}
	} finally {
		input.dispose();
	}
}

const prepared = [];
for (const clip of clips) prepared.push(await prepare(clip));
const browser = await chromium.launch({
	...(process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" }),
	args: [
		"--disable-background-networking",
		"--host-resolver-rules=MAP * ~NOTFOUND",
	],
});
let total = 0;
try {
	const page = await browser.newPage({ offline: true });
	await page.setContent('<input type="file">');
	for (const { entry, filename, poster, bytes } of prepared) {
		await page.locator("input").setInputFiles(filename);
		const still = await page.evaluate(
			async ({ poster, duration }) => {
				const video = document.createElement("video");
				video.muted = true;
				const url = URL.createObjectURL(
					document.querySelector("input").files[0],
				);
				try {
					await new Promise((ok, fail) => {
						video.onloadeddata = ok;
						video.onerror = () => fail(new Error("Cannot decode video"));
						video.src = url;
					});
					if (Math.abs(video.duration - duration) > 0.04)
						throw Error("Player duration mismatch");
					for (const time of [0.1, duration / 2, duration - 0.12, poster]) {
						await new Promise((ok, fail) => {
							video.onseeked = ok;
							video.onerror = () => fail(new Error("Cannot seek video"));
							video.currentTime = time;
						});
					}
					const canvas = document.createElement("canvas");
					canvas.width = 400;
					canvas.height = 225;
					const ctx = canvas.getContext("2d");
					ctx.imageSmoothingQuality = "high";
					const scale = Math.max(
						canvas.width / video.videoWidth,
						canvas.height / video.videoHeight,
					);
					const w = video.videoWidth * scale,
						h = video.videoHeight * scale;
					ctx.drawImage(
						video,
						(canvas.width - w) / 2,
						(canvas.height - h) / 2,
						w,
						h,
					);
					return canvas.toDataURL("image/jpeg", 0.92).split(",")[1];
				} finally {
					video.removeAttribute("src");
					video.load();
					URL.revokeObjectURL(url);
				}
			},
			{ poster, duration: entry.seconds },
		);
		const jpg = Buffer.from(still, "base64");
		await writeFile(resolve(destination, `${entry.id}.jpg`), jpg, {
			mode: 0o600,
		});
		total += bytes + jpg.length;
	}
} finally {
	await browser.close();
}
assert(
	total < 176 * 1024 * 1024,
	"Starter assets exceed the private installer budget",
);
await writeFile(
	resolve(root, "choices.json"),
	`${JSON.stringify(
		prepared.map(({ entry }) => entry),
		null,
		2,
	)}\n`,
	{ mode: 0o600 },
);
console.log(
	"PASS",
	prepared.length,
	"silent AVC clips, browser decode and JPEG posters,",
	total,
	"bytes.",
);
