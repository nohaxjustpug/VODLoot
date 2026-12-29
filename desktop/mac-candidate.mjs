// Private, ad hoc rehearsal only. Never run the installed app or contact a notary.
// Default creates a new image. --record rehearses an existing image before
// recording its first manifest. --test checks the previously recorded candidate.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	constants,
	copyFileSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { digest } from "./download.mjs";
import { checkIssuer, inspectApp } from "./sign-release.mjs";

const [action = "--create", ...extra] = process.argv.slice(2);
assert(!extra.length && ["--record", "--test", "--create"].includes(action));
assert.equal(process.platform, "darwin");
assert.equal(process.arch, "arm64");
process.umask(0o077);
const app = resolve(".tools/mac-beta/VODLoot-darwin-arm64/VODLoot.app");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { version } = read("desktop/package.json");
const out = resolve(`../VODLoot Mac ${version}`);
const name = `VODLoot-${version}-arm64.dmg`;
const file = join(out, name),
	manifest = join(out, "release.json"),
	checksum = `${file}.sha256`;
const issuer = read(".tools/tester-issuer.json");
assert.equal(
	issuer.publicKey,
	read(".tools/interserver-issuer.json").publicKey,
	"Issuer changed.",
);
await inspectApp(app, checkIssuer(issuer));
const engine = join(app, "Contents/Resources/engine");
const helpers = ["node", ".tools/speech/whisper-cli"];
const inspect = (cmd, ...args) =>
	execFileSync(cmd, args, { encoding: "utf8", stdio: "pipe" }).trim();
assert.equal(
	inspect(
		"/usr/bin/plutil",
		"-extract",
		"LSMinimumSystemVersion",
		"raw",
		join(app, "Contents/Info.plist"),
	),
	"14.0",
);
for (const item of helpers)
	assert.equal(inspect("/usr/bin/lipo", "-archs", join(engine, item)), "arm64");
assert.match(
	inspect("/usr/bin/otool", "-l", join(engine, helpers[1])),
	/minos\s+14\.0\b/,
);
const assets = join(engine, "dist/assets");
const script = readdirSync(assets)
	.filter((n) => n.endsWith(".js"))
	.map((n) => readFileSync(join(assets, n), "utf8"))
	.join("\n");
for (const label of [
	"WINDOWS 11 X64",
	"APPLE SILICON",
	"lic-mac-check",
	"lic-match",
	"Connect account",
	"Operating system",
])
	assert(script.includes(label));
const signature = spawnSync("/usr/bin/codesign", ["-dv", app], {
	encoding: "utf8",
});
assert.equal(signature.status, 0);
assert.match(signature.stderr, /Signature=adhoc/);
assert.equal(inspect("/usr/sbin/spctl", "--status"), "assessments enabled");
console.log(
	"PASS private Apple Silicon build, macOS 14, release settings, both platform tabs, hosted issuer, local signature and Gatekeeper enabled.",
);
if (action === "--create") mkdirSync(out);
assert.equal(realpathSync(out), out);
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
if (action === "--create") run("/bin/bash", "desktop/dmg.sh", app, file);
const info = lstatSync(file);
assert(
	info.isFile() &&
		info.nlink === 1 &&
		info.size > 0 &&
		info.size <= 512 * 1024 ** 2,
);
run("/usr/bin/hdiutil", "verify", file);
const sha256 = await digest(file);
const release = {
	name,
	bytes: info.size,
	sha256,
	origin: issuer.origin,
	keyHash: createHash("sha256").update(issuer.publicKey).digest("hex"),
};
const line = `${sha256}  ${name}\n`;
if (action === "--test") {
	assert.deepEqual(read(manifest), release);
	assert.equal(readFileSync(checksum, "utf8"), line);
} else {
	for (const entry of [manifest, checksum])
		assert(
			!lstatSync(entry, { throwIfNoEntry: false }),
			"Keep the current release. Run --test to verify it.",
		);
}
const scratch = mkdtempSync(resolve(".tools/mac-download-"));
const put = (path, text) =>
	writeFileSync(path, text, { flag: "wx", mode: 0o600, flush: true });
try {
	const preview = join(scratch, ".download");
	mkdirSync(preview);
	put(
		join(preview, "package.json"),
		JSON.stringify({ version, licensed: true }),
	);
	copyFileSync("public/vodloot.svg", join(preview, "vodloot.svg"));
	copyFileSync("marketing/desktop-radar.png", join(preview, "radar.png"));
	symlinkSync(app, join(scratch, "VODLoot.app"));
	const image = join(scratch, name);
	copyFileSync(
		file,
		image,
		constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
	);
	assert.equal(await digest(image), sha256);
	run(process.execPath, "desktop/test-download.mjs", scratch);
	assert.equal(await digest(file), sha256);
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
if (action !== "--test") {
	put(checksum, line);
	put(manifest, `${JSON.stringify(release, null, 2)}\n`);
}
console.log("PASS", name, release.bytes, sha256);
console.log(
	"Local ad hoc signature only. No Apple notarization or downloaded app launch was attempted.",
);
