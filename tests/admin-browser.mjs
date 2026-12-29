import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { openForms } from "../deploy/admin-forms.ts";
import { createAdmin } from "../deploy/admin-gateway.ts";
import { openPasskeys } from "../deploy/admin-passkeys.ts";
import { testTls } from "./test-tls.mjs";

// Real browser, WebAuthn verifier, admin gateway and inbox. The authenticator,
// submissions and private operator service are local, disposable test fixtures.
process.umask(0o077);
const root = mkdtempSync(join(tmpdir(), "vodloot-admin-browser-"));
const domain = "admin.vodloot.com";
const owner = {
	id: randomUUID(),
	email: "owner@example.invalid",
	owner: true,
};
const password = randomBytes(20).toString("hex");
const bootstrap = {
	secret: randomBytes(32).toString("hex"),
	expiresAt: Date.now() + 300_000,
};
const tester = "tester@example.invalid";
const affiliate = "affiliate@example.invalid";
const upstreamCookie = `vodloot_license_session=${randomBytes(32).toString("hex")}`;
const errors = [];
let signedIn = false;
let logins = 0;
let server, browser, keys, forms;

async function call(path, method, body, cookie, id) {
	const action = `${method} ${path}`;
	const ok = (data) => ({ status: 200, data });
	const denied = { status: 401, data: { error: "Sign in again." } };
	if (action === "POST /api/account/login") {
		const credentials = JSON.parse(body.toString("utf8"));
		if (credentials.email !== owner.email || credentials.password !== password)
			return denied;
		signedIn = true;
		logins++;
		return { ...ok({ account: owner, usage: null }), cookie: upstreamCookie };
	}
	if (!signedIn || cookie !== upstreamCookie) return denied;
	if (action === "GET /api/account/session")
		return ok({ account: owner, usage: null });
	if (id !== owner.id) return denied;
	if (action === "POST /api/account/logout") {
		signedIn = false;
		return ok({ account: null, usage: null });
	}
	if (action === "GET /api/account/owner/testers")
		return ok({ ready: true, testers: [] });
	if (action === "GET /api/account/owner")
		return ok({
			testerManagement: true,
			expiresAt: Date.now() + 300_000,
			report: {
				generatedAt: Date.now(),
				sections: [
					{
						title: "Service health",
						rows: [{ label: "Current status", value: "Synthetic report" }],
					},
				],
			},
		});
	errors.push("Unexpected private operation");
	return denied;
}

function seed() {
	forms.seed([
		{
			id: "tester-fixture",
			form_id: "6b31d7d1d8797993a89a9e03",
			created_at: new Date().toISOString(),
			data: {
				email: tester,
				platform: "windows",
				windows: "11-x64",
				focus: "Gaming & streams",
				consent: "Email me about testing VODLoot and my invitation.",
			},
		},
		{
			id: "affiliate-fixture",
			form_id: "6b31d7d1d8797993a89a9dfc",
			created_at: new Date().toISOString(),
			data: {
				email: affiliate,
				focus: "YouTube",
				consent: "Email me about the VODLoot affiliate program.",
			},
		},
	]);
}

async function privateDataHidden(page) {
	const status = await page.evaluate(
		async (id) =>
			(
				await fetch("/api/account/owner/requests", {
					headers: { "X-Firstcut-Account": id },
					cache: "no-store",
				})
			).status,
		owner.id,
	);
	assert.ok(
		[401, 403, 404].includes(status),
		`Unexpected inbox response (${status})`,
	);
	assert.equal(await page.locator(".oi-row").count(), 0);
}

async function fits(page) {
	assert.ok(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	);
}

