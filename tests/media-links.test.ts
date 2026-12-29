import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	truncateSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import test, { type TestContext } from "node:test";
import { mediaLinks } from "../desktop/media-links.mjs";
import { protectedStore } from "../desktop/protected-store.mjs";
import { identifySource } from "../src/cut-draft.ts";
import { maxRecordingBytes } from "../src/recording-limits.ts";

const card = readFileSync(
	new URL("./fixtures/moving-signals.mp4", import.meta.url),
);
function setup(t: TestContext) {
	const directory = realpathSync(mkdtempSync(join(tmpdir(), "vodloot-links-")));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	function file(name: string, data: Buffer = card) {
		const path = join(directory, name);
		writeFileSync(path, data);
		return path;
	}
	let saved: Buffer | undefined;
	const slot = {
		load: () => saved,
		save: (data: Buffer) => {
			saved = Buffer.from(data);
		},
	};
	const links = mediaLinks(slot);
	// No port, worker or credentials needed. The real fs.ReadStream writes to
	// this bounded test response in the same way it writes to ServerResponse.
	async function read(
		range?: string,
		method = "GET",
		id = "cut",
		role = "source",
		store = links,
	) {
		const chunks: Buffer[] = [];
		const res = Object.assign(
			new Writable({
				write(chunk, _encoding, callback) {
					chunks.push(chunk);
					callback();
				},
			}),
			{
				status: 0,
				headersSent: false,
				headers: {} as Record<string, string | number>,
				writeHead(status: number, headers: Record<string, string | number>) {
					this.status = status;
					this.headers = headers;
					this.headersSent = true;
				},
			},
		);
		await store.stream(id, role, { method, headers: { range } }, res);
		return {
			status: res.status,
			headers: res.headers,
			body: Buffer.concat(chunks),
		};
	}
	return { directory, file, slot, links, read };
}

test("encrypted slot restores a playable link without copying media into the workspace", async (t) => {
	const { directory, file, read } = setup(t);
	const profile = join(directory, "workspace");
	mkdirSync(profile, { mode: 0o700 });
	const key = randomBytes(32).toString("hex");
	const name = "private recording.mp4";
	await mediaLinks(protectedStore(profile, key).media).link(
		"cut",
		"source",
		file(name),
	);
	const disk = readFileSync(join(profile, "media.vls"));
	assert.ok(!disk.includes(directory) && !disk.includes(name));
	assert.ok(disk.length < card.length);
	const restored = mediaLinks(protectedStore(profile, key).media);
	const result = await read("bytes=12-18", "GET", "cut", "source", restored);
	assert.equal(result.status, 206);
	assert.deepEqual(result.body, card.subarray(12, 19));
	restored.forget("cut");
	assert.equal(
		mediaLinks(protectedStore(profile, key).media).lookup("cut", "source"),
		null,
	);
});

test("video links match browser fingerprints, survive relaunch and stay scoped", async (t) => {
	const { directory, file, slot, links } = setup(t);
	const original = file("recording.mp4");
	const browser = await identifySource(
		new File([new Uint8Array(card)], "recording.mp4"),
		6000,
	);
	const { name, size, fingerprint } = browser;
	assert.equal(await links.link("cut", "source", original), true);
	assert.deepEqual(links.lookup("cut", "source"), { name, size, fingerprint });
	assert.deepEqual(mediaLinks(slot).lookup("cut", "source"), {
		name,
		size,
		fingerprint,
	});
	assert.equal(links.lookup("cut", "background"), null);
	assert.equal(links.lookup("missing", "source"), null);
	const renamed = join(directory, "renamed.MP4");
	renameSync(original, renamed);
	await links.link("cut", "source", renamed);
	assert.equal(links.lookup("cut", "source")?.name, "renamed.MP4");
	const bytes = Buffer.concat([card, Buffer.alloc(270001, 1), card]);
	const second = file("second.mp4", bytes);
	await assert.rejects(
		links.link("cut", "source", second),
		/original recording/,
	);
	assert.equal(links.lookup("cut", "source")?.fingerprint, fingerprint);
	await links.link("cut", "background", renamed);
	await links.link("cut", "background", second);
	const large = await identifySource(
		new File([new Uint8Array(bytes)], "second.mp4"),
		6000,
	);
	assert.equal(
		links.lookup("cut", "background")?.fingerprint,
		large.fingerprint,
	);
	await links.link("other", "source", renamed);
	assert.equal(links.forget("cut", "source"), true);
	assert.equal(links.lookup("cut", "source"), null);
	assert.equal(links.lookup("cut", "background")?.name, "second.mp4");
	links.forget("cut");
	const restored = mediaLinks(slot);
	assert.equal(restored.lookup("cut", "background"), null);
	assert.ok(restored.lookup("other", "source"));
});

