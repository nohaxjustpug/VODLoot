import assert from "node:assert/strict";
import { once } from "node:events";
import {
	mkdtemp,
	readFile,
	realpath,
	rm,
	stat,
	symlink,
	unlink,
	writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { reviewSelections } from "../desktop/owner-footage.mjs";
import { serveBackground } from "../server/backgrounds.ts";
import { backgrounds, isBackground } from "../src/background-library.ts";
import { footage } from "../src/footage.ts";

const root = resolve("desktop/backgrounds");

test("normal builds accept custom video and the reviewed collection only", () => {
	assert.deepEqual(
		backgrounds.map(({ id }) => id),
		["drop", "garden"],
	);
	assert.ok(isBackground("file"));
	for (const value of ["gta-01", "extra-03", "file.mp4", null, "../clip"]) {
		assert.equal(isBackground(value), false);
	}
});

test("private pack omits source paths and refuses missing, duplicate or linked entries", async (t) => {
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
		ownerOnly: true,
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

test("packaged footage and thumbnails carry the same credits as the editor", async () => {
	const credits = await readFile(join(root, "CREDITS.txt"), "utf8");
	for (const [id, clip] of Object.entries(footage)) {
		for (const value of [
			clip.title,
			clip.author,
			clip.license,
			clip.source,
			clip.terms,
		]) {
			assert.ok(credits.includes(value));
			assert.ok(clip.credit.includes(value));
		}
		for (const ext of ["mp4", "jpg"]) {
			const file = `${id}.${ext}`;
			assert.ok(credits.includes(file));
			assert.ok((await stat(join(root, file))).size > 0);
		}
	}
});

test("local footage serves exact seek ranges and rejects unrelated files", async () => {
	const server = createServer((req, res) => serveBackground(root, req, res));
	server.listen(0, "127.0.0.1");
	try {
		await once(server, "listening");
		const addr = server.address();
		assert.ok(addr && typeof addr !== "string");
		const origin = `http://127.0.0.1:${addr.port}/backgrounds/`;
		for (const id of Object.keys(footage)) {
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
			"gta-01.mp4",
			"extra-01.jpg",
			"drop.webm",
			"garden.mp4.bak",
			"drop.mp4?path=private",
			"%2f..%2f.env",
			"Desktop.mp4",
		])
			assert.equal((await fetch(origin + path)).status, 404);
		assert.equal(
			(await fetch(`${origin}garden.mp4`, { method: "POST" })).status,
			404,
		);
	} finally {
		server.close();
		server.closeAllConnections();
	}
});
