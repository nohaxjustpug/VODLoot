// A Mac-only private rehearsal. The browser uses its already trusted development
// identity. The second TLS connection is pinned to the certificate read over SSH.
import assert from "node:assert/strict";
import { createPublicKey, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { resolve } from "node:path";
import { checkServerIdentity } from "node:tls";
import { localTls } from "../server/workspace.ts";

const file = ".tools/interserver-issuer.json";
const name = "localhost:44240";
const browserHost = "127.0.0.1:44240";
const browserOrigin = `https://${browserHost}`;
const origin = `https://${name}`;

export function pins(output) {
	function pem(kind) {
		const found = [
			...output.matchAll(
				new RegExp(`^VODLOOT_${kind}_B64=([a-zA-Z0-9+/=]+)\\r?$`, "gm"),
			),
		];
		if (found.length !== 1)
			throw Error(
				"Service identity unavailable. Check the preceding server result.",
			);
		return Buffer.from(found[0][1], "base64").toString("ascii");
	}
	const ca = pem("TLS_CERT");
	const publicKey = pem("LICENSE_PUBLIC");
	const cert = new X509Certificate(ca);
	assert.equal(cert.checkHost("localhost"), "localhost");
	assert.equal(cert.checkIP("127.0.0.1"), "127.0.0.1");
	assert.equal(cert.toString().trim(), ca.trim());
	assert(
		Date.parse(cert.validTo) > Date.now() &&
			Date.parse(cert.validFrom) <= Date.now(),
	);
	const key = createPublicKey(publicKey);
	assert.equal(key.asymmetricKeyType, "ed25519");
	assert.equal(key.export({ type: "spki", format: "pem" }), publicKey);
	return { origin, ca, publicKey };
}

export function forward(socketPath, ca, local) {
	const pinned = new X509Certificate(ca).fingerprint256;
	const bridge = createServer(
		{
			...local,
			minVersion: "TLSv1.2",
			headersTimeout: 10000,
			requestTimeout: 30000,
		},
		(req, res) => {
			if (
				req.headers.host !== browserHost ||
				req.headersDistinct.host?.length !== 1 ||
				(req.headersDistinct.origin?.length ?? 0) > 1 ||
				(req.headers.origin !== undefined &&
					req.headers.origin !== browserOrigin) ||
				(req.method === "POST" && req.headers.origin !== browserOrigin) ||
				!["GET", "POST", "HEAD"].includes(req.method) ||
				!/^\/(?!\/)/.test(req.url)
			) {
				res.writeHead(403).end();
				return;
			}
			// Validate the exact browser origin before mapping to the fixed
			// upstream. Never copy a caller-provided forwarded host or origin.
			const headers = { host: name };
			if (req.headers.origin === browserOrigin) headers.origin = origin;
			for (const h of [
				"sec-fetch-site",
				"content-type",
				"x-firstcut-account",
				"accept",
			]) {
				if (req.headers[h] !== undefined) headers[h] = req.headers[h];
			}
			const cookies = req.headers.cookie
				?.split(";")
				.map((c) => c.trim())
				.filter((c) => /^vodloot_vps_session=[a-f0-9]{64}$/.test(c));
			if (cookies?.length === 1)
				headers.cookie = cookies[0].replace(
					/^vodloot_vps_session=/,
					"vodloot_license_session=",
				);
			const hop = request(
				{
					socketPath,
					servername: "localhost",
					hostname: "localhost",
					method: req.method,
					path: req.url,
					headers,
					agent: false,
					ca,
					rejectUnauthorized: true,
					minVersion: "TLSv1.2",
					checkServerIdentity: (host, cert) =>
						checkServerIdentity(host, cert) ??
						(cert.fingerprint256 === pinned
							? undefined
							: Error("Unexpected service identity.")),
					signal: AbortSignal.timeout(30000),
				},
				(upstream) => {
					const headers = { ...upstream.headers };
					for (const key of ["transfer-encoding", "keep-alive", "connection"])
						delete headers[key];
					if (headers["set-cookie"])
						headers["set-cookie"] = headers["set-cookie"]
							.filter((value) =>
								/^vodloot_license_session=(?:[a-f0-9]{64})?; HttpOnly; SameSite=Strict; Path=\/api\/; Max-Age=\d+; Secure$/.test(
									value,
								),
							)
							.map((value) =>
								value.replace(
									/^vodloot_license_session=/,
									"vodloot_vps_session=",
								),
							);
					res.writeHead(upstream.statusCode, headers);
					upstream.on("error", () => res.destroy());
					upstream.pipe(res);
				},
			);
			res.on("close", () => hop.destroy());
			hop.on("error", () => {
				if (!res.headersSent)
					res.writeHead(502, { "cache-control": "no-store" });
				res.end();
			});
			req.pipe(hop);
		},
	);
	return bridge;
}
async function check(ca, path, status) {
	const response = await new Promise((accept, reject) => {
		request(
			{
				hostname: "127.0.0.1",
				port: 44240,
				path,
				headers: { host: browserHost, "sec-fetch-site": "same-origin" },
				ca,
				agent: false,
				servername: "localhost",
				signal: AbortSignal.timeout(8000),
			},
			accept,
		)
			.on("error", reject)
			.end();
	});
	assert.equal(
		response.statusCode,
		status,
		"Unexpected account service response",
	);
	let result = "";
	for await (const chunk of response) {
		result += chunk;
		assert(result.length < 16384);
	}
	return result;
}

async function run() {
	process.umask(0o077);
	const [action, socketPath, ready] = process.argv.slice(2);
	if (action === "capture") {
		let output = "";
		for await (const chunk of process.stdin) {
			process.stdout.write(chunk);
			output = (output + chunk.toString()).slice(-16384);
		}
		const identity = pins(output);
		if (existsSync(file)) {
			const current = JSON.parse(readFileSync(file, "utf8"));
			if (
				current.ca !== identity.ca ||
				current.publicKey !== identity.publicKey ||
				current.origin !== origin
			)
				throw Error(
					"Service identity changed. Stopped without replacing the saved identity.",
				);
		} else
			writeFileSync(file, JSON.stringify(identity), {
				mode: 0o600,
				flag: "wx",
			});
		return;
	}
	assert(action === "serve" && lstatSync(socketPath).isSocket());
	const remote = JSON.parse(readFileSync(file, "utf8"));
	assert.equal(remote.origin, origin);
	process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
	process.env.FIRSTCUT_TLS_KEY = resolve("../.firstcut-tls/localhost.key");
	process.env.FIRSTCUT_TLS_CERT = resolve("../.firstcut-tls/localhost.crt");
	const local = localTls();
	const bridge = forward(socketPath, remote.ca, local);
	bridge.listen(44240, "127.0.0.1");
	await once(bridge, "listening");
	try {
		const mode = JSON.parse(
			await check(local.cert, "/api/workspace-mode", 200),
		);
		assert.deepEqual(mode, { privateAccounts: true, licensing: true });
		await check(local.cert, "/api/account/owner", 404);
		await check(local.cert, "/api/account/devices", 401);
		await check(local.cert, "/api/transcribe/queue", 404);
		writeFileSync(ready, "ready", { flag: "wx" });
		console.log(
			"PASS: private Mac connection verified. Signed-out owner access denied. Media and payments off.",
		);
	} catch (error) {
		bridge.close();
		throw error;
	}
}
if (import.meta.main)
	run().catch((error) => {
		console.error("Private connection stopped.", error.message);
		process.exitCode = 1;
	});