test("video requests support full, HEAD, open, suffix and clamped byte ranges", async (t) => {
	const { links, file, read } = setup(t);
	await links.link("cut", "source", file("video.mp4"));
	const full = await read();
	assert.equal(full.status, 200);
	assert.deepEqual(full.body, card);
	assert.equal(full.headers["Cache-Control"], "no-store");
	assert.equal(full.headers["X-Content-Type-Options"], "nosniff");
	assert.equal(full.headers["Accept-Ranges"], "bytes");
	assert.equal(full.headers["Content-Type"], "video/mp4");
	const head = await read(undefined, "HEAD");
	assert.equal(head.status, 200);
	assert.equal(head.headers["Content-Length"], card.length);
	assert.equal(head.body.length, 0);
	const n = card.length;
	for (const [range, start, end] of [
		["bytes=0-0", 0, 0],
		["bytes=0-", 0, n - 1],
		["bytes=21-100", 21, 100],
		["bytes=50-", 50, n - 1],
		["bytes=-12", n - 12, n - 1],
		["bytes=1-999999", 1, n - 1],
		["bytes=-999999", 0, n - 1],
	] as const) {
		const result = await read(range);
		assert.equal(result.status, 206, range);
		assert.equal(result.headers["Content-Length"], end - start + 1);
		assert.equal(result.headers["Content-Range"], `bytes ${start}-${end}/${n}`);
		assert.deepEqual(result.body, card.subarray(start, end + 1));
	}
	const headRange = await read("bytes=1-10", "HEAD");
	assert.equal(headRange.status, 206);
	assert.equal(headRange.headers["Content-Length"], 10);
	assert.equal(headRange.body.length, 0);
	for (const range of [
		"",
		"bytes=-",
		"bytes=-0",
		"bytes=3-2",
		"bytes=0-7,9-10",
		"bytes=999999-",
		"bytes=0-99999999999999999999",
		"none=0-2",
	]) {
		const result = await read(range);
		assert.equal(result.status, 416, range);
		assert.equal(result.headers["Content-Range"], `bytes */${n}`);
		assert.equal(result.body.length, 0);
	}
	assert.equal((await read(undefined, "POST")).status, 405);
	assert.equal((await read(undefined, "GET", "missing")).status, 404);
	assert.equal((await read(undefined, "GET", "cut", "background")).status, 404);
});

test("no directories, network paths, redirected files, non-video content or oversized links", async (t) => {
	const { links, directory, file } = setup(t);
	const video = file("input.mp4");
	const empty = file("empty.mp4", Buffer.alloc(0));
	const folder = join(directory, "folder.mp4");
	mkdirSync(folder);
	const invalid = [
		empty,
		folder,
		file("video.html"),
		file("renamed.mp4", Buffer.from("<html>not media</html>")),
		"video.mp4",
		"https://example.invalid/clip.mp4",
		"\\\\server\\share\\video.mp4",
		"//server/clip.mp4",
	];
	if (process.platform !== "win32") {
		const symlink = join(directory, "link.mp4");
		symlinkSync(video, symlink);
		const indirect = join(directory, "via");
		symlinkSync(directory, indirect);
		invalid.push(symlink, join(indirect, "input.mp4"));
		// Sparse truncation does not allocate 32 GiB on APFS.
		const tooLarge = file("large.mp4");
		truncateSync(tooLarge, maxRecordingBytes + 1);
		invalid.push(tooLarge);
	}
	for (const path of invalid)
		await assert.rejects(
			links.link("cut", "source", path),
			(err: Error) => !err.message.includes(path),
		);
	for (const key of ["", "../path", "x".repeat(81), "role:cut"])
		await assert.rejects(links.link(key, "source", video));
	await assert.rejects(links.link("cut", "other", video));
	assert.equal(links.lookup("cut", "source"), null);
});

test("missing, modified and replaced files never disclose a path or any bytes", async (t) => {
	const { links, file, read, directory } = setup(t);
	const path = file("secret.mp4");
	await links.link("cut", "source", path);
	const original = join(directory, "moved.mp4");
	renameSync(path, original);
	assert.equal((await read()).status, 404);
	const changed = Buffer.from(card);
	changed[changed.length - 1] ^= 1;
	writeFileSync(path, changed);
	const result = await read("bytes=0-3");
	assert.equal(result.status, 404);
	assert.equal(result.body.length, 0);
	assert.equal(JSON.stringify(result.headers).includes(directory), false);
	assert.equal(
		JSON.stringify(links.lookup("cut", "source")).includes(directory),
		false,
	);
	if (process.platform !== "win32") {
		rmSync(path);
		symlinkSync(original, path);
		assert.equal((await read()).status, 404);
	}
});

test("forget cancels pending links and failed protected writes leave the old record intact", async (t) => {
	const { links, file, slot } = setup(t);
	const video = file("one.mp4");
	const pending = links.link("cut", "source", video);
	links.forget("cut");
	await assert.rejects(pending, /selection changed/);
	assert.equal(links.lookup("cut", "source"), null);
	await links.link("cut", "source", video);
	slot.save = () => {
		throw Error(video);
	};
	assert.throws(() => links.forget("cut"), /Cannot save video links/);
	assert.equal(links.lookup("cut", "source")?.name, "one.mp4");
	await assert.rejects(
		links.link("cut", "background", video),
		/Cannot save video links/,
	);
	assert.equal(links.lookup("cut", "background"), null);
});
