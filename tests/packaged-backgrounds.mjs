// Run on the release Mac after both platform builds and the ordinary web build.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ownerFootage } from "../desktop/owner-footage.mjs";
import { backgrounds } from "../src/background-library.ts";

const args = process.argv.slice(2);
const owner = args.length === 1 && args[0] === "--owner";
assert(owner || args.length === 0);
const entries = new Map();
const digest = (path) => {
	assert(lstatSync(path).isFile());
	return createHash("sha256").update(readFileSync(path)).digest("hex");
};
const builtin = "desktop/backgrounds";
entries.set("CREDITS.txt", digest(join(builtin, "CREDITS.txt")));
const pack = owner ? ownerFootage() : null;
const clips = [...backgrounds, ...(pack?.clips ?? [])];
for (const clip of clips) {
	for (const ext of ["mp4", "jpg"]) {
		const name = `${clip.id}.${ext}`;
		const folder = clip.ownerOnly ? pack.folder : builtin;
		entries.set(name, digest(join(folder, name)));
	}
}
const names = pack
	? JSON.parse(readFileSync(".tools/starter-024/choices.json", "utf8")).map(
			(entry) => entry.source,
		)
	: [];
function checkBundle(body, includePrivate) {
	for (const name of names) {
		assert(!body.includes(name), "Source name present in package");
	}
	assert(!body.includes(resolve(".tools/starter-024")), "Local path in bundle");
	if (includePrivate) {
		for (const clip of pack.clips) {
			assert(
				body.includes(clip.id) && body.includes(clip.title),
				"Missing private clip metadata",
			);
		}
	} else {
		assert.doesNotMatch(
			body,
			/(?:gta-\d\d|extra-\d\d)/,
			"Private identifiers in ordinary bundle",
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
	checkBundle(client(join(root, "dist", "assets")), owner);
	checkBundle(readFileSync(join(root, "engine.mjs"), "utf8"), owner);
	console.log(
		"PASS",
		platform,
		clips.length,
		"videos with matching bytes, posters, credits and library metadata",
	);
}
