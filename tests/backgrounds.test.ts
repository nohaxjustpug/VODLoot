import assert from "node:assert/strict";
import { once } from "node:events";
import {
	copyFile,
	mkdtemp,
	realpath,
	rm,
	stat,
	symlink,
	unlink,
	writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mediaControl } from "../desktop/media-control.mjs";
import { reviewSelections } from "../desktop/owner-footage.mjs";
import { createBackgroundServer } from "../server/backgrounds.ts";
import {
	backgrounds,
	defaultBackground,
	isBackground,
	migrateBackground,
} from "../src/background-library.ts";

test("a checkout without the supplied pack offers custom video only", () => {
	assert.deepEqual(backgrounds, []);
	assert.equal(defaultBackground, "file");
	assert.ok(isBackground("file"));
	for (const value of [
		"drop",
		"garden",
		"gta-01",
		"extra-03",
		"file.mp4",
		null,
		"../clip",
	]) {
		assert.equal(isBackground(value), false);
	}
});

test("retired backgrounds migrate on read and preserve the rest of the saved edit", async () => {
	const original = {
		layout: "split",
		background: "garden",
		offset: 48,
		captions: "ink",
		accent: "#77f3cc",
		captionY: 45,
		split: 42,
		focus: 21,
	};
	const contents = Buffer.from(JSON.stringify([["old", original]]));
	const data = {
		load: () => contents,
		save: () => assert.fail("Reads must leave storage alone"),
	};
	const control = mediaControl({
		styles: data,
		media: { load: () => undefined, save: data.save },
	});
	const restored = await control.run({ action: "settings", id: "old" });
	assert.deepEqual(restored, original);
	for (const background of ["drop", "garden", "bounce", "rush", "skyline"]) {
		const saved: typeof original = Object.freeze({ ...restored, background });
		assert.deepEqual(migrateBackground(saved), {
			...original,
			background: "file",
			offset: 0,
		});
	}
	for (const background of ["file", "gta-01", "extra-03", "../clip"]) {
		const saved = Object.freeze({ ...original, background });
		assert.equal(migrateBackground(saved), saved);
	}
});

test("desktop pack omits source paths and refuses missing, duplicate or linked entries", async (t) => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "vodloot-pack-")));
	t.after(() => rm(folder, { recursive: true, force: true }));
	const cuts = Array.from({ length: 20 }, (_, i) => ({
		id: i < 16 ? `gta-${String(i + 1).padStart(2, "0")}` : `extra-0${i - 15}`,
		title: `Run ${i + 1}`,
		category: i < 16 ? "Mega Ramp" : "Parkour",
		seconds: 20.05,
		source: "/private/original.mp4",
		start: 37,
	}));
	for (const { id } of cuts) {
		for (const ext of ["jpg", "mp4"])
			await writeFile(join(folder, `${id}.${ext}`), "fixture");
	}
	const clips = reviewSelections(cuts, folder);
	assert.equal(clips.length, 20);
	assert.deepEqual(clips[0], {
		id: "gta-01",
		title: "Run 1",
		category: "Mega Ramp",
		seconds: 20,
	});
	assert.ok(!JSON.stringify(clips).includes("original.mp4"));
	assert.throws(() => reviewSelections(cuts.slice(1), folder));
	for (const id of ["gta-02", "../gta-01", "extra-17"]) {
		assert.throws(() =>
			reviewSelections([{ ...cuts[0], id }, ...cuts.slice(1)], folder),
		);
	}
	const last = join(folder, "extra-04.mp4");
	await unlink(last);
	assert.throws(() => reviewSelections(cuts, folder));
	await symlink(join(folder, "gta-01.mp4"), last);
	assert.throws(() => reviewSelections(cuts, folder));
});

test("local footage serves exact seek ranges and rejects unrelated files", async (t) => {
	const root = await realpath(
		await mkdtemp(join(tmpdir(), "vodloot-backgrounds-")),
	);
	t.after(() => rm(root, { recursive: true, force: true }));
	const clips = [
		{ id: "gta-01", title: "Run 1", category: "Mega Ramp", seconds: 6 },
		{ id: "extra-03", title: "Run 2", category: "Parkour", seconds: 6 },
	];
	for (const { id } of clips) {
		await copyFile(
			"tests/fixtures/moving-signals.mp4",
			join(root, `${id}.mp4`),
		);
		await writeFile(join(root, `${id}.jpg`), "poster");
	}
	const serveBackground = createBackgroundServer(clips);
	assert.throws(() => createBackgroundServer([{ ...clips[0], id: "../clip" }]));
	const server = createServer((req, res) => serveBackground(root, req, res));
	server.listen(0, "127.0.0.1");
	try {
		await once(server, "listening");
		const addr = server.address();
		assert.ok(addr && typeof addr !== "string");
		const origin = `http://127.0.0.1:${addr.port}/backgrounds/`;
		for (const { id } of clips) {
			const url = `${origin + id}.mp4`;
			const { size } = await stat(join(root, `${id}.mp4`));
			const head = await fetch(url, { method: "HEAD" });
			assert.equal(head.status, 200);
			assert.equal(head.headers.get("Content-Length"), String(size));
			assert.equal(head.headers.get("Content-Type"), "video/mp4");
			const part = await fetch(url, { headers: { Range: "bytes=4-7" } });
			assert.equal(part.status, 206);
			assert.equal(part.headers.get("Content-Range"), `bytes 4-7/${size}`);
			assert.equal(await part.text(), "ftyp");
			const invalid = await fetch(url, {
				headers: { Range: `bytes=${size}-` },
			});
			assert.equal(invalid.status, 416);
			const still = await fetch(`${origin + id}.jpg`, { method: "HEAD" });
			assert.equal(still.headers.get("Content-Type"), "image/jpeg");
		}
		for (const path of [
			"drop.mp4",
			"garden.mp4",
			"gta-02.mp4",
			"extra-01.jpg",
			"drop.webm",
			"garden.mp4.bak",
			"drop.mp4?path=private",
			"%2f..%2f.env",
			"Desktop.mp4",
		])
			assert.equal((await fetch(origin + path)).status, 404);
		assert.equal(
			(await fetch(`${origin}gta-01.mp4`, { method: "POST" })).status,
			404,
		);
	} finally {
		server.close();
		server.closeAllConnections();
	}
});
