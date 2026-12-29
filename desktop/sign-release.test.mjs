import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { FuseV1Options as F, FuseState } from "@electron/fuses";
import {
	checkBuild,
	checkIssuer,
	checkMetadata,
	developerId,
	notarize,
	parseAction,
	readPermissions,
	signingOptions,
	verifyEntitlements,
	verifySignature,
} from "./sign-release.mjs";

const team = "A1B2C3D4E5";
const name = `Developer ID Application: Test Developer (${team})`;
const hash = "F".repeat(40);
const good = `  1) ${hash} "${name}"`;
const pair = generateKeyPairSync("ed25519");
const publicKey = pair.publicKey.export({ type: "spki", format: "pem" });
const origin = "https://app.vodloot.com";

test("offline check cannot select release and submission requires explicit opt-in", () => {
	assert.equal(parseAction(["check"], "YES"), undefined);
	for (const args of [
		[],
		["release"],
		["release", "relative"],
		["check", "extra"],
		["release", import.meta.dirname],
	])
		assert.throws(() => parseAction(args, "YES"));
	assert.throws(() => parseAction(["release", "/output"]));
});

test("one valid Developer ID Application for this team is required", () => {
	assert.equal(developerId(good, team), hash);
	for (const line of [
		"",
		good.replace("Application", "Installer"),
		good.replace("Developer ID", "Apple Development"),
		good.replace(team, "X".repeat(10)),
		`${good} (expired)`,
		`${good}\n${good.replace(hash, "A".repeat(40))}`,
	])
		assert.throws(() => developerId(line, team));
	assert.throws(() => developerId(good, ""));
});

test("public issuer rejects local URLs, test domains, custom trust and private keys", () => {
	for (const value of [
		"https://127.0.0.1",
		"https://localhost",
		"https://a.localhost",
		"https://a.test",
		"https://other.example.com",
		"https://a.local",
		"https://a.com:443",
		"http://a.com",
		"https://a.com/",
		"https://user@a.com",
		"https://a.com?a",
	])
		assert.throws(() => checkIssuer({ origin: value, publicKey }));
	assert.throws(() => checkIssuer({ origin, publicKey, ca: "development" }));
	assert.throws(() =>
		checkIssuer({
			origin,
			publicKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }),
		}),
	);
	assert.throws(() =>
		checkIssuer({ origin, publicKey: publicKey + publicKey }),
	);
});

test("only the hosted, non-debug beta with matching issuer and protected ASAR passes", () => {
	const issuer = checkIssuer({ origin, publicKey });
	const manifest = {
		licenseOrigin: origin,
		qa: false,
		main: "main.cjs",
		version: JSON.parse(readFileSync(join(import.meta.dirname, "package.json")))
			.version,
		name: "vodloot",
		productName: "VODLoot",
	};
	const fuses = {
		[F.RunAsNode]: FuseState.DISABLE,
		[F.EnableNodeOptionsEnvironmentVariable]: FuseState.DISABLE,
		[F.EnableNodeCliInspectArguments]: FuseState.DISABLE,
		[F.GrantFileProtocolExtraPrivileges]: FuseState.DISABLE,
		[F.OnlyLoadAppFromAsar]: FuseState.ENABLE,
		[F.EnableEmbeddedAsarIntegrityValidation]: FuseState.ENABLE,
	};
	const valid = {
		bundle: "com.vodloot.desktop.beta",
		manifest,
		fuses,
		engine: origin + publicKey,
	};
	checkBuild(valid, issuer);
	for (const patch of [
		{ bundle: "com.vodloot.desktop.preview" },
		{ bundle: "com.vodloot.desktop.licensedtest" },
		{ manifest: { ...manifest, qa: true } },
		{ manifest: { ...manifest, licenseOrigin: "https://another.com" } },
		{ engine: origin },
		{ engine: publicKey },
		{ engine: `${valid.engine}-----BEGIN PRIVATE KEY-----` },
	])
		assert.throws(() => checkBuild({ ...valid, ...patch }, issuer));
	for (const [key, value] of Object.entries(fuses))
		assert.throws(() =>
			checkBuild(
				{
					...valid,
					fuses: {
						...fuses,
						[key]:
							value === FuseState.ENABLE ? FuseState.DISABLE : FuseState.ENABLE,
					},
				},
				issuer,
			),
		);
});

