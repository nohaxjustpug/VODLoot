import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createPublicKey } from "node:crypto";
import {
	accessSync,
	constants,
	createReadStream,
	linkSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmdirSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { extractFile } from "@electron/asar";
import {
	FuseV1Options as F,
	FuseState,
	getCurrentFuseWire,
} from "@electron/fuses";
import { sign } from "@electron/osx-sign";

const here = import.meta.dirname;
const root = dirname(here);
const beta = join(root, ".tools/mac-beta/VODLoot-darwin-arm64/VODLoot.app");
const info = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));
const id = "com.vodloot.desktop.beta";
const helpers = ["node", ".tools/speech/whisper-cli"];
const run = (program, ...args) =>
	execFileSync(program, args, { encoding: "utf8", stdio: "pipe" }).trim();

export function developerId(identities, team) {
	assert.match(
		team ?? "",
		/^[A-Z0-9]{10}$/,
		"Set VODLOOT_TEAM_ID to your 10-character Apple team ID.",
	);
	const hashes = new Set();
	for (const line of identities.split("\n")) {
		const match =
			/^\s*\d+\) ([A-F0-9]{40}) "Developer ID Application: .+ \(([A-Z0-9]{10})\)"\s*$/.exec(
				line,
			);
		if (match?.[2] === team) hashes.add(match[1]);
	}
	assert.equal(
		hashes.size,
		1,
		"Expected exactly one valid Developer ID Application identity for the selected team.",
	);
	return [...hashes][0];
}

export function checkIssuer(issuer) {
	const { origin, publicKey } = issuer;
	assert.deepEqual(
		Object.keys(issuer).sort(),
		["origin", "publicKey"],
		"Only public issuer fields are allowed.",
	);
	assert.match(
		origin,
		/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
		"Expected a hosted HTTPS DNS origin.",
	);
	const url = new URL(origin);
	assert.equal(
		origin,
		"https://app.vodloot.com",
		"Use the approved VODLoot account origin.",
	);
	assert(
		url.origin === origin &&
			url.hostname.length <= 253 &&
			!/\.(?:localhost|local|internal|invalid|test|example)$/.test(
				url.hostname,
			),
		"Use a canonical hosted HTTPS origin.",
	);
	assert.match(
		publicKey,
		/^-----BEGIN PUBLIC KEY-----\r?\n/,
		"Only an Ed25519 public key belongs in the Mac app.",
	);
	const key = createPublicKey(publicKey);
	assert.equal(key.asymmetricKeyType, "ed25519");
	const pem = key.export({ type: "spki", format: "pem" });
	assert(
		publicKey.trim().replaceAll("\r\n", "\n") === pem.trim(),
		"Unexpected issuer key data.",
	);
	return { origin, publicLine: pem.split("\n")[1] };
}

export function checkBuild({ bundle, manifest, fuses, engine }, issuer) {
	assert.match(
		info.version,
		/^\d+\.\d+\.\d+$/,
		"Use a numeric release version.",
	);
	assert.equal(bundle, id, "Only the hosted beta bundle is eligible.");
	assert(
		manifest.name === "vodloot" &&
			manifest.productName === "VODLoot" &&
			manifest.main === "main.cjs" &&
			manifest.version === info.version &&
			manifest.qa === false &&
			manifest.licenseOrigin === issuer.origin,
		"Rebuild the licensed, non-QA beta with the configured account origin.",
	);
	assert(
		engine.includes(issuer.origin) &&
			engine.includes(issuer.publicLine) &&
			!/-----BEGIN [^-]*PRIVATE KEY-----/.test(engine),
		"The engine must contain the correct public issuer and no private key.",
	);
	for (const fuse of [
		F.RunAsNode,
		F.EnableNodeCliInspectArguments,
		F.EnableNodeOptionsEnvironmentVariable,
		F.GrantFileProtocolExtraPrivileges,
	])
		assert.equal(
			fuses[fuse],
			FuseState.DISABLE,
			"Release debug and privilege switches must be off.",
		);
	for (const fuse of [
		F.OnlyLoadAppFromAsar,
		F.EnableEmbeddedAsarIntegrityValidation,
	])
		assert.equal(
			fuses[fuse],
			FuseState.ENABLE,
			"Release ASAR protections must be on.",
		);
}

export function checkMetadata(names) {
	// Inspect names only. Never clear quarantine or rewrite the input application.
	assert(
		!/(?:^|: )com\.apple\.(?:FinderInfo|ResourceFork)$/m.test(names),
		"Rebuild the beta without Finder metadata or resource forks in the app.",
	);
}

export async function inspectApp(app, issuer) {
	assert(realpathSync(app) === app, "Use the real beta application directory.");
	checkMetadata(run("/usr/bin/xattr", "-rs", app));
	const resources = join(app, "Contents/Resources");
	const engine = join(resources, "engine");
	for (const name of helpers) {
		const path = join(engine, name);
		assert(
			realpathSync(path) === path && lstatSync(path).isFile(),
			"Unexpected engine helper path.",
		);
		accessSync(path, constants.X_OK);
	}
	run("/usr/bin/codesign", "--verify", "--deep", "--strict", app);
	checkBuild(
		{
			bundle: run(
				"/usr/bin/plutil",
				"-extract",
				"CFBundleIdentifier",
				"raw",
				join(app, "Contents/Info.plist"),
			),
			manifest: JSON.parse(
				extractFile(join(resources, "app.asar"), "package.json").toString(),
			),
			fuses: await getCurrentFuseWire(app),
			engine: readFileSync(join(engine, "engine.mjs"), "utf8"),
		},
		issuer,
	);
}

