// From the checkout on the release Mac, run node desktop/stage-qualification.mjs.
// Optional arguments are existing parent folders for the source and output.
// Add --installers-only for direct handoff. Never replace a reviewed folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	createReadStream,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import desktop from "./package.json" with { type: "json" };
import pins from "./qualification-pins.json" with { type: "json" };

process.umask(0o077);
assert.equal(
	process.platform,
	"darwin",
	"Prepare these folders on the release Mac.",
);
const simple = process.argv[2] === "--installers-only";
const [source = "..", destination = "..", ...extra] = process.argv.slice(
	simple ? 3 : 2,
);
assert(!extra.length, "Use [source parent] [output parent].");
const input = realpathSync(resolve(source));
const output = realpathSync(resolve(destination));
const sheet = simple
	? undefined
	: readFileSync(new URL("./qualification.html", import.meta.url), "utf8");
if (sheet !== undefined) {
	assert.equal(sheet.split('<html lang="en">').length, 2);
	assert(sheet.includes("document.documentElement.dataset.trial"));
}
const { version, releaseFiles } = pins;
assert.equal(
	version,
	desktop.version,
	"Review pins for the current desktop release.",
);
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(releaseFiles.length, 2);
const origin = "https://app.vodloot.com";
const keyHash =
	"d195e5c918be35008ae6b21f6914c39b72d85049084d9a4240d885438707f98f";
