// Real HTTPS issuer, temporary encrypted account store, no external requests.
// Pass a Windows installer and optionally a Mac image with sibling .sha256 files.
// Exercises server, browser and desktop license client without executing either installer.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import {
	mkdtemp,
	readFile,
	realpath,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { deviceClient } from "../desktop/license-client.mjs";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { openDesktop } from "./desktop-handoff-fixture.mjs";
import { testTls } from "./test-tls.mjs";

async function candidate(input, pattern) {
	assert(input && isAbsolute(input), "Pass an absolute installer path.");
	const file = await realpath(resolve(input));
	assert(
		!file.startsWith(`${process.cwd()}/`),
		"Use the staged copy outside the web checkout.",
	);
	const name = basename(file);
	assert.match(name, pattern);
	const [sha, recorded] = (await readFile(`${file}.sha256`, "utf8"))
		.trim()
		.split(/\s+/, 2);
	assert.match(sha, /^[\da-f]{64}$/);
	if (recorded) assert.equal(recorded.replace(/^\*/, ""), name);
	const bytes = (await stat(file)).size;
	assert(
		bytes > 0 && bytes <= 512 * 1024 * 1024,
		"File exceeds the portal size limit.",
	);
	return { file, name, sha, bytes };
}
const windows = await candidate(
	process.argv[2],
	/^VODLoot-\d+\.\d+\.\d+-x64\.exe$/,
);
const mac = process.argv[3]
	? await candidate(process.argv[3], /^VODLoot-\d+\.\d+\.\d+-arm64\.dmg$/)
	: null;