test("runtime and timestamp are verified, JIT is limited to V8 processes", () => {
	for (const path of [
		"VODLoot.app",
		"Helper.app",
		"/engine/node",
		"/engine/.tools/speech/whisper-cli",
		"lib.dylib",
	]) {
		const options = signingOptions(path);
		assert(options.hardenedRuntime);
		const plist = readFileSync(options.entitlements, "utf8");
		const keys = Array.from(plist.matchAll(/<key>(.+)<\/key>/g), (m) => m[1]);
		assert.deepEqual(
			keys,
			path.endsWith(".app") || path.endsWith("/node")
				? ["com.apple.security.cs.allow-jit"]
				: [],
		);
	}
	const valid = `Authority=${name}\nTeamIdentifier=${team}\nTimestamp=today\nflags=0x10000(runtime)`;
	verifySignature(valid, team);
	for (const value of [
		"TeamIdentifier",
		"Developer ID Application",
		"Timestamp",
		"runtime",
	])
		assert.throws(() => verifySignature(valid.replace(value, "missing"), team));
	verifySignature(valid.replace("runtime", ""), team, true);
});

test("staged app metadata is checked without stripping quarantine", () => {
	checkMetadata("");
	checkMetadata(
		"VODLoot.app: com.apple.quarantine\nHelper.app: com.apple.provenance",
	);
	for (const attribute of ["com.apple.FinderInfo", "com.apple.ResourceFork"]) {
		assert.throws(() => checkMetadata(attribute));
		assert.throws(() =>
			checkMetadata(`path with space: ${attribute}\napp: com.apple.quarantine`),
		);
	}
});

test("signed executables must carry exactly the intended permissions", () => {
	const jit = { "com.apple.security.cs.allow-jit": true };
	for (const path of [
		"VODLoot.app",
		"VODLoot Helper (Renderer).app",
		"/engine/node",
	]) {
		verifyEntitlements(path, jit);
		for (const extra of [
			"get-task-allow",
			"cs.disable-library-validation",
			"cs.allow-unsigned-executable-memory",
			"cs.allow-dyld-environment-variables",
			"cs.disable-executable-page-protection",
		]) {
			assert.throws(() =>
				verifyEntitlements(path, {
					...jit,
					[`com.apple.security.${extra}`]: true,
				}),
			);
		}
		assert.throws(() => verifyEntitlements(path, {}));
		assert.throws(() =>
			verifyEntitlements(path, { "com.apple.security.cs.allow-jit": false }),
		);
	}
	for (const path of [
		"whisper-cli",
		"Electron Framework.framework",
		"libffmpeg.dylib",
	]) {
		verifyEntitlements(path, readPermissions(""));
		assert.throws(() => verifyEntitlements(path, jit));
	}
});

test(
	"Apple's plist reader decodes actual release permission files and rejects malformed XML",
	{ skip: process.platform !== "darwin" },
	() => {
		for (const path of ["/engine/node", "whisper-cli"]) {
			const xml = readFileSync(signingOptions(path).entitlements, "utf8");
			verifyEntitlements(path, readPermissions(xml));
		}
		assert.throws(() => readPermissions("<plist>"));
	},
);

const id = "00000000-1111-2222-3333-444444444444";
test("only the outer image is submitted, then stapled and assessed, using simulated commands", () => {
	const calls = [];
	const image = "/private/Release Build.dmg";
	const result = notarize(image, "test-only", (...args) => {
		calls.push(args);
		return JSON.stringify({ id, status: "Accepted" });
	});
	assert.equal(result, id);
	assert.deepEqual(calls[0], [
		"/usr/bin/xcrun",
		"notarytool",
		"submit",
		image,
		"--keychain-profile",
		"test-only",
		"--wait",
		"--output-format",
		"json",
	]);
	assert.deepEqual(
		calls.slice(1).map((call) => call.slice(0, 3)),
		[
			["/usr/bin/xcrun", "stapler", "staple"],
			["/usr/bin/xcrun", "stapler", "validate"],
			["/usr/bin/hdiutil", "verify", image],
			["/usr/sbin/spctl", "--assess", "--type"],
		],
	);
	assert(calls.every((args) => args.includes(image)));
});

test("failed or incomplete notarization stops before staple, assessment errors propagate", () => {
	for (const value of [
		"invalid",
		JSON.stringify({ status: "Accepted" }),
		...["Invalid", "Rejected", "In Progress"].map((status) =>
			JSON.stringify({ id, status }),
		),
	]) {
		let calls = 0;
		assert.throws(() =>
			notarize("disk", "test-only", () => {
				calls++;
				return value;
			}),
		);
		assert.equal(calls, 1);
	}
	for (const fail of ["staple", "validate", "verify", "--assess"]) {
		assert.throws(
			() =>
				notarize("disk", "test-only", (...args) => {
					if (args.includes(fail)) throw Error("simulation");
					return JSON.stringify({ id, status: "Accepted" });
				}),
			/simulation/,
		);
	}
});
