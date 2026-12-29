import assert from "node:assert/strict";
import {
	createHash,
	generateKeyPairSync,
	randomBytes,
	randomUUID,
	sign,
} from "node:crypto";
import { once } from "node:events";
import {
	appendFileSync,
	chmodSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import test, { type TestContext } from "node:test";
import { deviceClient, verifyLicense } from "../desktop/license-client.mjs";
import { macInstaller } from "../server/distribution.ts";

const digest = (value: string | Buffer) =>
	createHash("sha256").update(value).digest("hex");
const day = 86400000;
const at = Date.UTC(2026, 11, 28);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const config = {
	origin: "https://127.0.0.1:44238",
	publicKey: publicKey.export({ type: "spki", format: "pem" }),
	ca: "test fixture with no network access",
};

function directory(t: TestContext) {
	const dir = realpathSync(
		mkdtempSync(join(tmpdir(), "vodloot-license-client-")),
	);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

function ticket(token: string, overrides: Record<string, unknown> = {}) {
	const encoded = Buffer.from(
		JSON.stringify({
			aud: "vodloot-desktop-test-v1",
			account: randomUUID(),
			plan: "pro",
			source: "tester",
			device: digest(token),
			issuedAt: at,
			expiresAt: at + day,
			...overrides,
		}),
	).toString("base64url");
	const signature = sign(null, Buffer.from(encoded), privateKey);
	return `${encoded}.${signature.toString("base64url")}`;
}

test("signed device access enforces issuer, plan, device and the offline time window", () => {
	const token = randomBytes(32).toString("hex");
	const validate = (text: string, now = at) =>
		verifyLicense(text, publicKey, token, now);
	for (const [plan, source] of [
		["pro", "tester"],
		["pro", "owner"],
		["pro", "subscription"],
		["starter", "subscription"],
		["trial", "trial"],
	]) {
		const access = ticket(token, { plan, source });
		assert.equal(validate(access)?.plan, plan);
		assert.equal(validate(access, at + day - 1)?.source, source);
		assert.equal(validate(access, at + day), null);
	}
	const original = ticket(token);
	const [payload, signature] = original.split(".");
	const altered = JSON.parse(Buffer.from(payload, "base64url").toString());
	altered.source = "owner";
	const edited = Buffer.from(JSON.stringify(altered)).toString("base64url");
	assert.equal(validate(`${edited}.${signature}`), null);
	assert.equal(validate(payload), null);
	assert.equal(validate(ticket(randomBytes(32).toString("hex"))), null);
	const alternate = generateKeyPairSync("ed25519").publicKey;
	assert.equal(verifyLicense(original, alternate, token, at), null);
	for (const overrides of [
		{ source: "trial" },
		{ plan: "starter" },
		{ plan: "unknown" },
		{ aud: "different-app" },
		{ expiresAt: at + day + 1 },
		{ issuedAt: at + 60001 },
		{ expiresAt: at },
	])
		assert.equal(validate(ticket(token, overrides)), null);
});

test("activation survives offline restarts until expiry and revocation removes the grant", async (t) => {
	const dir = directory(t);
	const path = join(dir, "activation.json");
	let clock = at;
	let status = 409;
	let credential = "";
	const code = "WXYZ2345JKLM";
	async function respond(_: unknown, route: string, token: string) {
		if (route === "start") {
			credential = token;
			return { status: 200, result: { code, expiresAt: clock + 600000 } };
		}
		assert.equal(route, "refresh");
		assert.equal(token, credential);
		if (!status) throw Error("Simulated offline");
		if (status !== 200) return { status, result: {} };
		return {
			status,
			result: {
				license: ticket(token, {
					issuedAt: clock,
					expiresAt: clock + day,
					source: "owner",
				}),
			},
		};
	}
	const open = () => deviceClient(dir, config, respond, () => clock);
	let app = open();
	assert.equal(app.current(), null);
	const pending = await app.status("start");
	assert.equal(pending.code, code);
	assert.match(credential, /^[a-f0-9]{64}$/);
	assert.equal(JSON.stringify(pending).includes(credential), false);
	assert.equal(statSync(path).mode & 0o777, 0o600);
	assert.equal((await open().status("refresh")).code, code);
	status = 200;
	const active = await app.status("refresh");
	assert.equal(active.linked, true);
	assert.equal(active.source, "owner");
	assert.equal(active.plan, "pro");
	assert.equal(active.code, undefined);
	assert.equal(JSON.stringify(active).includes(credential), false);
	assert.equal(JSON.stringify(active).includes("license"), false);
	clock += day - 1;
	for (status of [0, 503, 429]) {
		app = open();
		const view = await app.status("refresh");
		assert.equal(view.offline, true);
		assert.equal(view.plan, "pro");
		assert.equal(view.expiresAt, at + day);
	}
	clock++;
	assert.equal(app.current(), null);
	assert.equal((await app.status("refresh")).plan, "trial");
	status = 200;
	assert.equal((await app.status("refresh")).plan, "pro");
	status = 403;
	assert.equal((await app.status("refresh")).plan, "trial");
	assert.equal(open().current(), null);
	assert.equal(readFileSync(path, "utf8").includes(credential), false);
	chmodSync(path, 0o644);
	assert.throws(open, /Invalid device state/);
});

test("installer checks integrity and survives an interrupted download", async (t) => {
	const dir = directory(t);
	const file = join(dir, "VODLoot-0.2.0-arm64.dmg");
	const content = randomBytes(512 * 1024);
	writeFileSync(file, content);
	const saved = {
		VODLOOT_MAC_INSTALLER: process.env.VODLOOT_MAC_INSTALLER,
		VODLOOT_MAC_SHA256: process.env.VODLOOT_MAC_SHA256,
	};
	t.after(() => {
		for (const [key, value] of Object.entries(saved))
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
	});
	process.env.VODLOOT_MAC_INSTALLER = file;
	process.env.VODLOOT_MAC_SHA256 = digest("different image");
	assert.throws(() => macInstaller(process.cwd()), /verification failed/);
	process.env.VODLOOT_MAC_SHA256 = digest(content);
	const release = macInstaller(process.cwd()) ?? assert.fail("Missing release");
	t.after(() => release.close());
	assert.deepEqual(release.info, {
		name: "VODLoot-0.2.0-arm64.dmg",
		bytes: content.length,
		sha256: digest(content),
	});
	async function download(abort = false) {
		const chunks: Buffer[] = [];
		let status = 0;
		const response = Object.assign(
			new Writable({
				write(bytes, _encoding, done) {
					if (abort) return done(Error("Canceled by user"));
					chunks.push(bytes);
					done();
				},
			}),
			{
				writeHead(code: number) {
					status = code;
					return this;
				},
			},
		);
		const finished = once(response, "close");
		release.send(response as unknown as ServerResponse);
		if (abort) await assert.rejects(finished, /Canceled by user/);
		else await finished;
		return { status, bytes: Buffer.concat(chunks) };
	}
	await download(true);
	for (const result of await Promise.all([download(), download()])) {
		assert.equal(result.status, 200);
		assert.equal(result.bytes.equals(content), true);
	}
	appendFileSync(file, "changed");
	const changed = await download();
	assert.equal(changed.status, 503);
	assert.equal(changed.bytes.length, 0);
});

test("only the exact hosted issuer accepts public TLS, with no custom trust override", (t) => {
	const dir = directory(t);
	const { publicKey } = config;
	assert.doesNotThrow(() =>
		deviceClient(dir, { publicKey, origin: "https://app.vodloot.com" }),
	);
	assert.doesNotThrow(() =>
		deviceClient(dir, { ...config, origin: "https://localhost:44240" }),
	);
	assert.throws(() =>
		deviceClient(dir, { ...config, origin: "https://app.vodloot.com" }),
	);
	for (const origin of [
		"https://localhost:44240",
		"http://app.vodloot.com",
		"https://app.vodloot.com.example.com",
		"https://app.vodloot.com:443",
		"https://app.vodloot.com/",
		"https://example.com",
		"https://127.0.0.1:44238",
	])
		assert.throws(() => deviceClient(dir, { publicKey, origin }));
});