const macRoute = "/api/account/installer/mac";
const root = await realpath(await mkdtemp(join(tmpdir(), "vodloot-windows-")));
let operator, server, browser;
let stage = "disposable signing and web service";
const started = performance.now();
try {
	const { cert, key, pin } = testTls(root);
	const signing = join(root, "issuer.pem");
	const keys = generateKeyPairSync("ed25519");
	await writeFile(
		signing,
		keys.privateKey.export({
			type: "pkcs8",
			format: "pem",
		}),
		{ flag: "wx", mode: 0o600 },
	);
	const directory = join(root, "accounts");
	for (const variable of Object.keys(process.env)) {
		if (/^(FIRSTCUT|VODLOOT)_/.test(variable)) delete process.env[variable];
	}
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_BILLING: "off",
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
		VODLOOT_LICENSE_KEY: signing,
		VODLOOT_WINDOWS_INSTALLER: windows.file,
		VODLOOT_WINDOWS_SHA256: windows.sha,
		...(mac
			? { VODLOOT_MAC_INSTALLER: mac.file, VODLOOT_MAC_SHA256: mac.sha }
			: {}),
	});
	// The workspace captures Date.now on startup. Give the disposable issuer
	// and client the same test clock so renewed licenses remain in sync.
	const realNow = Date.now;
	let advance = 0;
	const clock = () => realNow() + advance;
	try {
		Date.now = clock;
		server = await startHost();
	} finally {
		Date.now = realNow;
	}
	const origin = `https://127.0.0.1:${server.httpServer.address().port}`;
	operator = createAccounts(directory);
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});
	let unexpected = 0,
		errors = 0,
		approvalRequests = 0,
		requests = 0;
	const codes = new Set();
	async function pageForUser() {
		const context = await browser.newContext({
			serviceWorkers: "block",
			acceptDownloads: true,
		});
		await context.route("**/*", (route) => {
			const request = route.request();
			const target = new URL(request.url());
			if (
				request.method() === "POST" &&
				target.pathname === "/api/account/devices" &&
				request.postDataJSON().action === "approve"
			)
				approvalRequests++;
			const publicData = [
				target.pathname,
				target.search,
				request.headers().referer,
				target.pathname === "/api/account/devices" ? "" : request.postData(),
			]
				.join("")
				.replaceAll("-", "");
			if ([...codes].some((code) => publicData.includes(code))) {
				unexpected++;
				return route.abort();
			}
			// Focus changes can trigger the existing read-only session refresh.
			if (
				request.method() !== "GET" ||
				target.href !== `${origin}/api/account/session`
			)
				requests++;
			if (
				target.origin !== origin ||
				(request.method() !== "GET" &&
					!(
						request.method() === "POST" &&
						[
							"/api/account/register",
							"/api/account/login",
							"/api/account/devices",
						].includes(target.pathname)
					))
			) {
				unexpected++;
				return route.abort();
			}
			return route.continue();
		});
		const tab = await context.newPage();
		tab.setDefaultTimeout(15000);
		tab.on("pageerror", () => errors++);
		return tab;
	}
	const responseCode = (tab, route = "/api/account/installer") =>
		tab.evaluate(async (path) => {
			const response = await fetch(path, { cache: "no-store" });
			await response.body?.cancel();
			return response.status;
		}, route);
	async function register(tab, email) {
		const password = randomBytes(24).toString("hex");
		await tab.getByLabel("Email", { exact: true }).fill(email);
		await tab.getByLabel("Password", { exact: true }).fill(password);
		await tab
			.getByRole("button", { name: "Create account", exact: true })
			.click();
		await tab.getByLabel("Link code").waitFor();
		assert.equal(
			await tab
				.locator('a[href="#owner"], a[href="#plans"], [data-billing]')
				.count(),
			0,
		);
		return password;
	}
	stage = "anonymous denial and tester invitation";
	const tester = await pageForUser();
	const email = "win-tester@example.invalid";
	const token = operator.issueCode("tester", email);
	await tester.goto(`${origin}/#tester/${token}`);
	await tester
		.getByRole("heading", { name: "Join the private beta" })
		.waitFor();
	assert.equal(new URL(tester.url()).hash, "#register");
	assert(!(await tester.content()).includes(token));
	assert.equal(await responseCode(tester), 403);
	if (mac) assert.equal(await responseCode(tester, macRoute), 403);
	assert.equal(await responseCode(tester, "/api/account/projects"), 404);
	assert.equal(await responseCode(tester, "/api/transcribe/queue"), 404);
	const mode = await tester.evaluate(async () =>
		(await fetch("/api/workspace-mode")).json(),
	);
	assert.equal(mode.licensing, true);
	assert(!mode.billing && !mode.portableAudio && !mode.activation);
	stage = "tester registration and Windows authorization";
	const password = await register(tester, email);
	await tester.getByText("Tester · Free Pro", { exact: true }).waitFor();
	async function deliver(image, platform) {
		const isMac = platform === "Mac";
		const { name, bytes, sha } = image;
		stage = `${platform} authorization and download`;
		await tester.getByRole("tab", { name: new RegExp(`^${platform}`) }).click();
		await tester
			.getByText(isMac ? "APPLE SILICON" : "WINDOWS 11 X64", { exact: true })
			.waitFor();
		await tester.getByText(isMac ? /Gatekeeper/ : /SmartScreen/).waitFor();
		const link = tester.getByRole("link", {
			name: new RegExp(`Download for ${platform}`),
		});
		assert.equal(
			await link.getAttribute("href"),
			isMac ? macRoute : "/api/account/installer",
		);
		const begin = performance.now();
		const [download] = await Promise.all([
			tester.waitForEvent("download", { timeout: 60000 }),
			link.click(),
		]);
		assert.equal(download.suggestedFilename(), name);
		const saved = join(root, name);
		await download.saveAs(saved);
		assert.equal(await download.failure(), null);
		assert.equal((await stat(saved)).size, bytes);
		const elapsed = Math.round(performance.now() - begin);
		const hash = createHash("sha256");
		for await (const chunk of createReadStream(saved)) hash.update(chunk);
		assert.equal(hash.digest("hex"), sha);
		stage = `${platform} in-browser checksum of saved image`;
		const before = requests;
		const [chooser] = await Promise.all([
			tester.waitForEvent("filechooser"),
			tester.getByRole("button", { name: "Check downloaded file" }).click(),
		]);
		await chooser.setFiles(saved);
		await tester
			.locator(isMac ? "#lic-mac-check-result" : "#lic-check-result")
			.filter({ hasText: "File matches this release" })
			.waitFor({ timeout: 60000 });
		assert.equal(requests, before, "File check made an unexpected request");
		console.log(
			"PASS",
			platform,
			bytes,
			"bytes verified in browser with no uploads.",
			elapsed,
			"ms for local transfer.",
		);
	}
	await deliver(windows, "Windows");
	if (mac) await deliver(mac, "Mac");
	stage = "browser activation without typing a code";
	const connection = {
		origin,
		ca: await readFile(cert, "utf8"),
		publicKey: keys.publicKey.export({ type: "spki", format: "pem" }),
	};
	const openClient = () => deviceClient(root, connection, undefined, clock);
	const app = openClient();
	const handoff = (code) => `${origin}/#desktop/link/${code}`;
	async function requestCode() {
		const pending = await app.status("start");
		assert.equal(pending.linked, false);
		assert.match(pending.code, /^[A-Z2-9]{12}$/);
		codes.add(pending.code);
		return pending.code;
	}
	async function checkPrivacy(tab, code) {
		assert.equal(new URL(tab.url()).hash, "#desktop");
		assert(
			await tab.evaluate(
				(value) =>
					!JSON.stringify([
						localStorage,
						sessionStorage,
						history.state,
						window.name,
						document.cookie,
					])
						.replaceAll("-", "")
						.includes(value),
				code,
			),
		);
	}
	async function checkMatch(tab, code) {
		await tab.locator("#lic-approve").waitFor();
		await checkPrivacy(tab, code);
		const match = await tab.locator("#lic-match").innerText();
		assert(match.replace(/[-\s]/g, "").includes(code));
		assert.equal((await app.status("refresh")).linked, false);
	}
	const { code, link, verifyActivation } = await openDesktop(
		await pageForUser(),
		origin,
		app,
	);
	codes.add(code);
	// A different browser profile from the one that installed the application.
	const detached = await pageForUser();
	await detached.goto(link);
	await detached
		.getByRole("heading", { name: "Sign in", exact: true })
		.waitFor();
	await checkPrivacy(detached, code);
	assert.equal(await detached.locator("#lic-approve").count(), 0);
	await detached.getByLabel("Email", { exact: true }).fill(email);
	await detached.getByLabel("Password", { exact: true }).fill(password);
	await detached.getByRole("button", { name: "Sign in", exact: true }).click();
	await checkMatch(detached, code);
	assert.equal(approvalRequests, 0);
	await detached.locator("#lic-approve").click();
	await detached.getByRole("heading", { name: "Device linked" }).waitFor();
	assert.equal(approvalRequests, 1);
	stage = "automatic license refresh without another browser launch";
	await verifyActivation();
	assert.equal((await app.status("refresh")).plan, "pro");
	assert.equal(openClient().current()?.source, "tester");
	await detached.locator("#lic-revoke").click();
	await detached.locator("#lic-revoke").click();
	await detached.getByLabel("Link code").waitFor();
	assert.equal((await app.status("refresh")).linked, false);
	console.log(
		"PASS fresh-browser sign-in, in-memory code match, explicit approval, Pro on reopen and unlink.",
	);

	stage = "cancel and reject malformed handoff";
	const stale = await requestCode();
	await detached.goto(handoff(stale));
	await checkMatch(detached, stale);
	await detached.locator("#lic-cancel").click();
	await detached.getByLabel("Link code").waitFor();
	assert.equal(await detached.locator("#lic-approve").count(), 0);
	await detached.goto("about:blank");
	await detached.goto(handoff(`${stale}/extra`));
	await detached.getByLabel("Link code").waitFor();
	await checkPrivacy(detached, stale);
	assert.equal(await detached.locator("#lic-approve").count(), 0);
	assert.equal(await detached.getByLabel("Link code").inputValue(), "");
	assert.equal(approvalRequests, 1);
	stage = "expired handoff";
	await detached.goto(handoff(stale));
	await checkMatch(detached, stale);
	advance = 10 * 60_000 + 1;
	const [expired] = await Promise.all([
		detached.waitForResponse(
			(r) =>
				r.url() === `${origin}/api/account/devices` &&
				r.request().method() === "POST",
		),
		detached.locator("#lic-approve").click(),
	]);
	assert.equal(expired.status(), 400);
	assert.match((await expired.json()).error, /expired/i);
	assert.equal((await app.status("refresh")).linked, false);
	console.log(
		"PASS cancellation and rejection of malformed and expired handoffs.",
	);

	stage = "manual fallback and automatic license refresh";
	const manual = await requestCode();
	assert.equal((await app.status("refresh")).linked, false);
	await tester.reload();
	await tester.getByLabel("Link code").fill(manual.match(/.{4}/g).join("-"));
	await tester.getByRole("button", { name: "Approve device" }).click();
	await tester.getByRole("heading", { name: "Device linked" }).waitFor();
	const linked = await app.status("refresh");
	assert.equal(linked.linked, true);
	assert.equal(linked.source, "tester");
	assert.equal(linked.plan, "pro");
	assert.equal(linked.code, undefined);
	const reopened = openClient();
	assert.equal(reopened.current()?.plan, "pro");
	console.log(
		"PASS tester web approval and signed Pro after reopening the desktop license client.",
	);
	stage = "ordinary account denial";
	const ordinary = await pageForUser();
	const other = "win-ordinary@example.invalid";
	await ordinary.goto(`${origin}/#desktop/register`);
	await ordinary
		.getByLabel("Invitation code")
		.fill(operator.issueCode("invite", other));
	await register(ordinary, other);
	await ordinary.getByText("Trial", { exact: true }).waitFor();
	assert.equal(await ordinary.locator("a[download]").count(), 0);
	assert.equal(await responseCode(ordinary), 403);
	if (mac) assert.equal(await responseCode(ordinary, macRoute), 403);
	stage = "revoked tester denial";
	assert(operator.endTest(email));
	assert.equal((await reopened.status("refresh")).plan, "trial");
	assert.equal(await responseCode(tester), 403);
	if (mac) assert.equal(await responseCode(tester, macRoute), 403);
	await tester.reload();
	await tester.getByText("Trial", { exact: true }).waitFor();
	assert.equal(await tester.locator("a[download]").count(), 0);
	assert.equal(unexpected, 0);
	assert.equal(errors, 0);
	console.log(
		`PASS local HTTPS installer delivery, free Pro tester, verified download and browser check with zero uploads. Guest, ordinary and revoked access denied. ${Math.round(performance.now() - started)} ms test. Installers were not executed.`,
	);
} catch (error) {
	// A Playwright failure can otherwise disclose a one-time invitation URL.
	const reason = error instanceof Error ? error.name : "Error";
	throw Error(`Desktop download rehearsal failed during ${stage} (${reason}).`);
} finally {
	for (const context of browser?.contexts() ?? []) await context.close();
	operator?.close();
	const closing = server?.close();
	server?.httpServer.closeAllConnections();
	await closing;
	await browser?.close();
	await rm(root, { recursive: true, force: true });
}
