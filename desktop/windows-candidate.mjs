import { constants, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { digest } from "./download.mjs";

process.umask(0o077);
const { version } = JSON.parse(readFileSync("desktop/package.json", "utf8"));
assert.match(version, /^\d+\.\d+\.\d+$/);
const source = resolve(".tools/windows-beta");
const dest = resolve(`../VODLoot Windows ${version}`);
const name = `VODLoot-${version}-x64.exe`;
const release = JSON.parse(readFileSync(join(source, "release.json"), "utf8"));
assert.equal(release.name, name);
assert.equal(release.origin, "https://app.vodloot.com");
assert.equal(await digest(join(source, name)), release.sha256);
mkdirSync(dest);
for (const file of [name, `${name}.sha256`, "release.json"]) {
	copyFileSync(join(source, file), join(dest, file), constants.COPYFILE_EXCL);
}
assert.equal(await digest(join(dest, name)), release.sha256);
console.log("PASS copied reviewed Windows release to", dest);
