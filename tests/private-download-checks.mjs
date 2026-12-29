// From the prepared checkout, run node tests/private-download-checks.mjs.
// This disposable HTTPS listener serves copied candidates only on loopback.
// No running portal, real code, customer data or operator configuration is used.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { constants } from "node:fs";
import {
	copyFile,
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	truncate,
} from "node:fs/promises";
import { createServer, request } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { downloadGate, releaseFiles } from "../deploy/private-download.ts";
import { browserChecks } from "./private-download.mjs";
import { testTls } from "./test-tls.mjs";

process.umask(0o077);
const root = await realpath(
	await mkdtemp(join(tmpdir(), "vodloot-download-check-")),
);
const code = randomBytes(10).toString("hex").toUpperCase();
const verifier = createHash("sha256").update(code).digest("hex");
const wrong = (code.startsWith("A") ? "B" : "A") + code.slice(1);
const clock = Date.now;
const [windows, mac] = releaseFiles;
const urlOf = (item) => `/files/${item.name}`;
let server, gate;

async function copyFiles() {
	const web = join(root, "web"),
		files = join(root, "files");
	await mkdir(web);
	await mkdir(files);
	for (const name of [
		"index.html",
		"download.js",
		"download.css",
		"vodloot.svg",
	]) {
		const from = name === "vodloot.svg" ? "public" : "deploy/download/web";
		await copyFile(join(from, name), join(web, name), constants.COPYFILE_EXCL);
	}
	for (const release of releaseFiles) {
		const src = resolve("../VODLoot Installers 0.2.6", release.name);
		const file = await lstat(src);
		assert(file.isFile() && file.nlink === 1 && file.size === release.bytes);
		await copyFile(
			src,
			join(files, release.name),
			constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
		);
	}
}