function needsJit(path) {
	return path.endsWith(".app") || path.endsWith("/engine/node");
}

export function signingOptions(path) {
	// Only processes running V8 need executable JIT pages. Never grant debugger,
	// unsigned memory or library validation exceptions to the entire application.
	return {
		hardenedRuntime: true,
		entitlements: join(here, needsJit(path) ? "jit.plist" : "native.plist"),
	};
}

export function verifyEntitlements(path, granted) {
	assert.deepEqual(
		granted,
		needsJit(path) ? { "com.apple.security.cs.allow-jit": true } : {},
		`Unexpected release permissions in ${path}`,
	);
}

export function readPermissions(xml) {
	// macOS can omit empty library entitlements. Missing app or Node JIT still fails.
	if (!xml.trim()) return {};
	return JSON.parse(
		execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"], {
			input: xml,
			encoding: "utf8",
			stdio: "pipe",
		}),
	);
}

export function verifySignature(details, team, disk = false) {
	assert(
		details.split("\n").includes(`TeamIdentifier=${team}`) &&
			/^Authority=Developer ID Application: /m.test(details) &&
			/^Timestamp=.+$/m.test(details),
		"Missing the expected Developer ID team or secure timestamp.",
	);
	if (!disk)
		assert(/flags=.*\bruntime\b/.test(details), "Hardened runtime is missing.");
}

function verify(file, team, disk = false) {
	run("/usr/bin/codesign", "--verify", "--strict", file);
	const result = spawnSync("/usr/bin/codesign", ["-d", "--verbose=4", file], {
		encoding: "utf8",
	});
	assert.equal(result.status, 0, "Could not inspect signature.");
	verifySignature(result.stderr, team, disk);
	if (disk) return;
	// Inspect what codesign embedded. The original Node distribution can carry
	// debugger and library validation exceptions that must not survive re-signing.
	const permissions = spawnSync(
		"/usr/bin/codesign",
		["-d", "--entitlements", "-", "--xml", file],
		{ encoding: "utf8" },
	);
	assert(
		permissions.status === 0 && !/^warning:/im.test(permissions.stderr),
		`Could not inspect embedded permissions in ${file}`,
	);
	verifyEntitlements(file, readPermissions(permissions.stdout));
}

async function signApp(app, identity, team) {
	const signed = new Set();
	await sign({
		app,
		identity,
		platform: "darwin",
		type: "distribution",
		version: info.devDependencies.electron,
		preAutoEntitlements: false,
		preEmbedProvisioningProfile: false,
		strictVerify: true,
		ignore(path) {
			// The bundle signs its main executable. Keep model, images and ASAR as sealed data.
			if (/\.app\/Contents\/MacOS\/[^/]+$/.test(path)) return true;
			return (
				!/\.(?:app|framework|dylib)$/.test(path) &&
				(lstatSync(path).mode & 0o111) === 0
			);
		},
		optionsForFile(path) {
			signed.add(path);
			return signingOptions(path);
		},
	});
	const frameworks = join(app, "Contents/Frameworks");
	for (const path of [
		app,
		...readdirSync(frameworks)
			.filter((name) => /\.(?:app|framework)$/.test(name))
			.map((name) => join(frameworks, name)),
		...helpers.map((name) => join(app, "Contents/Resources/engine", name)),
	])
		assert(signed.has(path), "Missing nested binary in signing plan.");
	for (const path of signed) verify(path, team);
}

export function notarize(image, profile, execute) {
	const reply = JSON.parse(
		execute(
			"/usr/bin/xcrun",
			"notarytool",
			"submit",
			image,
			"--keychain-profile",
			profile,
			"--wait",
			"--output-format",
			"json",
		),
	);
	assert.match(
		reply.id ?? "",
		/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
		"No valid Apple submission ID returned.",
	);
	assert.equal(
		reply.status,
		"Accepted",
		`Apple has not accepted submission ${reply.id}. Review the notary log.`,
	);
	execute("/usr/bin/xcrun", "stapler", "staple", image);
	execute("/usr/bin/xcrun", "stapler", "validate", image);
	execute("/usr/bin/hdiutil", "verify", image);
	execute(
		"/usr/sbin/spctl",
		"--assess",
		"--type",
		"open",
		"--context",
		"context:primary-signature",
		"--verbose=2",
		image,
	);
	return reply.id;
}

