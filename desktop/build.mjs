import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, X509Certificate } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FuseV1Options as F, FuseVersion, flipFuses } from "@electron/fuses";
import { packager } from "@electron/packager";
import { build as bundle } from "esbuild";
import { build } from "vite";
import { ownerFootage } from "./owner-footage.mjs";

const windows = process.argv.includes("--windows");
const qa = process.argv.includes("--qa");
const licensed =
	process.env.VODLOOT_LICENSED === "1" || process.argv.includes("--licensed");
const beta = process.argv.includes("--beta");
// A release without the reviewed library is incomplete. Keep source-only
// previews usable with personal uploads when the media is not installed.
const pack =
	beta || qa || existsSync(".tools/starter-024/choices.json")
		? ownerFootage()
		: undefined;
const clipDefine = {
	__VODLOOT_OWNER_CLIPS__: JSON.stringify(pack?.clips ?? []),
};
const interserver = process.argv.includes("--interserver");
assert(
	!(beta || interserver) || (licensed && !qa && beta !== interserver),
	"Use --licensed with exactly one release target. Keep QA separate.",
);
assert(
	!windows || (licensed && beta && !qa && !interserver),
	"Windows requires the licensed beta target.",
);
const profile = beta ? "tester" : interserver ? "interserver" : "desktop";
const issuer = licensed
	? JSON.parse(readFileSync(`.tools/${profile}-issuer.json`, "utf8"))
	: null;
if (licensed) {
	if (beta) {
		const { checkIssuer } = await import("./sign-release.mjs");
		checkIssuer(issuer);
		assert.equal(issuer.origin, "https://app.vodloot.com");
	} else {
		assert.equal(
			issuer.origin,
			interserver ? "https://localhost:44240" : "https://127.0.0.1:44238",
		);
		if (qa) issuer.origin = "https://127.0.0.1:44239";
		if (interserver) issuer.origin = "https://127.0.0.1:44240";
		if (interserver)
			issuer.ca = readFileSync("../.firstcut-tls/localhost.crt", "utf8");
		const cert = new X509Certificate(issuer.ca);
		assert.equal(cert.checkIP("127.0.0.1"), "127.0.0.1");
		if (interserver) assert.equal(cert.checkHost("localhost"), "localhost");
	}
	assert.equal(createPublicKey(issuer.publicKey).asymmetricKeyType, "ed25519");
}
const info = JSON.parse(readFileSync("desktop/package.json", "utf8"));
assert.equal(process.platform, "darwin");
assert.equal(process.arch, "arm64");
assert.equal(
	createHash("sha256")
		.update(readFileSync(".tools/speech/model.bin"))
		.digest("hex"),
	"a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002",
);
const root = resolve(".tools");
const win = join(root, "windows");
if (windows) {
	const remote = JSON.parse(
		readFileSync(join(root, "interserver-issuer.json"), "utf8"),
	);
	assert.equal(
		issuer.publicKey,
		remote.publicKey,
		"Verify the hosted signing identity.",
	);
}
const stage = await mkdtemp(join(root, "desktop-stage-"));
const source = join(stage, "source"),
	engine = join(stage, "engine");
