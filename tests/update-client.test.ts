import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	createHash,
	generateKeyPairSync,
	randomBytes,
	sign,
} from "node:crypto";
import {
	linkSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import https, { type RequestOptions } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import test, { type TestContext } from "node:test";
import { createUpdater, verifyManifest } from "../desktop/update-client.cjs";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pin = publicKey.export({ type: "spki", format: "pem" });
const token = randomBytes(32).toString("hex");
const binary = randomBytes(150000);
const origin = "https://app.vodloot.com";
const version = "0.2.10";
const digest = (data: Buffer) =>
	createHash("sha256").update(data).digest("hex");

function manifest(mac = false, override: Record<string, unknown> = {}) {
	const release = override.version ?? version;
	return {
		aud: "vodloot-desktop-update-v1",
		channel: "beta",
		platform: mac ? "mac" : "windows",
		arch: mac ? "arm64" : "x64",
		version: release,
		name: `VODLoot-${release}-${mac ? "arm64.dmg" : "x64.exe"}`,
		bytes: binary.length,
		sha256: digest(binary),
		...override,
	};
}
function signed(data: object) {
	const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
	return {
		payload,
		signature: sign(null, Buffer.from(payload), privateKey).toString(
			"base64url",
		),
	};
}

function scratch(t: TestContext) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "vodloot-updater-")));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	return root;
}

function fixture(t: TestContext, mac = false) {
	const directory = scratch(t);
	const config = {
		directory,
		currentVersion: "0.2.9",
		publicKey: pin,
		platform: (mac ? "darwin" : "win32") as NodeJS.Platform,
		arch: mac ? "arm64" : "x64",
	};
	const updater = createUpdater(config);
	const cache = join(directory, "Updates");
	const data = manifest(mac);
	const requestLog: { url: string; options: RequestOptions; body: string }[] =
		[];
	const state = {
		check: Buffer.from(JSON.stringify(signed(data))),
		body: binary as Buffer,
		status: 200,
		headers: {} as Record<string, string | undefined>,
		complete: true,
	};
	t.mock.method(
		https,
		"request",
		(
			url: string,
			options: RequestOptions,
			reply: (source: Readable) => void,
		) => {
			const req = Object.assign(new PassThrough(), { setTimeout() {} });
			req.once("data", (bytes: Buffer) => {
				requestLog.push({ url, options, body: bytes.toString() });
				const download = url.endsWith("/download");
				const buffer = download ? state.body : state.check;
				const parts = [buffer.subarray(0, 50000), buffer.subarray(50000)];
				const source = Object.assign(Readable.from(parts), {
					headers: {
						"content-type": download
							? "application/octet-stream"
							: "application/json; charset=utf-8",
						"content-length": String(buffer.length),
						...state.headers,
					},
					complete: state.complete,
					statusCode: state.status,
				});
				reply(source);
			});
			return req;
		},
	);
	return { config, updater, cache, state, data, requestLog };
}

test("verify only the pinned beta release, version, architecture, name and size", () => {
	const data = manifest(),
		envelope = signed(data);
	assert.deepEqual(verifyManifest(envelope, pin, "windows"), data);
	assert.throws(() => verifyManifest(envelope, pin, "mac"));
	assert.throws(() =>
		verifyManifest(
			envelope,
			generateKeyPairSync("ed25519").publicKey.export({
				type: "spki",
				format: "pem",
			}),
			"windows",
		),
	);
	for (const replacement of [
		{ aud: "vodloot-desktop-test-v1" },
		{ channel: "stable" },
		{ arch: "arm64" },
		{ platform: "win32" },
		{ name: "../installer.exe" },
		{ version: "1.1.1-beta" },
		{ version: "1.01.1" },
		{ version: "9999999.0.1" },
		{ version: 1 },
		{ version: "1.2" },
		{ bytes: 0 },
		{ bytes: "100" },
		{ bytes: 0.1 },
		{ bytes: 512 * 1024 ** 2 + 1 },
		{ sha256: "f".repeat(63) },
		{ url: "https://example.com" },
	])
		assert.throws(() =>
			verifyManifest(signed(manifest(false, replacement)), pin, "windows"),
		);
	for (const replacement of [
		{ payload: signed(manifest(false, { version: "0.3.0" })).payload },
		{ signature: `${envelope.signature}=` },
		{ signature: "" },
		{ url: "https://example.invalid" },
		{ payload: "a".repeat(8192) },
	])
		assert.throws(() =>
			verifyManifest({ ...envelope, ...replacement }, pin, "windows"),
		);
});