export function parseAction(args, approval) {
	if (args.length === 1 && args[0] === "check") return;
	assert(
		args.length === 2 && args[0] === "release" && isAbsolute(args[1]),
		"Use check or release /absolute/new-directory.",
	);
	assert.equal(
		approval,
		"YES",
		"Apple submission requires explicit VODLOOT_ALLOW_APPLE_SUBMISSION=YES.",
	);
	const output = resolve(args[1]);
	assert(
		!output.startsWith(root + sep) &&
			output !== root &&
			dirname(output) === realpathSync(dirname(output)),
		"Use a real destination outside this checkout.",
	);
	assert.throws(
		() => lstatSync(output),
		{ code: "ENOENT" },
		"Choose a new, unused output directory.",
	);
	return output;
}

async function release(output, { issuer, identity, profile, team }) {
	const stage = mkdtempSync(join(dirname(output), ".vodloot-sign-"));
	console.log("Private staging folder", stage);
	const app = join(stage, "VODLoot.app");
	const name = `VODLoot-${info.version}-arm64.dmg`;
	const image = join(stage, name);
	run("/usr/bin/ditto", beta, app);
	await inspectApp(app, issuer);
	console.log("Signing a private copy with Developer ID.");
	// osx-sign looks up codesign and security via PATH.
	const searchPath = process.env.PATH;
	try {
		process.env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
		await signApp(app, identity, team);
	} finally {
		process.env.PATH = searchPath;
	}
	await inspectApp(app, issuer);
	run("/bin/bash", join(here, "dmg.sh"), app, image);
	run(
		"/usr/bin/codesign",
		"--sign",
		identity,
		"--timestamp",
		"--identifier",
		`${id}.dmg`,
		image,
	);
	verify(image, team, true);
	console.log("Submitting the signed disk image to Apple.");
	const submission = notarize(image, profile, run);
	verify(image, team, true);
	const sha = createHash("sha256");
	for await (const chunk of createReadStream(image)) sha.update(chunk);
	const digest = sha.digest("hex");
	// No release path or service configuration changes on rejection or failed checks.
	mkdirSync(output, { mode: 0o700 });
	writeFileSync(
		join(output, "receipt.json"),
		`${JSON.stringify(
			{ name, sha256: digest, submission, team, origin: issuer.origin },
			null,
			2,
		)}\n`,
		{ flag: "wx", mode: 0o600 },
	);
	linkSync(image, join(output, name));
	unlinkSync(image);
	rmSync(app, { recursive: true });
	rmdirSync(stage);
	console.log("Verified installer", join(output, name));
	console.log("SHA-256", digest);
}

async function main() {
	const env = process.env;
	const output = parseAction(
		process.argv.slice(2),
		env.VODLOOT_ALLOW_APPLE_SUBMISSION,
	);
	const team = env.VODLOOT_TEAM_ID;
	const profile = env.VODLOOT_NOTARY_PROFILE;
	let identity, issuer;
	const failures = [];
	async function check(label, fn) {
		try {
			await fn();
			console.log("OK", label);
		} catch (e) {
			failures.push(label);
			console.error("BLOCKED", label, e.message.split("\n")[0]);
		}
	}
	await check("Apple Silicon Mac", () =>
		assert(
			process.platform === "darwin" && process.arch === "arm64",
			"Use an Apple Silicon release Mac.",
		),
	);
	for (const tool of ["notarytool", "stapler", "SetFile"])
		await check(tool, () => run("/usr/bin/xcrun", "--find", tool));
	await check("Gatekeeper", () =>
		assert.equal(
			run("/usr/sbin/spctl", "--status"),
			"assessments enabled",
			"Keep Gatekeeper enabled on the release Mac.",
		),
	);
	await check("Installer layout prerequisites", () =>
		run("python3", "-I", "-B", join(here, "installer-layout.py"), "check"),
	);
	await check("Chrome for installer artwork", () =>
		accessSync(
			env.CHROME_PATH ||
				"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			constants.X_OK,
		),
	);
	await check("Signing permissions", () => {
		for (const name of ["VODLoot.app", "whisper-cli"]) {
			const xml = readFileSync(signingOptions(name).entitlements, "utf8");
			verifyEntitlements(name, readPermissions(xml));
		}
	});
	await check("Developer ID Application", () => {
		const identities = run(
			"/usr/bin/security",
			"find-identity",
			"-v",
			"-p",
			"codesigning",
		);
		assert(
			identities.includes('"Developer ID Application: '),
			"No usable Developer ID Application signing identity found in Keychain.",
		);
		identity = developerId(identities, team);
	});
	await check("Notary profile name only", () =>
		assert.match(
			profile ?? "",
			/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/,
			"Set VODLOOT_NOTARY_PROFILE to a saved Keychain profile name.",
		),
	);
	await check("Public hosted issuer", () => {
		issuer = checkIssuer(
			JSON.parse(readFileSync(join(root, ".tools/tester-issuer.json"), "utf8")),
		);
	});
	await check("Licensed beta application", async () => {
		accessSync(beta);
		assert(issuer, "Configure the public hosted issuer first.");
		await inspectApp(beta, issuer);
	});
	if (failures.length)
		throw Error("Release blocked. No signing or Apple submission attempted.");
	if (!output) {
		console.log(
			"Local checks passed. Apple credentials, notarization and installation are still unverified.",
		);
		return;
	}
	await release(output, { issuer, identity, profile, team });
}

if (import.meta.main)
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
