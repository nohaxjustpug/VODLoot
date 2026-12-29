import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	createReadStream,
	lstatSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { extractFile, getRawHeader } from "@electron/asar";
import { getCurrentFuseWire } from "@electron/fuses";
import { checkBuild, checkIssuer } from "./sign-release.mjs";

const root = resolve(".tools/windows");
const out = resolve(".tools/windows-beta");
const { version } = JSON.parse(readFileSync("desktop/package.json"));
const name = `VODLoot-${version}-x64.exe`;
const archive = join(out, name);
const inspector = join(root, "sevenzip/26.06_1/libexec/7zz");
const read = (file) => readFileSync(file, "utf8");
const tools = join(root, "llvm-mingw-20261215-ucrt-macos-universal/bin");
const run = (bin, args, options = {}) =>
	execFileSync(bin, args, {
		encoding: "utf8",
		maxBuffer: 16 * 1024 * 1024,
		...options,
	});
async function sha(file) {
	const hash = createHash("sha256");
	for await (const part of createReadStream(file)) hash.update(part);
	return hash.digest("hex");
}
function contents(base, setup = false) {
	const files = [],
		dirs = [];
	for (const file of readdirSync(base, { recursive: true }).sort()) {
		const info = lstatSync(join(base, file));
		assert(
			(info.isFile() || info.isDirectory()) &&
				(/^[a-zA-Z0-9._/-]+$/.test(file) ||
					(setup &&
						/^\$PLUGINSDIR(?:\/(?:System\.dll|nsDialogs\.dll|modern-wizard\.bmp))?$/.test(
							file,
						))) &&
				!/(?:^|\/)(?:\.\.?|\.env[^/]*|\.git|node_modules)(?:\/|$)|\.(pem|key|sqlite|pfx|log|dmg|map)$/i.test(
					file,
				),
			`Unexpected file ${file}`,
		);
		(info.isDirectory() ? dirs : files).push(file);
	}
	return { files, dirs };
}
async function verifyFolder(folder, issuer) {
	const trusted = checkIssuer(issuer);
	const app = join(folder, "VODLoot.exe");
	const resources = join(folder, "resources");
	const asar = join(resources, "app.asar");
	const engine = join(resources, "engine");
	const speech = join(engine, ".tools/speech");
	const helpers = new Map([
		[join(speech, "whisper-cli.exe"), "build/bin/whisper-cli.exe"],
		[join(speech, "whisper-avx2.exe"), "build-avx2/bin/whisper-cli.exe"],
		[
			join(speech, "whisper-capabilities.exe"),
			"build-avx2/bin/whisper-capabilities.exe",
		],
	]);
	const server = join(engine, "node.exe");
	const code = read(join(engine, "engine.mjs"));
	assert.equal(
		readFileSync(asar).includes(Buffer.from("BEGIN PRIVATE KEY")),
		false,
	);
	assert.equal(
		extractFile(asar, "main.cjs").toString(),
		read("desktop/main.cjs"),
	);
	assert.equal(
		extractFile(asar, "protected-key.cjs").toString(),
		read("desktop/protected-key.cjs"),
	);
	const manifest = JSON.parse(extractFile(asar, "package.json"));
	assert.equal(
		extractFile(asar, "media-preload.cjs").toString(),
		read("desktop/media-preload.cjs"),
	);
	checkBuild(
		{
			bundle: manifest.appId,
			manifest,
			fuses: await getCurrentFuseWire(app),
			engine: code,
		},
		trusted,
	);
	const header = createHash("sha256")
		.update(getRawHeader(asar).headerString)
		.digest("hex");
	assert(
		readFileSync(app).includes(Buffer.from(header)),
		"Electron archive integrity record missing",
	);
	assert.equal(
		issuer.publicKey,
		JSON.parse(read(".tools/interserver-issuer.json")).publicKey,
	);
	for (const exe of [app, ...helpers.keys(), server]) {
		const headers = run(join(tools, "llvm-objdump"), ["-p", exe]);
		assert.match(headers, /coff-x86-64/);
		const source = helpers.get(exe);
		if (source) {
			assert.equal(await sha(exe), await sha(join(root, source)));
			const modules = [...headers.matchAll(/DLL Name: (\S+)/g)];
			assert(modules.length);
			for (const [, module] of modules)
				assert.match(
					module,
					/^(?:KERNEL32|ADVAPI32|api-ms-win-crt-[\w-]+)\.dll$/i,
				);
		}
	}
	assert.equal(
		await sha(join(engine, ".tools/speech/model.bin")),
		"a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002",
	);
	assert.equal(
		await sha(server),
		await sha(join(root, "node-v24.12.0-win-x64/node.exe")),
	);
	assert.notEqual(
		await sha(join(speech, "whisper-cli.exe")),
		await sha(join(speech, "whisper-avx2.exe")),
		"The accelerated and fallback engines must be separate builds.",
	);
	console.log(
		"PASS x64 Electron, Node, CPU probe, both speech engines, system dependencies, pinned model, archive integrity, release settings and issuer",
	);
}
export function removalManifest(folder) {
	const { files, dirs } = contents(folder);

	const pathWin = (file) => `"$INSTDIR\\${file.replaceAll("/", "\\")}"`;
	return `${[
		// Refuse redirected subfolders before deleting any of the payload.
		"!macro CheckManagedFolders",
		...dirs.map((d) => `!insertmacro SafePath ${pathWin(d)} 0x10`),
		"!macroend",
		"!macro RemoveLegacy026",
		// Only remove hashed files known to ship in the previous beta. Any
		// unrecognized files stay in the previous folder for the user to review.
		...[
			"conversion-_mNmLR8I.js",
			"extract-audio-BgMFq7kZ.js",
			"finalize-video-BOU_fT9c.js",
			"index-CkxzhQBh.css",
			"index-D2ZBkCmC.js",
			"index-VZjOgNN7.js",
			"prepare-speech-Bw_oMBxx.js",
			"ui-CGLnNjC-.js",
			"ui-CL_lXKT9.css",
		].map(
			(asset) => `Delete ${pathWin(`resources/engine/dist/assets/${asset}`)}`,
		),
		"!macroend",
		"!macro RemoveManagedAssets",
		...files
			.filter((f) => f !== "VODLoot.exe")
			.map((f) => `Delete ${pathWin(f)}`),
		...dirs.reverse().map((d) => `RMDir ${pathWin(d)}`),
		"!macroend",
	].join("\n")}\n`;
}
export async function buildInstaller(folder, issuer) {
	assert.equal(resolve(folder), join(out, "VODLoot-win32-x64"));
	await verifyFolder(folder, issuer);
	const clean = join(root, "remove.nsh");
	writeFileSync(clean, removalManifest(folder));
	const art = join(root, "finish.bmp");
	const pad = join(root, "padding.png");
	run("/usr/bin/sips", [
		"--resampleWidth",
		"164",
		"--padToHeightWidth",
		"314",
		"164",
		"--padColor",
		"161619",
		".tools/desktop-art/VODLoot.png",
		"--out",
		pad,
	]);
	run("/usr/bin/sips", ["-s", "format", "bmp", pad, "--out", art]);
	// NSIS needs a bottom-up RGB bitmap with a BITMAPINFOHEADER.
	const src = readFileSync(art);
	const w = 164,
		h = 314,
		offset = src.readUInt32LE(10);
	assert(
		src.readUInt16LE(28) === 32 &&
			src.readInt32LE(22) === -h &&
			src.readInt32LE(18) === w,
	);
	const bitmap = Buffer.alloc(54 + w * h * 3);
	bitmap.write("BM");
	bitmap.writeUInt32LE(bitmap.length, 2);
	bitmap.writeUInt32LE(54, 10);
	bitmap.writeUInt32LE(40, 14);
	bitmap.writeUInt32LE(w, 18);
	bitmap.writeUInt32LE(h, 22);
	bitmap.writeUInt16LE(1, 26);
	bitmap.writeUInt16LE(24, 28);
	bitmap.writeUInt32LE(bitmap.length - 54, 34);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const srcIndex = offset + 4 * (y * w + x);
			const alpha = src[srcIndex + 3] / 255;
			for (let c = 0; c < 3; c++)
				bitmap[54 + 3 * ((h - y - 1) * w + x) + c] = Math.round(
					src[srcIndex + c] * alpha + [25, 22, 22][c] * (1 - alpha),
				);
		}
	writeFileSync(art, bitmap);
	const nsis = join(root, "makensis/3.13");
	run(
		join(nsis, "bin/makensis"),
		[
			"-V2",
			"-WX",
			`-DAPP=${folder}`,
			`-DOUTPUT=${archive}`,
			`-DMARK=${join(root, "VODLoot.ico")}`,
			`-DART=${art}`,
			`-DREMOVEFILES=${clean}`,
			`-DVERSION=${version}`,
			resolve("desktop/windows.nsi"),
		],
		{
			env: { ...process.env, NSISDIR: join(nsis, "share/nsis") },
			stdio: "inherit",
		},
	);
	await verifyInstaller(folder, issuer, true);
}
async function verifyInstaller(folder, issuer, create = false) {
	const scratch = mkdtempSync(join(root, "inspect-"));
	try {
		const info = lstatSync(archive);
		assert(
			info.isFile() &&
				info.size > 100 * 1024 * 1024 &&
				info.size <= 512 * 1024 * 1024,
		);
		run(inspector, ["x", archive, `-o${scratch}`, "-y"]);
		const release = contents(folder).files;
		const entries = contents(scratch, true).files;
		for (const path of release) {
			assert(entries.includes(path), `Missing file ${path}`);
			assert.equal(
				await sha(join(scratch, path)),
				await sha(join(folder, path)),
				path,
			);
		}
		assert.deepEqual(
			entries.filter((f) => !release.includes(f)).sort(),
			[
				"$PLUGINSDIR/System.dll",
				"$PLUGINSDIR/modern-wizard.bmp",
				"$PLUGINSDIR/nsDialogs.dll",
				"Uninstall.exe",
			].sort(),
		);
		console.log(
			"PASS extracted",
			release.length,
			"payload files byte-for-byte and found uninstaller",
		);
		const data = {
			name,
			bytes: info.size,
			sha256: await sha(archive),
			origin: issuer.origin,
			keyHash: createHash("sha256").update(issuer.publicKey).digest("hex"),
		};
		const file = join(out, "release.json");
		if (create) {
			writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
			writeFileSync(`${archive}.sha256`, `${data.sha256}  ${name}\n`);
		}
		assert.deepEqual(JSON.parse(read(file)), data);
		console.log(
			"Verified unsigned development candidate",
			relative(process.cwd(), archive),
			info.size,
			data.sha256,
		);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}
if (import.meta.main) {
	const packageDir = join(out, "VODLoot-win32-x64");
	const issuer = JSON.parse(read(".tools/tester-issuer.json"));
	await verifyFolder(packageDir, issuer);
	await verifyInstaller(packageDir, issuer);
}