test("only supported native targets and valid current versions can start", (t) => {
	const { config } = fixture(t);
	for (const override of [
		{ platform: "linux" as const },
		{ arch: "arm64" },
		{ currentVersion: "v0.2.9" },
		{ publicKey: "invalid" },
		{ directory: "relative" },
	])
		assert.throws(() => createUpdater({ ...config, ...override }));
});

for (const mac of [false, true])
	test(`${mac ? "Mac" : "Windows"} update checks, verifies, caches and revalidates the right package`, async (t) => {
		const { updater, data, requestLog, cache, config } = fixture(t, mac);
		const { name, bytes, sha256 } = data;
		const release = { name, version, bytes, sha256 };
		assert.deepEqual(await updater.check(token), release);
		const progress: number[] = [];
		const file = await updater.download(token, (got, size) => {
			assert.equal(size, bytes);
			progress.push(got);
		});
		assert.equal(file, join(cache, name));
		assert.equal(progress.at(-1), bytes);
		assert.ok(progress.length > 1);
		assert.deepEqual(readFileSync(file), binary);
		if (process.platform === "darwin")
			assert.match(
				execFileSync("/usr/bin/xattr", ["-p", "com.apple.quarantine", file], {
					encoding: "utf8",
				}),
				/^0083;[0-9a-f]+;VODLoot;/i,
			);
		if (process.platform === "win32")
			assert.match(
				readFileSync(`${file}:Zone.Identifier`, "utf8"),
				/^ZoneId=3\r?$/m,
			);
		assert.equal(await updater.verifiedPath(), file);
		assert.equal(await updater.download(token), file);
		assert.equal(requestLog.length, 2);
		for (const [n, { url, options, body }] of requestLog.entries()) {
			assert.equal(
				url,
				`${origin}/api/account/device/update${n ? "/download" : ""}`,
			);
			assert.equal(options.method, "POST");
			assert.equal(options.rejectUnauthorized, true);
			assert.equal(options.minVersion, "TLSv1.2");
			assert.equal(options.agent, false);
			assert.ok(options.signal instanceof AbortSignal);
			assert.deepEqual(JSON.parse(body), {
				token,
				platform: mac ? "mac" : "windows",
			});
			assert.deepEqual(options.headers, {
				Origin: origin,
				"Content-Type": "application/json",
				"Content-Length": Buffer.byteLength(body),
				"Accept-Encoding": "identity",
				Accept: n ? "application/octet-stream" : "application/json",
			});
		}
		const restarted = createUpdater(config);
		await assert.rejects(restarted.verifiedPath());
		await restarted.check(token);
		assert.equal(await restarted.verifiedPath(), file);
		writeFileSync(file, Buffer.alloc(bytes));
		await assert.rejects(restarted.verifiedPath());
		assert.equal(await restarted.download(token), file);
		assert.deepEqual(readFileSync(file), binary);
		writeFileSync(join(cache, "keep.txt"), "private");
		await restarted.clear();
		assert.deepEqual(readdirSync(cache), ["keep.txt"]);
		await assert.rejects(restarted.verifiedPath());
	});

test("no network request before device authorization and no reuse after access denial", async (t) => {
	const { updater, requestLog, state } = fixture(t);
	await assert.rejects(updater.check("no-token"), { code: "UPDATE_ACCESS" });
	await assert.rejects(updater.download(token));
	assert.equal(requestLog.length, 0);
	await updater.check(token);
	await assert.rejects(updater.download(randomBytes(32).toString("hex")));
	await updater.download(token);
	for (const status of [401, 403]) {
		state.status = status;
		await assert.rejects(updater.check(token), { code: "UPDATE_ACCESS" });
		await assert.rejects(updater.verifiedPath());
	}
});

test("no update for equal releases or a dormant feed, no rollback or conflicting reissue", async (t) => {
	const { updater, state } = fixture(t);
	state.status = 204;
	assert.equal(await updater.check(token), null);
	state.status = 200;
	state.check = Buffer.from(
		JSON.stringify(signed(manifest(false, { version: "0.2.9" }))),
	);
	assert.equal(await updater.check(token), null);
	state.check = Buffer.from(
		JSON.stringify(signed(manifest(false, { version: "0.1.50" }))),
	);
	await assert.rejects(updater.check(token), { code: "UPDATE_ROLLBACK" });
	state.check = Buffer.from(JSON.stringify(signed(manifest())));
	assert.equal((await updater.check(token))?.version, version);
	state.check = Buffer.from(
		JSON.stringify(signed(manifest(false, { sha256: "f".repeat(64) }))),
	);
	await assert.rejects(updater.check(token));
	state.check = Buffer.from(
		JSON.stringify(signed(manifest(false, { version: "0.2.9" }))),
	);
	await assert.rejects(updater.check(token), { code: "UPDATE_ROLLBACK" });
});