const out = join(
	root,
	windows
		? "windows-beta"
		: qa
			? "mac-qa"
			: beta
				? "mac-beta"
				: interserver
					? "mac-interserver"
					: "mac-release",
);
const bin = ".tools/node-v24.12.0-darwin-arm64";
const speech = join(engine, ".tools", "speech");
function sign(file) {
	execFileSync("/usr/bin/codesign", [
		"--force",
		"--sign",
		"-",
		"--timestamp=none",
		file,
	]);
}
try {
	await mkdir(speech, { recursive: true });
	await mkdir(source);
	await copyFile("desktop/main.cjs", join(source, "main.cjs"));
	for (const file of [
		"update-client.cjs",
		"update-flow.cjs",
		"update-key.json",
	]) {
		await copyFile(join("desktop", file), join(source, file));
	}
	await copyFile(
		"desktop/media-preload.cjs",
		join(source, "media-preload.cjs"),
	);
	await copyFile(
		"desktop/protected-key.cjs",
		join(source, "protected-key.cjs"),
	);
	await writeFile(
		join(source, "package.json"),
		JSON.stringify({
			name: "vodloot",
			productName: "VODLoot",
			appId: beta ? "com.vodloot.desktop.beta" : undefined,
			version: info.version,
			main: "main.cjs",
			licenseOrigin: issuer?.origin,
			qa,
		}),
	);
	await build({
		configFile: false,
		define: clipDefine,
		base: "/",
		plugins: [
			{
				name: "desktop-entry",
				transformIndexHtml: {
					order: "pre",
					handler: (html) =>
						html
							.replace("./src/ui.ts", "./desktop/entry.ts")
							.replace(/<title>.*?<\/title>/, "<title>VODLoot</title>"),
				},
			},
		],
		build: {
			outDir: join(engine, "dist"),
			emptyOutDir: false,
			assetsInlineLimit: 0,
		},
	});
	const reelDir = join(engine, "dist", "backgrounds");
	await mkdir(reelDir);
	if (pack) {
		for (const clip of pack.clips) {
			for (const ext of ["jpg", "mp4"]) {
				const name = `${clip.id}.${ext}`;
				await copyFile(join(pack.folder, name), join(reelDir, name));
			}
		}
		console.log(
			"Included Mega Ramp and Parkour backgrounds",
			pack.clips.length,
		);
	}
	const { metafile } = await bundle({
		metafile: true,
		define: {
			...clipDefine,
			__VODLOOT_ISSUER__: JSON.stringify(
				issuer
					? {
							origin: issuer.origin,
							...(beta
								? {}
								: { ca: new X509Certificate(issuer.ca).toString() }),
							publicKey: createPublicKey(issuer.publicKey).export({
								type: "spki",
								format: "pem",
							}),
						}
					: null,
			),
		},
		plugins: [
			{
				name: "desktop-offline",
				setup(builder) {
					builder.onLoad({ filter: /[/]server[/]stripe-test\.ts$/ }, () => ({
						contents:
							'export function stripeProvider() { throw new Error("Payments are disabled in the offline preview."); }',
						loader: "js",
					}));
				},
			},
		],
		entryPoints: ["desktop/engine.mjs"],
		bundle: true,
		platform: "node",
		format: "esm",
		target: "node24",
		outfile: join(engine, "engine.mjs"),
		legalComments: "inline",
	});
	assert(
		!Object.keys(metafile.inputs).some((name) =>
			name.includes("node_modules/stripe/"),
		),
		"Keep Stripe on the account service",
	);
	for (const [from, to] of [
		...(windows
			? [
					[join(win, "node-v24.12.0-win-x64/node.exe"), "node.exe"],
					[join(win, "node-v24.12.0-win-x64/LICENSE"), "Node-LICENSE"],
					[
						join(win, "build/bin/whisper-cli.exe"),
						".tools/speech/whisper-cli.exe",
					],
					[
						join(win, "build-avx2/bin/whisper-cli.exe"),
						".tools/speech/whisper-avx2.exe",
					],
					[
						join(win, "build-avx2/bin/whisper-capabilities.exe"),
						".tools/speech/whisper-capabilities.exe",
					],
					[
						join(win, "llvm-mingw-20261215-ucrt-macos-universal/LICENSE.TXT"),
						"LLVM-LICENSE",
					],
					[join(win, "makensis/3.13/share/nsis/COPYING"), "NSIS-LICENSE"],
				]
			: [
					[join(bin, "bin/node"), "node"],
					[join(bin, "LICENSE"), "Node-LICENSE"],
					[
						beta || qa
							? ".tools/mac-speech/metal/bin/whisper-cli"
							: ".tools/speech/whisper-cli",
						".tools/speech/whisper-cli",
					],
				]),
		[".tools/speech/model.bin", ".tools/speech/model.bin"],
		[".tools/speech/whisper.cpp-LICENSE", "whisper.cpp-LICENSE"],
		["desktop/node_modules/electron/LICENSE", "Electron-LICENSE"],
		[
			"desktop/node_modules/electron/dist/LICENSES.chromium.html",
			"Chromium-LICENSES.html",
		],
		["node_modules/mediabunny/LICENSE", "Mediabunny-LICENSE"],
		["desktop/THIRD-PARTY.txt", "THIRD-PARTY.txt"],
	])
		await copyFile(from, join(engine, to));
	if (!windows) {
		sign(join(engine, "node"));
		sign(join(speech, "whisper-cli"));
	} else {
		execFileSync("/usr/bin/sips", [
			"-s",
			"format",
			"ico",
			"--resampleWidth",
			"256",
			join(root, "desktop-art/VODLoot.png"),
			"--out",
			join(win, "VODLoot.ico"),
		]);
	}
	const [folder] = await packager({
		dir: source,
		tmpdir: stage,
		name: "VODLoot",
		appBundleId: beta
			? "com.vodloot.desktop.beta"
			: interserver
				? "com.vodloot.desktop.privatehost"
				: licensed
					? "com.vodloot.desktop.licensedtest"
					: "com.vodloot.desktop.preview",
		appVersion: info.version,
		out,
		overwrite: true,
		platform: windows ? "win32" : "darwin",
		arch: windows ? "x64" : "arm64",
		...(!windows
			? {
					download: {
						checksums: JSON.parse(
							readFileSync(
								"desktop/node_modules/electron/checksums.json",
								"utf8",
							),
						),
					},
				}
			: {}),
		...(windows
			? {
					electronZipDir: win,
					win32metadata: {
						CompanyName: "VODLoot",
						FileDescription: "VODLoot Desktop Beta",
						"requested-execution-level": "asInvoker",
					},
				}
			: {}),
		electronVersion: info.devDependencies.electron,
		asar: true,
		prune: false,
		extraResource: [engine],
		icon: windows
			? join(win, "VODLoot.ico")
			: join(root, "desktop-art/VODLoot.icns"),
		darwinDarkModeSupport: true,
		extendInfo: {
			...(!windows && beta ? { LSMinimumSystemVersion: "14.0" } : {}),
			LSApplicationCategoryType: "public.app-category.video",
			NSHighResolutionCapable: true,
		},
	});
	const app = join(folder, windows ? "VODLoot.exe" : "VODLoot.app");
	if (!windows)
		assert.deepEqual(
			readFileSync(join(root, "desktop-art/VODLoot.icns")),
			readFileSync(join(app, "Contents/Resources/electron.icns")),
		);
	await flipFuses(app, {
		version: FuseVersion.V1,
		[F.RunAsNode]: false,
		[F.EnableNodeOptionsEnvironmentVariable]: false,
		[F.EnableNodeCliInspectArguments]: qa,
		[F.OnlyLoadAppFromAsar]: true,
		[F.EnableEmbeddedAsarIntegrityValidation]: true,
		[F.GrantFileProtocolExtraPrivileges]: false,
	});
	if (windows) {
		const { buildInstaller } = await import("./windows-installer.mjs");
		await buildInstaller(folder, issuer);
	} else {
		if (beta)
			execFileSync("/usr/bin/plutil", [
				"-replace",
				"LSMinimumSystemVersion",
				"-string",
				"14.0",
				join(app, "Contents/Info.plist"),
			]);
		execFileSync("/usr/bin/codesign", [
			"--force",
			"--deep",
			"--sign",
			"-",
			"--timestamp=none",
			app,
		]);
		execFileSync("/usr/bin/codesign", ["--verify", "--strict", "--deep", app]);
		console.log(`Verified local ${qa ? "test" : "preview"} bundle`, app);
	}
} finally {
	await rm(stage, { recursive: true, force: true });
}
