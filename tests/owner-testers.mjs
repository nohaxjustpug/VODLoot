// Disposable account service and owner UI. Never open an invitation or the
// operator's real bridge, and never touch the operating system clipboard.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer, request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";
import { startHosted } from "../deploy/hosted.ts";
import { startOwnerHost } from "../deploy/owner-host.ts";
import { createAccounts } from "../server/accounts.ts";
import { testTls } from "./test-tls.mjs";

process.umask(0o077);
for (const key of Object.keys(process.env))
	if (/^(?:FIRSTCUT|VODLOOT)_/.test(key)) delete process.env[key];
const root = realpathSync(mkdtempSync(join(tmpdir(), "vl-owner-links-")));
const directory = join(root, "accounts");
const owner = "owner@example.invalid";
const tester = `${"long".repeat(14)}@example.invalid`;
const password = randomBytes(24).toString("hex");
const authority = "localhost:44240";
const domain = "app.vodloot.com";
let hosted, ownerWeb, bridge, browser;
try {
	const { cert, key, pin } = testTls(root);
	const ca = readFileSync(cert);
	const signing = join(root, "fixture.pem");
	writeFileSync(
		signing,
		generateKeyPairSync("ed25519").privateKey.export({
			type: "pkcs8",
			format: "pem",
		}),
	);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_BILLING: "off",
		VODLOOT_LICENSE_KEY: signing,
		VODLOOT_PRIVATE_ORIGIN: `https://${domain}`,
	});
	for (const [platform, file] of [
		["WINDOWS", "x64.exe"],
		["MAC", "arm64.dmg"],
	]) {
		const path = join(root, `VODLoot-0.2.6-${file}`);
		const payload = Buffer.from(`Synthetic ${platform} fixture`);
		writeFileSync(path, payload);
		process.env[`VODLOOT_${platform}_INSTALLER`] = path;
		process.env[`VODLOOT_${platform}_SHA256`] = createHash("sha256")
			.update(payload)
			.digest("hex");
	}
	hosted = await startHosted(0, 0, "serve-hosted");
	for (const name of Object.keys(process.env))
		if (/^VODLOOT_(WINDOWS|MAC)_/.test(name)) delete process.env[name];

	function send(server, method, path, headers, accept) {
		return request(
			{
				hostname: "127.0.0.1",
				port: server.address().port,
				ca,
				servername: "localhost",
				agent: false,
				signal: AbortSignal.timeout(10000),
				method,
				path,
				headers,
			},
			accept,
		);
	}
	async function post(path, payload, status, privateSetup = false) {
		const host = privateSetup ? authority : domain;
		const res = await new Promise((resolve, reject) => {
			const req = send(
				privateSetup ? hosted.admin : hosted.httpServer,
				"POST",
				`/api/account/${path}`,
				{
					host,
					origin: `https://${host}`,
					"content-type": "application/json",
				},
				resolve,
			);
			req.on("error", reject);
			req.end(JSON.stringify(payload));
		});
		let body = "";
		for await (const chunk of res) body += chunk;
		assert.equal(res.statusCode, status, path);
		return JSON.parse(body);
	}
	const operator = createAccounts(directory);
	try {
		await post(
			"register",
			{ email: owner, password, code: operator.issueCode("invite", owner) },
			200,
			true,
		);
		operator.designateOwner(owner);
	} finally {
		operator.close();
	}
	await post("login", { email: owner, password }, 401);
	let ready = true;
	ownerWeb = await startOwnerHost(
		0,
		async () => ready,
		hosted.admin.address().port,
	);
	const rosterPath = "/api/account/owner/testers";
	async function access(server, host, method, headers = {}, payload) {
		const reply = await new Promise((resolve, reject) => {
			const req = send(
				server,
				method,
				rosterPath,
				{
					host,
					origin: `https://${host}`,
					"content-type": "application/json",
					"sec-fetch-site": "same-origin",
					...headers,
				},
				resolve,
			);
			req.on("error", reject);
			req.end(payload && JSON.stringify(payload));
		});
		let data = "";
		for await (const chunk of reply) data += chunk;
		assert.equal(reply.headers["cache-control"], "no-store");
		return { status: reply.statusCode, data };
	}
	const attempt = { action: "create", email: "ignored@example.invalid" };
	const manage = (headers, input) =>
		access(
			ownerWeb.httpServer,
			authority,
			input ? "POST" : "GET",
			headers,
			input,
		);
	assert.equal((await manage({})).status, 404);
	assert.equal((await manage({}, attempt)).status, 404);
	// Bind an ephemeral local port. Only forward requests from this test origin
	// to the disposable server, translating the authority used by the Mac bridge.
	bridge = createServer({ cert: ca, key: readFileSync(key) }, (req, res) => {
		if (
			req.headers.host !== new URL(base).host ||
			(req.headers.origin && req.headers.origin !== base) ||
			(req.method !== "GET" && req.headers.origin !== base)
		)
			return res.writeHead(403).end();
		const headers = { ...req.headers, host: authority };
		if (headers.origin) headers.origin = `https://${authority}`;
		const upstream = send(
			ownerWeb.httpServer,
			req.method,
			req.url,
			headers,
			(reply) => {
				res.writeHead(reply.statusCode, reply.headers);
				reply.pipe(res);
			},
		);
		upstream.on("error", () => res.destroy());
		req.pipe(upstream);
	});
	bridge.listen(0, "127.0.0.1");
	await once(bridge, "listening");
	const base = `https://127.0.0.1:${bridge.address().port}`;
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [
			"--disable-background-networking",
			"--no-proxy-server",
			"--host-resolver-rules=EXCLUDE 127.0.0.1, MAP * ~NOTFOUND",
			`--ignore-certificate-errors-spki-list=${pin}`,
		],
	});
	const page = await browser.newPage({
		serviceWorkers: "block",
		viewport: { width: 1280, height: 820 },
	});
	page.setDefaultTimeout(10000);
	const errors = [];
	page.on("pageerror", (err) => errors.push(err.name));
	await page.route("**/*", (route) => {
		const url = new URL(route.request().url());
		if (url.origin === base && !url.search) return route.continue();
		errors.push("Unexpected destination or query");
		return route.abort();
	});
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (value) => {
					window.copied = value;
				},
			},
		});
	});
	const region = page.getByRole("region", { name: "Tester access" });
	const row = region.getByRole("listitem").filter({ hasText: tester });
	const button = (name, within = region) =>
		within.getByRole("button", { name, exact: true });
	const label = (name) => region.getByLabel(name, { exact: true });
	const fits = async () =>
		assert(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
	const create = async () => {
		await label("Tester email").fill(tester);
		await button("Create link").click();
	};
	async function readSecret(isLink = true) {
		const field = label(isLink ? "Invitation link" : "Reset code");
		const value = await field.inputValue();
		assert(await field.evaluate((input) => input.readOnly));
		assert(
			isLink
				? /^https:\/\/app\.vodloot\.com\/#tester\/[a-zA-Z0-9_-]{43}$/.test(
						value,
					)
				: /^[a-zA-Z0-9_-]{43}$/.test(value),
		);
		await button(isLink ? "Copy link" : "Copy code").click();
		assert(await page.evaluate((secret) => window.copied === secret, value));
		assert.equal(
			await page.evaluate(() => localStorage.length + sessionStorage.length),
			0,
		);
		await fits();
		await button("Done").click();
		await field.waitFor({ state: "detached" });
		return value.split("/").at(-1);
	}
	async function confirm(action, confirmation) {
		await button(action, row).click();
		await fits();
		await button(confirmation, row).click();
	}

	await page.goto(`${base}/#owner`);
	await page.getByLabel("Email", { exact: true }).fill(owner);
	await page.getByLabel("Password", { exact: true }).fill(password);
	assert.equal(await region.count(), 0);
	await button("Sign in", page).click();
	await region.waitFor();
	const sessionHeaders = async () => {
		const id = await page.evaluate(
			async () =>
				(await (await fetch("/api/account/session")).json()).account.id,
		);
		const cookie = (await page.context().cookies(`${base}/api/`)).find(
			(c) => c.name === "vodloot_license_session",
		);
		return {
			cookie: `${cookie.name}=${cookie.value}`,
			"x-firstcut-account": id,
		};
	};
	const auth = await sessionHeaders();
	for (const [server, host] of [
		[hosted.httpServer, domain],
		[hosted.admin, authority],
	]) {
		for (const method of ["GET", "POST"]) {
			const result = await access(
				server,
				host,
				method,
				auth,
				method === "POST" ? attempt : undefined,
			);
			assert.equal(result.status, 404);
		}
	}
	assert.equal(
		(await manage({ ...auth, "x-firstcut-account": "wrong" }, attempt)).status,
		404,
	);
	assert.equal(
		(await manage({ ...auth, origin: "https://example.invalid" }, attempt))
			.status,
		403,
	);
	assert.equal(
		(await manage(auth, { action: "create", email: owner })).status,
		409,
	);
	assert.equal(
		(await manage(auth, { action: "designate", email: tester })).status,
		400,
	);
	assert.deepEqual(JSON.parse((await manage(auth)).data), {
		ready: true,
		testers: [],
	});
	await create();
	const original = await readSecret();
	const first = await manage(auth);
	assert(!first.data.includes(original));
	const pending = JSON.parse(first.data).testers[0];
	assert.equal(pending.status, "pending");
	assert.equal(
		(await manage(auth, { action: "create", email: tester })).status,
		409,
	);
	assert.equal(
		(await manage(auth, { action: "revoke", email: tester, ref: pending.ref }))
			.status,
		409,
	);
	await row.waitFor();
	await page.setViewportSize({ width: 320, height: 720 });
	await fits();
	await label("Search testers").fill("no-match");
	await region.getByText("No matching testers.", { exact: true }).waitFor();
	await label("Search testers").fill("");
	await button("Cancel invite", row).click();
	await button("Back", row).click();
	await confirm("Replace link", "Confirm replacement");
	const replacement = await readSecret();
	assert(original !== replacement);
	assert.equal(
		(await manage(auth, { action: "cancel", email: tester, ref: pending.ref }))
			.status,
		409,
	);
	const register = (code, status) =>
		post("register", { email: tester, password, code }, status);
	await register(original, 403);
	await confirm("Cancel invite", "Confirm cancellation");
	await region.getByText("Invitation canceled.", { exact: true }).waitFor();
	await row.waitFor({ state: "detached" });
	await register(replacement, 403);
	await create();
	const fresh = await readSecret();
	const beforeRedemption = JSON.parse((await manage(auth)).data).testers[0];
	const session = await register(fresh, 200);
	assert(session.usage.tester && session.usage.plan === "pro");
	assert.equal(
		(
			await manage(auth, {
				action: "cancel",
				email: tester,
				ref: beforeRedemption.ref,
			})
		).status,
		409,
	);
	const asTester = await new Promise((resolve, reject) => {
		const req = send(
			ownerWeb.httpServer,
			"POST",
			"/api/account/login",
			{
				host: authority,
				origin: `https://${authority}`,
				"content-type": "application/json",
			},
			(reply) => {
				reply.resume();
				resolve(reply.headers["set-cookie"][0].split(";")[0]);
			},
		);
		req.on("error", reject);
		req.end(JSON.stringify({ email: tester, password }));
	});
	const ordinary = {
		cookie: asTester,
		"x-firstcut-account": session.account.id,
	};
	assert.equal((await manage(ordinary)).status, 404);
	assert.equal((await manage(ordinary, attempt)).status, 404);
	assert.equal(
		(await manage({ ...auth, cookie: asTester }, attempt)).status,
		404,
	);
	await button("Refresh list").click();
	await confirm("Reset password", "Create reset code");
	const code = await readSecret(false);
	await page.setViewportSize({ width: 1280, height: 820 });
	ready = false;
	assert.equal((await manage(auth, attempt)).status, 503);
	await button("Refresh list").click();
	await region.getByText(/invites and password resets are paused/i).waitFor();
	assert(await button("Create link").isDisabled());
	assert(await button("Reset password", row).isDisabled());
	await confirm("Revoke access", "Confirm revocation");
	await region.getByText("Tester access revoked.", { exact: true }).waitFor();
	await row.waitFor({ state: "detached" });
	ready = true;
	await button("Refresh list").click();
	await post("recover", { email: tester, password, code }, 403);
	const former = await post("login", { email: tester, password }, 200);
	assert(!former.usage.tester && former.usage.plan === "trial");

	// Clear one-time secrets on tab hide, then verify the dashboard locks
	// independently of the underlying account session.
	await label("Tester email").fill("hide-test@example.invalid");
	await button("Create link").click();
	await label("Invitation link").waitFor();
	await page.evaluate(() => {
		Object.defineProperty(document, "hidden", {
			value: true,
			configurable: true,
		});
		document.dispatchEvent(new Event("visibilitychange"));
	});
	assert.equal(await page.locator("#owner-panel input").count(), 0);
	const grants = new DatabaseSync(join(directory, "owner.sqlite"));
	try {
		assert.equal(
			grants.prepare("DELETE FROM password_grants").run().changes,
			1,
		);
	} finally {
		grants.close();
	}
	assert.equal((await manage(auth)).status, 428);
	assert.equal((await manage(auth, attempt)).status, 428);
	await page.evaluate(() => {
		delete document.hidden;
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await page.getByLabel("Account password").fill(password);
	assert.equal(await region.count(), 0);
	await button("Open dashboard", page).click();
	await region
		.getByText("hide-test@example.invalid", { exact: true })
		.waitFor();
	assert.equal((await manage(auth, attempt)).status, 404);
	assert.equal(await label("Invitation link").count(), 0);
	assert.deepEqual(errors, []);
	console.log(
		"PASS private dashboard, create and copy, replace, cancel, free Pro redemption, reset invalidation, revoke, mobile width, hidden-tab clearing and re-verification on disposable HTTPS services.",
	);
} finally {
	await browser?.close();
	if (bridge?.listening) await new Promise((done) => bridge.close(done));
	await ownerWeb?.close();
	await hosted?.close();
	rmSync(root, { recursive: true, force: true });
}