test("reject redirection, unexpected media types, missing signatures and oversized feeds", async (t) => {
	const { updater, state, requestLog } = fixture(t);
	const source = state.check;
	const invalid = [
		{ status: 302, headers: { location: "https://example.invalid" } },
		{ headers: { "content-type": "text/html" } },
		{ headers: { "content-encoding": "gzip" } },
		{ headers: { "content-length": "3" } },
		{ complete: false },
		{ check: Buffer.from("{}") },
		{ check: Buffer.from(JSON.stringify(manifest())) },
		{ check: Buffer.alloc(4097), headers: { "content-length": undefined } },
	];
	for (const override of invalid) {
		Object.assign(
			state,
			{ check: source, headers: {}, status: 200, complete: true },
			override,
		);
		await assert.rejects(updater.check(token));
	}
	assert.equal(requestLog.length, invalid.length);
});

test("stop interrupted, redirected, truncated, oversized or corrupt transfers before handoff", async (t) => {
	const { updater, cache, state } = fixture(t);
	await updater.check(token);
	const header = { "content-length": String(binary.length) };
	for (const override of [
		{ status: 307, headers: { location: "https://example.invalid" } },
		{ status: 403 },
		{ headers: { "content-length": undefined } },
		{ body: binary.subarray(1), headers: header },
		{ complete: false },
		{ body: Buffer.concat([binary, Buffer.of(0)]), headers: header },
		{ body: Buffer.alloc(binary.length) },
	]) {
		Object.assign(
			state,
			{ status: 200, headers: {}, body: binary, complete: true },
			override,
		);
		await assert.rejects(updater.download(token));
		assert.deepEqual(readdirSync(cache), []);
	}
	state.body = binary;
	const controller = new AbortController();
	const transfer = updater.download(
		token,
		() => controller.abort(),
		controller.signal,
	);
	await assert.rejects(updater.check(token));
	await assert.rejects(transfer);
	assert.deepEqual(readdirSync(cache), []);
});

test(
	"an unrelated file, directory link or hard link cannot be updated or launched",
	{ skip: process.platform === "win32" },
	async (t) => {
		const { config, cache, data, updater } = fixture(t);
		const other = join(config.directory, "foreign");
		mkdirSync(other);
		await updater.check(token);
		symlinkSync(other, cache);
		await assert.rejects(updater.download(token));
		assert.deepEqual(readdirSync(other), []);
		unlinkSync(cache);
		mkdirSync(cache, { mode: 0o700 });
		const file = join(cache, data.name);
		const sensitive = join(other, "data");
		writeFileSync(sensitive, "keep me", { mode: 0o600 });
		symlinkSync(sensitive, file);
		await assert.rejects(updater.download(token));
		await assert.rejects(updater.clear());
		unlinkSync(file);
		linkSync(sensitive, file);
		await assert.rejects(updater.download(token));
		await assert.rejects(updater.clear());
		assert.equal(readFileSync(sensitive, "utf8"), "keep me");
	},
);

test("offline publisher accepts protected file or stdin, checks both platforms, refuses wrong keys and overwrite", (t) => {
	const root = scratch(t),
		pub = join(root, "pub.pem"),
		key = join(root, "private.pem");
	const secret = privateKey.export({ type: "pkcs8", format: "pem" });
	writeFileSync(pub, pin);
	writeFileSync(key, secret, { mode: 0o600 });
	function publish(input: string, file: string, out: string) {
		const run = spawnSync(
			process.execPath,
			["desktop/publish-update.cjs", input, pub, file, out],
			{ input: input === "-" ? secret : undefined, encoding: "utf8" },
		);
		assert.ok(!run.stderr.includes("PRIVATE KEY"));
		return run.status;
	}
	for (const mac of [false, true]) {
		const data = manifest(mac),
			file = join(root, data.name),
			out = `${file}.json`;
		writeFileSync(file, binary);
		assert.equal(
			publish(mac || process.platform === "win32" ? "-" : key, file, out),
			0,
		);
		const envelope = JSON.parse(readFileSync(out, "utf8"));
		assert.deepEqual(
			verifyManifest(envelope, pin, mac ? "mac" : "windows"),
			data,
		);
		assert.notEqual(publish("-", file, out), 0);
	}
	const win = join(root, manifest().name);
	writeFileSync(
		pub,
		generateKeyPairSync("ed25519").publicKey.export({
			type: "spki",
			format: "pem",
		}),
	);
	assert.notEqual(publish("-", win, join(root, "untrusted.json")), 0);
	assert.ok(!readdirSync(root).includes("untrusted.json"));
});
