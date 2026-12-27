import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { directLuksDevice } from "../server/encrypted-volume.ts";
import { pcmInfo, pcmLimit } from "../server/portable.ts";

test("direct Linux storage identity excludes plain and unsupported mappings", () => {
	const uuid = "CRYPT-LUKS2-0123456789abcdef0123456789abcdef-firstcut";
	assert.ok(directLuksDevice("253:1", uuid));
	assert.ok(!directLuksDevice("253:1", "LVM-data"));
	assert.ok(!directLuksDevice("", ""));
	assert.ok(!directLuksDevice("253:1 253:2", uuid));
});
test("portable decoder accepts only bounded single-track canonical mono speech", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "fc-wav-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const file = join(dir, "speech.wav");
	const audio = Buffer.from(
		"524946462600000057415645666d74201000000001000100803e0000007d0000020010006461746102000000ff7f",
		"hex",
	);
	await writeFile(file, audio);
	assert.equal((await pcmInfo(file))?.duration, 1 / 16000);
	assert.equal(pcmLimit, 57600044);
	for (const byte of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
		const bad = Buffer.from(audio);
		bad[byte] ^= 1;
		await writeFile(file, bad);
		assert.equal(await pcmInfo(file), null);
	}
	await writeFile(file, Buffer.concat([audio, Buffer.from("more")]));
	assert.equal(await pcmInfo(file), null);
});
