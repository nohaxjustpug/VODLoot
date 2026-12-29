import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type {
	IncomingHttpHeaders,
	IncomingMessage,
	OutgoingHttpHeaders,
} from "node:http";
import { createServer, request, type Server } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { forward, pins } from "../deploy/bridge.mjs";

const host = "127.0.0.1:44240";
const origin = `https://${host}`;

// Disposable self-signed certificates. No keychain, SSH connection or operator
// configuration is required, including on hosts without an encrypted volume.
function tls(root: string, name: string) {
	const config = join(root, "openssl.cnf");
	writeFileSync(
		config,
		[
			"[req]",
			"distinguished_name=dn",
			"x509_extensions=ext",
			"prompt=no",
			"[dn]",
			"CN=localhost",
			"[ext]",
			"subjectAltName=DNS:localhost,IP:127.0.0.1",
			"basicConstraints=critical,CA:FALSE",
			"extendedKeyUsage=serverAuth",
			"",
		].join("\n"),
	);
	const key = join(root, `${name}.key`);
	const cert = execFileSync(
		"openssl",
		[
			"req",
			"-x509",
			"-newkey",
			"rsa:2048",
			"-nodes",
			"-days",
			"1",
			"-sha256",
			"-config",
			config,
			"-keyout",
			key,
		],
		{ encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	);
	return { cert, key: readFileSync(key) };
}

async function close(server: Server) {
	if (!server.listening) return;
	const closed = once(server, "close");
	server.close();
	server.closeAllConnections();
	await closed;
}

test("private license bridge", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "vlb-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const socket = join(root, "issuer.sock");
	const browser = tls(root, "browser");
	const issuer = tls(root, "issuer");
	const publicKey = generateKeyPairSync("ed25519").publicKey.export({
		type: "spki",
		format: "pem",
	});
	function identity(cert = issuer.cert, key = publicKey) {
		return [
			"Disposable setup output",
			`VODLOOT_TLS_CERT_B64=${Buffer.from(cert).toString("base64")}`,
			`VODLOOT_LICENSE_PUBLIC_B64=${Buffer.from(key).toString("base64")}`,
			"",
		].join("\r\n");
	}
	await t.test(
		"captures only a single loopback certificate and Ed25519 public key",
		() => {
			const encoded = identity();
			assert.deepEqual(pins(encoded), {
				origin: "https://localhost:44240",
				ca: issuer.cert,
				publicKey,
			});
			assert.throws(() => pins(""));
			assert.throws(() => pins(encoded + encoded));
			assert.throws(() => pins(identity(issuer.cert + browser.cert)));
			assert.throws(() => pins(identity(issuer.cert, browser.cert)));
		},
	);
	const received: {
		path?: string;
		method?: string;
		headers: IncomingHttpHeaders;
		body: string;
	}[] = [];
	const session = `vodloot_license_session=${"ab".repeat(32)}`;
	const localSession = session.replace("license", "vps");
	const unrelated = "other_vodloot_license_session=local-only";
	const cookie = `${session}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=43200; Secure`;
	const expired =
		"vodloot_license_session=; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=0; Secure";
	const upstream = createServer(issuer, async (req, res) => {
		let body = "";
		for await (const chunk of req) body += chunk;
		received.push({
			path: req.url,
			method: req.method,
			headers: req.headers,
			body,
		});
		res.writeHead(req.method === "POST" ? 201 : 200, {
			"Set-Cookie": [
				`${unrelated}; HttpOnly; SameSite=Strict; Path=/api/; Secure`,
				req.url === "/api/account/logout" ? expired : cookie,
				"other=blocked; Path=/; Secure",
			],
			"Cache-Control": "no-store",
			"Content-Type": "application/json",
		});
		res.end('{"ok":true}');
	});
	t.after(() => close(upstream));
	upstream.listen(socket);
	await once(upstream, "listening");

	async function connect(ca: string) {
		const bridge = forward(socket, ca, browser);
		t.after(() => close(bridge));
		bridge.listen(0, "127.0.0.1");
		await once(bridge, "listening");
		const address = bridge.address();
		assert(address && typeof address !== "string");
		const port = address.port;
		return async (
			method: string,
			headers: OutgoingHttpHeaders = {},
			body = "",
			path = "/api/account/session",
		) => {
			const req = request({
				hostname: "127.0.0.1",
				servername: "localhost",
				ca: browser.cert,
				port,
				agent: false,
				method,
				path,
				headers: { host, ...headers },
				signal: AbortSignal.timeout(5000),
			});
			const response = once(req, "response");
			req.end(body);
			const [res] = (await response) as [IncomingMessage];
			let data = "";
			for await (const chunk of res) data += chunk;
			return { status: res.statusCode, headers: res.headers, data };
		};
	}
	const send = await connect(pins(identity()).ca);
	await t.test(
		"relays signed-in GET and HEAD over a private socket without forwarding unrelated headers",
		async () => {
			const path = "/api/account/session?fixture=true";
			const response = await send(
				"GET",
				{
					cookie: `${unrelated}; ${localSession}; ${session}; firstcut_session=private`,
					"x-firstcut-account": "fixture",
					"sec-fetch-site": "same-origin",
					"x-forwarded-host": "untrusted.invalid",
					authorization: "unused",
				},
				"",
				path,
			);
			assert.equal(response.status, 200);
			assert.equal(response.data, '{"ok":true}');
			assert.deepEqual(response.headers["set-cookie"], [
				cookie.replace("license", "vps"),
			]);
			assert.equal(response.headers["cache-control"], "no-store");
			const last = received.at(-1);
			assert.equal(last?.path, path);
			assert.equal(last?.method, "GET");
			assert.equal(last?.headers.host, "localhost:44240");
			assert.equal(last?.headers.cookie, session);
			assert.equal(last?.headers["x-firstcut-account"], "fixture");
			assert.equal(last?.headers["sec-fetch-site"], "same-origin");
			assert.equal(last?.headers["x-forwarded-host"], undefined);
			assert.equal(last?.headers.authorization, undefined);
			const head = await send("HEAD");
			assert.equal(head.status, 200);
			assert.equal(head.data, "");
			assert.equal(received.at(-1)?.method, "HEAD");
		},
	);
	await t.test(
		"forwards a same-origin JSON POST, its body and response status",
		async () => {
			const body = JSON.stringify({ password: "Synthetic test only" });
			const response = await send(
				"POST",
				{ origin, "content-type": "application/json", cookie: localSession },
				body,
				"/api/account/owner/verify",
			);
			assert.equal(response.status, 201);
			const last = received.at(-1);
			assert.equal(last?.method, "POST");
			assert.equal(last?.headers.origin, "https://localhost:44240");
			assert.equal(last?.headers["content-type"], "application/json");
			assert.equal(last?.body, body);
		},
	);
	await t.test(
		"preserves sign-out and isolates cookies from other local services",
		async () => {
			const result = await send(
				"POST",
				{ origin, cookie: `${localSession}; ${unrelated}` },
				"{}",
				"/api/account/logout",
			);
			assert.deepEqual(result.headers["set-cookie"], [
				expired.replace("license", "vps"),
			]);
			assert.equal(received.at(-1)?.headers.cookie, session);
			const next = await send("GET", { cookie: `${unrelated}; ${session}` });
			assert.equal(next.status, 200);
			assert.equal(received.at(-1)?.headers.cookie, undefined);
		},
	);
	await t.test(
		"rejects mismatched hosts, invalid origins and unsupported requests before contacting the issuer",
		async () => {
			const before = received.length;
			const wrong = "https://example.invalid";
			for (const result of [
				await send("GET", { host: "example.invalid" }),
				await send("GET", { origin: wrong }),
				await send("POST"),
				await send("POST", { origin: wrong }),
				await send("POST", { origin: "https://localhost:44240" }),
				await send("POST", { origin: "https://127.0.0.1:44238" }),
				await send("POST", { Origin: [origin, wrong] }),
				await send("PUT", { origin }),
				await send("GET", {}, "", "//example.invalid"),
			])
				assert.equal(result.status, 403);
			assert.equal(received.length, before);
		},
	);
	await t.test(
		"refuses the wrong upstream certificate before transmitting any request",
		async () => {
			const before = received.length;
			const mismatched = await connect(browser.cert);
			const result = await mismatched(
				"POST",
				{ origin, cookie: localSession },
				"private fixture",
			);
			assert.equal(result.status, 502);
			assert.equal(result.headers["cache-control"], "no-store");
			assert.equal(result.data, "");
			assert.equal(received.length, before);
		},
	);
});