try {
	await copyFiles();
	const tls = testTls(root);
	const ca = await readFile(tls.cert);
	server = createServer(
		{ cert: ca, key: await readFile(tls.key) },
		(req, res) => gate.handler(req, res),
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address();
	const origin = `https://127.0.0.1:${port}`;
	const config = {
		root,
		verifier,
		expires: clock() + 7200000,
		origin,
		paired: true,
	};
	for (const invalid of [
		{ origin: origin.replace("https:", "http:") },
		{ origin: `${origin}/extra` },
		{ expires: clock() - 1 },
		{ expires: clock() + 90000000 },
		{ verifier: "invalid" },
	]) {
		assert.throws(() => downloadGate({ ...config, ...invalid }));
	}
	gate = downloadGate(config);

	// Do not follow redirects or expose a credential in an assertion.
	async function expect(
		status,
		path,
		{ method = "GET", headers = {}, body } = {},
	) {
		const reply = await new Promise((yes, no) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					servername: "localhost",
					port,
					agent: false,
					ca,
					method,
					path,
					headers,
					signal: AbortSignal.timeout(15000),
				},
				yes,
			);
			req.on("error", no);
			req.end(body);
		});
		let text = "";
		for await (const part of reply) {
			text += part.toString("utf8");
			assert(text.length < 65536, "Unexpected file body");
		}
		assert.equal(
			reply.statusCode,
			status,
			`Unexpected response to ${method} ${path}`,
		);
		assert.match(reply.headers["cache-control"] ?? "", /no-store/);
		assert.equal(reply.headers["referrer-policy"], "no-referrer");
		assert.equal(reply.headers["x-content-type-options"], "nosniff");
		assert.match(
			reply.headers["content-security-policy"] ?? "",
			/frame-ancestors 'none'/,
		);
		assert(!reply.headers["access-control-allow-origin"]);
		assert(!text.includes(code) && !text.includes(verifier));
		return { text, headers: reply.headers };
	}
	const json = {
		origin,
		"Content-Type": "application/json",
		"Sec-Fetch-Site": "same-origin",
	};
	const body = JSON.stringify({ code });
	const post = (data, overrides = {}) => ({
		method: "POST",
		headers: { ...json, ...overrides },
		body: data,
	});
	const login = async (cookie) => {
		const result = await expect(
			200,
			"/access",
			post(body, cookie ? { cookie } : {}),
		);
		const raw = result.headers["set-cookie"];
		assert(raw?.length === 1);
		const ticket = raw[0];
		for (const flag of ["Secure", "HttpOnly", "Path=/", "SameSite=Strict"]) {
			assert(ticket.split("; ").includes(flag));
		}
		assert(/^__Host-vl-trial=[0-9a-f]{64};/.test(ticket));
		const info = JSON.parse(result.text);
		assert.deepEqual(info.releases, releaseFiles);
		assert(info.expires > Date.now() && info.expires <= Date.now() + 3600000);
		return ticket.split(";")[0];
	};
	const rootPage = await expect(200, "/");
	assert(rootPage.text.includes('id="access"'));
	await expect(403, "/", { headers: { Host: "wrong.invalid" } });
	await expect(403, "/access", {
		...post(body),
		headers: { "Content-Type": "application/json" },
	});
	await expect(
		403,
		"/access",
		post(body, { origin: "https://different.invalid" }),
	);
	await expect(403, "/access", post(body, { "Sec-Fetch-Site": "cross-site" }));
	await expect(403, "/access", post(body, { origin: "null" }));
	await expect(415, "/access", post(body, { "Content-Type": "text/plain" }));
	await expect(413, "/access", post("x".repeat(257)));
	await expect(400, "/access", post("{"));
	await expect(401, "/session");
	for (const item of releaseFiles) await expect(401, urlOf(item));
	await expect(405, urlOf(windows), { method: "POST" });
	const one = await login();
	const cookie = await login(one);
	assert(one !== cookie);
	await expect(401, "/session", { headers: { cookie: one } });
	await expect(200, "/session", { headers: { cookie } });
	for (const path of [
		"/web/index.html",
		"/api/account/owner",
		"/files/unknown",
		"/files/../index.html",
		"/files/?unlisted",
	]) {
		await expect(404, path, { headers: { cookie } });
	}
	await expect(403, urlOf(windows), {
		headers: { cookie, origin: "https://different.invalid" },
	});
	await expect(403, urlOf(mac), {
		headers: { cookie, "Sec-Fetch-Site": "cross-site" },
	});
	await expect(
		403,
		"/logout",
		post("{}", { cookie, origin: "https://different.invalid" }),
	);
	await expect(200, "/session", { headers: { cookie } });
	await expect(403, "/logout", post("{}", { cookie, origin: "null" }));
	await expect(200, "/logout", post("{}", { cookie }));
	await expect(401, "/session", { headers: { cookie } });
	await expect(401, urlOf(windows), { headers: { cookie } });
	console.log(
		"PASS local HTTPS origin, body, route, no-store, session rotation and sign-out checks.",
	);

	await browserChecks({
		origin,
		pin: tls.pin,
		code,
		folder: root,
		releases: releaseFiles,
	});

	const session = await login();
	for (let i = 0; i < 8; i++)
		await expect(401, "/access", post(JSON.stringify({ code: wrong })));
	const limited = await expect(429, "/access", post(body));
	assert(Number(limited.headers["retry-after"]) > 0);
	const advance = (ms) => {
		Date.now = () => clock() + ms;
	};
	advance(3601000);
	await expect(401, "/session", { headers: { cookie: session } });
	await expect(401, urlOf(mac), { headers: { cookie: session } });
	const current = await login();
	advance(7201000);
	await expect(410, "/access", post(body));
	await expect(410, "/session", { headers: { cookie: current } });
	await expect(410, urlOf(windows), { headers: { cookie: current } });
	Date.now = clock;
	gate.close();
	gate = downloadGate({ ...config, paired: false });
	await expect(404, urlOf(mac));
	const windowsOnly = await expect(200, "/access", post(body));
	assert.deepEqual(JSON.parse(windowsOnly.text).releases, [windows]);
	const ticket = windowsOnly.headers["set-cookie"][0].split(";")[0];
	await truncate(join(root, "files", windows.name), 1);
	await expect(503, urlOf(windows), { headers: { cookie: ticket } });
	assert.throws(() => downloadGate(config));
	console.log(
		"PASS rate limit, session expiry, closed window, Windows-only mode and changed installer refusal.",
	);
} finally {
	Date.now = clock;
	if (server?.listening) {
		const closed = once(server, "close");
		server.close();
		server.closeAllConnections();
		await closed;
	}
	gate?.close();
	await rm(root, { recursive: true, force: true });
}