try {
	keys = openPasskeys(join(root, "passkeys.db"), bootstrap);
	forms = openForms(join(root, "forms.db"), randomBytes(32).toString("hex"));
	seed();
	const handler = createAdmin({
		forms,
		keys,
		assets: resolve(".tools/admin-dist"),
		call,
	});
	const { cert, key, pin } = testTls(root);
	server = createServer(
		{ cert: readFileSync(cert), key: readFileSync(key) },
		(req, res) => {
			req.headers["x-vodloot-peer"] = "127.0.0.1";
			return handler(req, res);
		},
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const { port } = server.address();
	browser = await chromium.launch({
		headless: true,
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [
			"--no-proxy-server",
			"--disable-background-networking",
			`--host-resolver-rules=MAP ${domain} 127.0.0.1:${port}, MAP * ~NOTFOUND`,
			`--ignore-certificate-errors-spki-list=${pin}`,
		],
	});
	const context = await browser.newContext({
		viewport: { width: 390, height: 844 },
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	page.on("pageerror", (e) => errors.push(e.name));
	const cdp = await context.newCDPSession(page);
	await cdp.send("WebAuthn.enable");
	const { authenticatorId } = await cdp.send(
		"WebAuthn.addVirtualAuthenticator",
		{
			options: {
				protocol: "ctap2",
				transport: "internal",
				hasResidentKey: true,
				hasUserVerification: true,
				isUserVerified: true,
				automaticPresenceSimulation: true,
			},
		},
	);
	await page.goto(`https://${domain}/`);
	await privateDataHidden(page);
	await page.getByText("First time here?", { exact: true }).click();
	await page.locator("#code").fill(bootstrap.secret);
	await fits(page);
	await page.locator("#enroll").click();
	await page.locator("#passkey").click();
	await page.locator("#email").fill(owner.email);
	assert.equal(keys.enrolled(), true);
	assert.equal(logins, 0);
	const { credentials } = await cdp.send("WebAuthn.getCredentials", {
		authenticatorId,
	});
	assert.equal(credentials.length, 1);
	assert.equal(credentials[0].rpId, domain);
	assert.equal(credentials[0].isResidentCredential, true);
	assert.ok(credentials[0].signCount > 0);
	await privateDataHidden(page);
	await page.locator("#password").fill(password);
	await page.locator("#login").click();
	await page.getByText("Synthetic report", { exact: true }).waitFor();
	assert.equal(logins, 1);
	const cookies = await context.cookies();
	assert.ok(cookies.length > 0);
	assert.ok(
		cookies.every(
			(c) =>
				c.httpOnly &&
				c.secure &&
				c.domain === domain &&
				c.sameSite === "Strict",
		),
	);
	assert.ok(cookies.every((c) => !upstreamCookie.includes(c.value)));
	assert.equal(
		await page.evaluate(() => localStorage.length + sessionStorage.length),
		0,
	);

	const inbox = page.locator(".owner-inbox");
	const testerRow = inbox.locator(".oi-row").filter({ hasText: tester });
	await testerRow.click();
	await inbox
		.getByRole("combobox", { name: "Review", exact: true })
		.selectOption("approved");
	await inbox.getByLabel("Private notes").fill("Local browser fixture");
	await fits(page);
	await inbox.getByRole("button", { name: "Save changes" }).click();
	await inbox.getByText("Changes saved.", { exact: true }).waitFor();
	await inbox.getByRole("button", { name: "Open tester access" }).click();
	assert.equal(
		await page.getByLabel("Tester email", { exact: true }).inputValue(),
		tester,
	);
	seed();
	const saved = forms.list().requests;
	assert.equal(saved.length, 2);
	assert.equal(saved.find((row) => row.email === tester)?.review, "approved");
	assert.equal(
		saved.find((row) => row.email === tester)?.notes,
		"Local browser fixture",
	);
	await page.setViewportSize({ width: 1320, height: 820 });
	await inbox.getByLabel("Program").selectOption("affiliates");
	await inbox.locator(".oi-row").filter({ hasText: affiliate }).click();
	assert.equal(await testerRow.count(), 0);
	assert.ok(
		await inbox.getByRole("button", { name: "Open tester access" }).isHidden(),
	);
	await fits(page);
	await page.locator("#logout").click();
	await page.locator("#passkey").waitFor();
	await privateDataHidden(page);
	assert.equal(signedIn, false);
	assert.deepEqual(errors, []);
	console.log(
		"PASS local admin browser with verified resident passkey, owner login, mobile and desktop inbox, approval, tester handoff, duplicate preservation and logout.",
	);
} finally {
	await browser?.close();
	if (server?.listening) {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
	forms?.close();
	keys?.close();
	rmSync(root, { recursive: true, force: true });
}
