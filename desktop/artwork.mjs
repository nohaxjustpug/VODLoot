// Run at the repository root. The desktop mark comes from the same asset as Radar.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	mkdir,
	mkdtemp,
	readFile,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const art = resolve(".tools/desktop-art");
const source = await readFile("public/vodloot.svg", "utf8");
const bolt = source.match(/<path d="([a-zA-Z0-9., -]+)"/)?.[1];
assert.ok(
	bolt && source.includes('viewBox="0 0 64 64"'),
	"Unexpected VODLoot mark",
);
await mkdir(art, { recursive: true });
const work = await mkdtemp(join(art, "build-"));
const icons = join(work, "VODLoot.iconset");
const iconName = "VODLoot.icns";
try {
	await mkdir(icons);
	const browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	try {
		const page = await browser.newPage();
		const images = await page.evaluate((mark) => {
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 1024;
			const ctx = canvas.getContext("2d");
			// Keep transparent margins and a soft continuous corner at Dock size.
			const tile = new Path2D(
				"M512 100H650Q802 100 863 161Q924 222 924 374V650Q924 802 863 863Q802 924 650 924H374Q222 924 161 863Q100 802 100 650V374Q100 222 161 161Q222 100 374 100Z",
			);
			const face = ctx.createLinearGradient(512, 100, 512, 924);
			face.addColorStop(0, "#313137");
			face.addColorStop(0.56, "#1B1B1F");
			face.addColorStop(1, "#101013");
			ctx.fillStyle = face;
			ctx.fill(tile);
			const edge = ctx.createLinearGradient(512, 100, 512, 924);
			edge.addColorStop(0, "#595961");
			edge.addColorStop(0.5, "#34343A");
			edge.addColorStop(1, "#202025");
			ctx.strokeStyle = edge;
			ctx.lineWidth = 5;
			ctx.stroke(tile);
			const shape = new Path2D(mark);
			ctx.save();
			ctx.translate(214, 222);
			ctx.scale(9.3, 9.3);
			const violet = ctx.createLinearGradient(0, 3, 0, 62);
			violet.addColorStop(0, "#C7B1FF");
			violet.addColorStop(0.46, "#B69BFF");
			violet.addColorStop(1, "#9974FF");
			ctx.fillStyle = violet;
			ctx.fill(shape);
			ctx.restore();
			// Downsample from the original artwork for every size.
			const files = {};
			for (const size of [16, 32, 128, 256, 512]) {
				for (const scale of [1, 2]) {
					const output = document.createElement("canvas");
					output.width = output.height = size * scale;
					const c = output.getContext("2d");
					c.imageSmoothingQuality = "high";
					c.drawImage(canvas, 0, 0, output.width, output.height);
					const name = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`;
					files[name] = output.toDataURL("image/png").split(",")[1];
				}
			}
			return files;
		}, bolt);
		for (const [name, image] of Object.entries(images)) {
			await writeFile(join(icons, name), Buffer.from(image, "base64"));
		}
	} finally {
		await browser.close();
	}
	const output = join(work, iconName);
	execFileSync("/usr/bin/iconutil", ["-c", "icns", "-o", output, icons], {
		stdio: "inherit",
	});
	const icns = await readFile(output);
	assert.equal(icns.toString("ascii", 0, 4), "icns");
	assert.equal(icns.readUInt32BE(4), icns.length);
	await rename(join(icons, "icon_512x512@2x.png"), join(art, "VODLoot.png"));
	await rename(output, join(art, iconName));
	console.log(join(art, iconName));
} finally {
	await rm(work, { recursive: true, force: true });
}
