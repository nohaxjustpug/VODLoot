// Run on encrypted storage. Exercise the strict VPS startup contract with
// Linux-style audio enabled on any host, before transferring a release.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHost } from "../server/host.ts";
import { testTls } from "../tests/test-tls.mjs";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "vl-issuer-probe-")));
let host;
try {
	const { cert, key } = testTls(scratch);
	const privateKey = join(scratch, "fixture.pem");
	writeFileSync(
		privateKey,
		generateKeyPairSync("ed25519").privateKey.export({
			type: "pkcs8",
			format: "pem",
		}),
		{ mode: 0o600 },
	);
	for (const key of [
		"VODLOOT_PRIVATE_ORIGIN",
		"VODLOOT_WINDOWS_INSTALLER",
		"VODLOOT_WINDOWS_SHA256",
		"VODLOOT_MAC_INSTALLER",
		"VODLOOT_MAC_SHA256",
	])
		delete process.env[key];
	Object.assign(process.env, {
		FIRSTCUT_BILLING: "off",
		FIRSTCUT_PORTABLE_AUDIO: "1",
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_TLS_CERT: cert,
		VODLOOT_LICENSE_KEY: privateKey,
		FIRSTCUT_ACCOUNT_DIR: join(scratch, "accounts"),
	});
	host = await startHost(0, undefined, "native", (req) =>
		["127.0.0.1:44238", "localhost:44240"].includes(req.headers.host),
	);
	const port = host.httpServer.address().port;
	async function probe(path, status, name = "127.0.0.1:44238") {
		const reply = await new Promise((resolve, reject) =>
			request(
				{
					path,
					port,
					hostname: "127.0.0.1",
					servername: "localhost",
					headers: { host: name, "sec-fetch-site": "same-origin" },
					ca: readFileSync(cert),
					agent: false,
					signal: AbortSignal.timeout(5000),
				},
				resolve,
			)
				.on("error", reject)
				.end(),
		);
		assert.equal(reply.statusCode, status, path);
		let data = "";
		for await (const chunk of reply) data += chunk;
		return data;
	}
	const mode = JSON.parse(await probe("/api/workspace-mode", 200));
	console.log("Account service settings", mode);
	assert.deepEqual(mode, { privateAccounts: true, licensing: true });
	await probe("/", 200);
	await probe("/", 200, "localhost:44240");
	await probe("/", 403, "invalid.example");
	for (const path of [
		"/api/transcribe/queue",
		"/api/account/projects",
		"/api/account/owner",
	])
		await probe(path, 404);
	await probe("/api/account/devices", 401);
	console.log(
		"PASS private host mode, allowed hosts, disabled media and billing, anonymous access denied.",
	);
} finally {
	await host?.close();
	rmSync(scratch, { recursive: true, force: true });
}
