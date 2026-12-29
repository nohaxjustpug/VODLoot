// Run from the checkout on the build Mac. Only local disposable files are
// written. The two installer files are never executed, mounted or uploaded.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	closeSync,
	copyFileSync,
	existsSync,
	linkSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
	writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import pins from "../desktop/qualification-pins.json" with { type: "json" };

process.umask(0o077);
const script = resolve(
	import.meta.dirname,
	"../desktop/stage-qualification.mjs",
);
const work = mkdtempSync(
	resolve(process.argv[2] ?? ".tools", "single-handoff."),
);
const source = realpathSync("..");
const { version } = pins;
const dest = join(work, `VODLoot Installers ${version}`);
const exe = `VODLoot-${version}-x64.exe`,
	dmg = `VODLoot-${version}-arm64.dmg`;
function run(input = source, cwd = process.cwd(), mode = true) {
	return spawnSync(
		process.execPath,
		[script, ...(mode ? ["--installers-only"] : []), input, work],
		{ cwd, encoding: "utf8" },
	);
}
function ok(run) {
	assert.equal(run.status, 0, run.stderr);
}
function refuse(run, expected) {
	assert.notEqual(run.status, 0);
	assert.match(run.stderr, expected);
	assert(!existsSync(dest));
}
try {
	// Reject a false local identity and mismatches before creating the handoff.
	const tools = join(work, ".tools");
	mkdirSync(tools);
	writeFileSync(
		join(tools, "interserver-issuer.json"),
		JSON.stringify({ origin: "https://localhost:44240", publicKey: "fake" }),
	);
	refuse(run(source, work), /Review the pinned desktop and server identities/);
	const windows = join(work, `VODLoot Windows ${version}`);
	const official = join(source, `VODLoot Windows ${version}`);
	mkdirSync(windows);
	const record = join(windows, "release.json");
	const installer = join(windows, exe);
	const reviewed = readFileSync(join(official, "release.json"));
	copyFileSync(join(official, `${exe}.sha256`), `${installer}.sha256`);
	writeFileSync(
		record,
		JSON.stringify({ ...JSON.parse(reviewed), keyHash: "0".repeat(64) }),
	);
	refuse(run(work), /Release record does not match/);
	writeFileSync(record, reviewed);
	symlinkSync(join(official, exe), installer);
	refuse(run(work), /regular, unlinked/);
	unlinkSync(installer);
	execFileSync("/bin/cp", ["-pn", join(official, exe), installer]);
	const other = join(work, "linked");
	linkSync(installer, other);
	refuse(run(work), /regular, unlinked/);
	unlinkSync(other);
	const fd = openSync(installer, "r+");
	try {
		writeSync(fd, Buffer.from("bad!"), 0, 4, 0);
	} finally {
		closeSync(fd);
	}
	refuse(run(work), /Unexpected installer contents/);
	console.log(
		"PASS mismatched issuer, changed release, symlinks, hard links and damaged bytes refused.",
	);
	ok(run());
	assert.deepEqual(readdirSync(dest).sort(), [exe, dmg].sort());
	assert.equal(lstatSync(dest).mode & 0o777, 0o700);
	for (const [platform, name] of [
		["Windows", exe],
		["Mac", dmg],
	]) {
		const original = join(source, `VODLoot ${platform} ${version}`, name),
			copy = join(dest, name);
		assert.equal(lstatSync(copy).mode & 0o777, 0o600);
		execFileSync("/usr/bin/cmp", ["-s", original, copy]);
		const xattrs = (path) =>
			execFileSync("/usr/bin/xattr", [path], { encoding: "utf8" })
				.trim()
				.split("\n")
				.filter(Boolean);
		for (const attr of xattrs(original)) {
			const read = (path) =>
				execFileSync("/usr/bin/xattr", ["-p", "-x", attr, path]);
			assert.deepEqual(read(original), read(copy));
		}
	}
	const before = lstatSync(join(dest, exe));
	const again = run();
	assert.notEqual(again.status, 0);
	assert.match(again.stderr, /Already exists/);
	assert.equal(lstatSync(join(dest, exe)).ino, before.ino);
	console.log(
		"PASS two owner-only installer files matched their sources, metadata was retained and existing output was refused.",
	);
	ok(run(source, process.cwd(), false));
	for (const [platform, name] of [
		["Windows PC", exe],
		["Mac", dmg],
	]) {
		const files = readdirSync(
			join(work, `VODLoot ${platform} Check ${version}`),
		);
		assert.deepEqual(
			files.sort(),
			[name, `${name}.sha256`, "README.txt", "Start Here.html"].sort(),
		);
	}
	console.log(
		"PASS separate internal worksheet option still creates both private review kits.",
	);
} finally {
	rmSync(work, { recursive: true, force: true });
}
