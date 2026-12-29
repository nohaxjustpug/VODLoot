// Run on the release Mac after both platform builds and the ordinary web build.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ownerFootage } from "../desktop/owner-footage.mjs";

const args = process.argv.slice(2);
const owner = args.length === 1 && args[0] === "--owner";
assert(owner || args.length === 0);
const entries = new Map();
const digest = (path) => {
	assert(lstatSync(path).isFile());
	return createHash("sha256").update(readFileSync(path)).digest("hex");
};
const pack = ownerFootage();
const clips = pack.clips;
assert.equal(clips.length, 20);
assert.equal(clips.filter((clip) => clip.category === "Mega Ramp").length, 16);
assert.equal(clips.filter((clip) => clip.category === "Parkour").length, 4);
for (const clip of clips) {
	for (const ext of ["mp4", "jpg"]) {
		const name = `${clip.id}.${ext}`;
		const folder = pack.folder;
		entries.set(name, digest(join(folder, name)));
	}
}
const names = JSON.parse(
	readFileSync(".tools/starter-024/choices.json", "utf8"),
).map((entry) => entry.source);
function checkBundle(body, includePack) {
	for (const name of names) {
		assert(!body.includes(name), "Source name present in package");
	}
	assert(!body.includes(resolve(".tools/starter-024")), "Local path in bundle");
	if (includePack) {
		for (const clip of pack.clips) {
			assert(
				body.includes(clip.id) && body.includes(clip.title),
				"Missing clip metadata",
			);
		}
	} else {
		assert.doesNotMatch(
			body,
			/(?:gta-\d\d|extra-\d\d)/,
			"Desktop identifiers in public build",
		);
	}
}
function client(dir) {
	return readdirSync(dir)
		.filter((file) => file.endsWith(".js"))
		.map((file) => readFileSync(join(dir, file), "utf8"))
		.join("\n");
}
checkBundle(client("dist/assets"), false);
for (const [platform, root] of [
	[
		"Mac",
		".tools/mac-beta/VODLoot-darwin-arm64/VODLoot.app/Contents/Resources/engine",
	],
	["Windows", ".tools/windows-beta/VODLoot-win32-x64/resources/engine"],
]) {
	const dir = join(root, "dist", "backgrounds");
	assert.deepEqual(readdirSync(dir).sort(), [...entries.keys()].sort());
	for (const [name, expected] of entries) {
		assert.equal(
			digest(join(dir, name)),
			expected,
			`${platform} changed asset ${name}`,
		);
	}
	checkBundle(client(join(root, "dist", "assets")), true);
	checkBundle(readFileSync(join(root, "engine.mjs"), "utf8"), true);
	console.log(
		"PASS",
		platform,
		clips.length,
		"videos with matching bytes, posters and library metadata",
	);
}