const handoff = join(output, `VODLoot Installers ${version}`);
// Reviewed desktop pins are independent of candidate sidecars and of the
// historical private-download service. Staging never changes hosted files.
function reviewed(name) {
	const matches = releaseFiles.filter((f) => f.name === name);
	assert.equal(matches.length, 1, "Missing reviewed download record.");
	const pin = matches[0];
	assert(
		Number.isSafeInteger(pin.bytes) &&
			pin.bytes > 0 &&
			/^[0-9a-f]{64}$/.test(pin.sha256),
		"Check the release size and SHA-256 before staging.",
	);
	return pin;
}
const releases = [
	{
		platform: "Windows",
		folder: `VODLoot Windows PC Check ${version}`,
		...reviewed(`VODLoot-${version}-x64.exe`),
		requirement:
			"Windows 11 x64 on Intel or AMD. Use your own Windows login and a private NTFS profile. BitLocker or Device Encryption is recommended.",
		warning: "This installer is unsigned. Keep SmartScreen enabled.",
		install:
			"Open Setup as a standard user, then launch VODLoot Beta from Start.",
		remove:
			"Quit VODLoot and reopen Setup. Choose Uninstall and confirm. You can also use Settings > Apps > Installed apps > VODLoot Beta.",
	},
	{
		platform: "Mac",
		folder: `VODLoot Mac Check ${version}`,
		...reviewed(`VODLoot-${version}-arm64.dmg`),
		requirement:
			"Apple silicon with macOS 14 or later. Use your own Mac login and a private APFS profile. FileVault is recommended.",
		warning: "This app lacks Apple notarization. Keep Gatekeeper enabled.",
		install:
			"Open the DMG, drag VODLoot to Applications, eject the DMG and launch the app.",
		remove: "Quit VODLoot and move VODLoot from Applications to the Trash.",
	},
];
function file(path) {
	const st = lstatSync(path);
	assert(
		st.isFile() && st.nlink === 1 && realpathSync(path) === path,
		"Expected a regular, unlinked file.",
	);
	return st;
}
async function verify(path, release) {
	assert.equal(file(path).size, release.bytes, "Unexpected installer size.");
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path)) hash.update(chunk);
	assert.equal(
		hash.digest("hex"),
		release.sha256,
		"Unexpected installer contents.",
	);
}
function guide(release) {
	return `VODLoot ${version}  /  ${release.platform}  /  Private Trial check
Keep this folder private. ${release.requirement}

${release.warning}
Stop on any warning, mismatch or administrator request. Never bypass a warning.

1. Open Start Here.html in Chrome. Choose Check installer and select ${release.name}.
2. Only after the file and computer checks pass, continue. ${release.install}
3. Choose Continue with Trial. Try the sample and transcribe a short recording you own.
4. Export clips and play them with audio. Reopen VODLoot under the same login and confirm the saved project and trim remain.
5. ${release.remove} Keep the saved workspace intact. Save your report before closing the worksheet.

No sign-in, card or Terminal is needed for Trial. Account activation is a separate check.
`;
}
function write(folder, name, contents) {
	writeFileSync(join(folder, name), contents, {
		flag: "wx",
		mode: 0o600,
		flush: true,
	});
}
// Compare the public identity shipped to desktop clients and the operator's
// pinned service identity with the reviewed key. No private key is required.
if (simple) {
	for (const [filename, address] of [
		["interserver-issuer.json", "https://localhost:44240"],
		["tester-issuer.json", origin],
	]) {
		const path = resolve(".tools", filename);
		assert(file(path).size < 8192);
		const pin = JSON.parse(readFileSync(path, "utf8"));
		assert(
			pin.origin === address &&
				typeof pin.publicKey === "string" &&
				createHash("sha256").update(pin.publicKey).digest("hex") === keyHash,
			"Review the pinned desktop and server identities.",
		);
	}
}
for (const release of releases) {
	const folder = simple ? handoff : join(output, release.folder);
	assert(
		!lstatSync(folder, { throwIfNoEntry: false }),
		`Already exists. Preserve ${folder} and choose a new parent.`,
	);
	const directory = join(input, `VODLoot ${release.platform} ${version}`);
	assert(
		lstatSync(directory).isDirectory() && realpathSync(directory) === directory,
	);
	const record = join(directory, "release.json");
	const installer = join(directory, release.name);
	assert(file(record).size < 2048 && file(`${installer}.sha256`).size < 256);
	const recordData = JSON.parse(readFileSync(record, "utf8"));
	const { name, bytes, sha256 } = release;
	assert(
		recordData.name === name &&
			recordData.bytes === bytes &&
			recordData.sha256 === sha256 &&
			recordData.origin === origin &&
			recordData.keyHash === keyHash,
		"Release record does not match the reviewed installer and issuer.",
	);
	const checksum = `${sha256}  ${name}\n`;
	assert.equal(readFileSync(`${installer}.sha256`, "utf8"), checksum);
	if (sheet !== undefined)
		assert(
			sheet.includes(`INTERNAL / ${version}`) &&
				sheet.includes(
					`name:"${name}", bytes:${bytes},\n    sha256:"${sha256}"`,
				),
			"Update the offline worksheet for the reviewed desktop release.",
		);
	await verify(installer, release);
	Object.assign(release, { folder, checksum, installer });
}
for (const folder of new Set(releases.map(({ folder }) => folder))) {
	mkdirSync(folder, { mode: 0o700 });
	const st = lstatSync(folder);
	assert(
		st.isDirectory() &&
			st.uid === process.getuid() &&
			(st.mode & 0o777) === 0o700,
		"Keep the private release folder on the build Mac.",
	);
}
for (const {
	folder,
	name,
	installer,
	checksum,
	platform,
	...rest
} of releases) {
	const target = join(folder, name);
	// Preserve macOS metadata, including any quarantine attributes. Do not
	// launch the file, mount the image, modify the binary or remove attributes.
	execFileSync("/bin/cp", ["-pn", installer, target], {
		env: { PATH: "/usr/bin:/bin" },
	});
	await verify(target, { ...rest, name });
	if (simple) {
		chmodSync(target, 0o600);
		assert.equal(file(target).mode & 0o777, 0o600);
		continue;
	}
	write(folder, `${name}.sha256`, checksum);
	write(folder, "README.txt", guide({ name, platform, ...rest }));
	const start = sheet.replace(
		'<html lang="en">',
		`<html lang="en" data-trial="${platform.toLowerCase()}">`,
	);
	write(folder, "Start Here.html", start);
	console.log("Verified private Trial kit", folder);
}
if (simple) {
	assert.deepEqual(
		readdirSync(handoff).sort(),
		releases.map(({ name }) => name).sort(),
	);
	console.log("Verified one installer per platform in", handoff);
}
console.log(
	"Installer contents checked. Native launch and hosted distribution remain unverified.",
);
