import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { createAccounts } from "../server/accounts.ts";
import { testTls } from "./test-tls.mjs";

const root = await mkdtemp(join(tmpdir(), "firstcut-owner-live-"));
const directory = join(root, "accounts");
const password = "Disposable local passphrase 326!";
const ownerEmail = "fixture-owner@example.invalid";
const testerEmail = "fixture-editor@example.invalid";
let server, browser, operator;
const errors = [];

// Real UI, cookies, private endpoints, SQLite and report. Only the disposable
// fixture operator can designate or revoke the owner and expire access early.
try {
	const { cert, key, pin } = testTls(root);
	process.env.FIRSTCUT_ACCOUNT_DIR = directory;
	process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
	process.env.FIRSTCUT_TLS_CERT = cert;
	process.env.FIRSTCUT_TLS_KEY = key;
	delete process.env.FIRSTCUT_STUDY_CSV;
	server = await preview({
		preview: { host: "127.0.0.1", port: 0 },
		logLevel: "error",
	});
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	operator = createAccounts(directory);
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});

	async function windowAt(hash = "") {
		const context = await browser.newContext();
		const page = await context.newPage();
		page.setDefaultTimeout(12000);
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto(base + hash);
		return page;
	}
	async function sign(page, email, registration) {
		await page.bringToFront();
		await page.goto(base + (registration ? "/#register" : "/#login"));
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page.getByLabel("Password", { exact: true }).fill(password);
		if (registration)
			await page
				.getByLabel("Invitation code")
				.fill(operator.issueCode("invite", email));
		await page
			.getByRole("button", {
				name: registration ? "Create account" : "Sign in",
				exact: true,
			})
			.click();
		await page.getByRole("heading", { name: "Radar", exact: true }).waitFor();
		const { account } = await page.evaluate(async () =>
			(await fetch("/api/account/session")).json(),
		);
		return account;
	}
	async function read(page, expected) {
		return page.evaluate(async (id) => {
			const response = await fetch("/api/account/owner", {
				headers: { "X-Firstcut-Account": id },
				cache: "no-store",
			});
			return {
				status: response.status,
				cache: response.headers.get("cache-control"),
				body: await response.json(),
			};
		}, expected);
	}

	async function verify(page, id, password) {
		return page.evaluate(
			async ({ id, password }) => {
				const response = await fetch("/api/account/owner/verify", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"X-Firstcut-Account": id,
					},
					body: JSON.stringify({ password }),
				});
				return {
					status: response.status,
					cache: response.headers.get("cache-control"),
					body: await response.json(),
				};
			},
			{ id, password },
		);
	}
	async function checkSignIn(page) {
		await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
		assert.equal(
			await page.getByText(/owner dashboard|site operations/i).count(),
			0,
		);
		assert.equal(
			await page.locator('a[href="#owner"],#owner-panel').count(),
			0,
		);
	}
	const visitor = await windowAt("/#owner");
	await checkSignIn(visitor);
	const anonymous = await read(visitor, "unknown");
	assert.equal(anonymous.status, 404);
	assert.deepEqual(await verify(visitor, "unknown", password), anonymous);

	const tester = await windowAt();
	const regular = await sign(tester, testerEmail, true);
	const testerResult = await read(tester, regular.id);
	assert.deepEqual(testerResult, anonymous);
	assert.deepEqual(await verify(tester, regular.id, password), anonymous);
	await tester.getByRole("button", { name: "Explore sample" }).click();
	await tester.getByRole("button", { name: "Save to Vault" }).first().click();
	await tester.getByRole("link", { name: "Vault", exact: true }).click();
	await tester
		.getByRole("button", { name: "Edit saved moment" })
		.first()
		.click();
	const note = "Private synthetic editor handoff.";
	await tester.getByLabel("Notes", { exact: true }).fill(note);
	await tester.getByRole("button", { name: "Save changes" }).click();
	await tester.getByText(note, { exact: false }).waitFor();
	await tester.getByRole("link", { name: "Settings", exact: true }).click();
	await tester
		.getByRole("heading", { name: "Settings", exact: true })
		.waitFor();
	assert.equal(await tester.locator('a[href="#owner"]').count(), 0);

	const comment = "<img src=x onerror=alert(1)> fixture";
	const shareStatus = await tester.evaluate(
		async ({ id, comment }) =>
			(
				await fetch("/api/account/feedback", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"X-Firstcut-Account": id,
					},
					body: JSON.stringify({
						action: "share",
						worked: comment,
						next_use: "yes",
					}),
				})
			).status,
		{ id: regular.id, comment },
	);
	assert.equal(shareStatus, 200);
	const founder = await windowAt();
	const initial = await sign(founder, ownerEmail, true);
	operator.designateOwner(ownerEmail);
	assert.equal((await read(founder, initial.id)).status, 404);
	await founder.reload();
	const account = await sign(founder, ownerEmail, false);
	assert.equal(account.id, initial.id);
	assert.equal(account.owner, true);
	await founder.getByRole("link", { name: "Settings", exact: true }).click();
	await founder.getByText("Pro · Free owner access").waitFor();
	assert.equal(await founder.locator("[data-billing]").count(), 0);
	await founder.getByRole("link", { name: "Open Intel Lite" }).click();
	await founder.getByText("No published posts yet").waitFor();
	await founder.getByRole("link", { name: "Radar", exact: true }).click();
	const cookie = (await founder.context().cookies()).find(
		(c) => c.name === "firstcut_session",
	);
	assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === "Strict");
	const signedIn = await read(founder, account.id);
	assert.equal(signedIn.status, 200);
	assert.equal(signedIn.cache, "no-store");
	assert.deepEqual(Object.keys(signedIn.body).sort(), ["expiresAt", "report"]);
	assert.ok(signedIn.body.expiresAt > Date.now());
	assert.ok(signedIn.body.expiresAt <= Date.now() + 300000);
	assert.deepEqual(await read(tester, account.id), anonymous);
	assert.deepEqual(await verify(tester, account.id, password), anonymous);

	// A fresh browser opens the bookmark directly. Only the designated account
	// sees the report after completing the normal sign-in form.
	const otherSession = await windowAt("/#owner");
	await checkSignIn(otherSession);
	await otherSession.getByLabel("Email", { exact: true }).fill(ownerEmail);
	await otherSession.getByLabel("Password", { exact: true }).fill(password);
	await otherSession
		.getByRole("button", { name: "Sign in", exact: true })
		.click();
	await otherSession
		.getByRole("heading", { name: "Security activity", exact: true })
		.waitFor();
	assert.equal(new URL(otherSession.url()).hash, "#owner");
	assert.equal(
		await otherSession
			.locator("#owner-panel code, #owner-panel input[type=password]")
			.count(),
		0,
	);
	assert.equal((await read(otherSession, account.id)).status, 200);

	// Expire both dashboard grants in the disposable database without revoking
	// either session. One browser's reauthentication must not unlock the other.
	const fixture = new DatabaseSync(join(directory, "owner.sqlite"));
	try {
		assert.equal(
			fixture.prepare("DELETE FROM password_grants").run().changes,
			2,
		);
	} finally {
		fixture.close();
	}
	const locked = await read(founder, account.id);
	assert.deepEqual(locked, {
		status: 428,
		cache: "no-store",
		body: { error: "Sign in again to view the owner dashboard." },
	});
	assert.deepEqual(await read(otherSession, account.id), locked);
	await otherSession.reload();
	await otherSession.getByLabel("Account password", { exact: true }).waitFor();
	assert.equal(await otherSession.locator(".owner-totals").count(), 0);
	const denied = await verify(
		otherSession,
		account.id,
		"Incorrect fixture password",
	);
	assert.equal(denied.status, 403);
	assert.equal(denied.cache, "no-store");
	assert.deepEqual(await read(otherSession, account.id), locked);

	await founder.bringToFront();
	await founder.getByRole("link", { name: "Settings", exact: true }).click();
	await founder
		.getByRole("link", { name: "Owner dashboard", exact: true })
		.click();
	const input = founder.getByLabel("Account password", { exact: true });
	assert.equal(await input.getAttribute("type"), "password");
	assert.equal(await founder.locator("#owner-panel code").count(), 0);
	await input.fill(password);
	// Check the verification and report requests separately. A rejected renewal
	// must fail here, instead of presenting as a missing chart after a timeout.
	const [renewal, refreshed] = await Promise.all([
		founder
			.waitForResponse(
				(response) =>
					response.url() === `${base}/api/account/owner/verify` &&
					response.request().method() === "POST",
			)
			.then((response) => {
				assert.equal(response.status(), 200, "Owner password renewal");
				return response;
			}),
		founder.waitForResponse(
			(response) =>
				response.url() === `${base}/api/account/owner` &&
				response.request().method() === "GET",
		),
		founder.getByRole("button", { name: "Open dashboard" }).click(),
	]);
	assert.equal(renewal.headers()["cache-control"], "no-store");
	assert.equal(refreshed.status(), 200, "Renewed dashboard report");
	assert.equal(refreshed.headers()["cache-control"], "no-store");
	for (const title of [
		"Service health",
		"Usage and cost",
		"Beta progress",
		"Security activity",
	])
		await founder.getByRole("heading", { name: title, exact: true }).waitFor();
	const nextCookie = (await founder.context().cookies()).find(
		(c) => c.name === cookie.name,
	);
	assert.ok(nextCookie && nextCookie.value !== cookie.value);
	await visitor.context().addCookies([cookie]);
	assert.deepEqual(await read(visitor, account.id), anonymous);
	const granted = await read(founder, account.id);
	assert.equal(granted.status, 200);
	assert.equal(granted.cache, "no-store");
	assert.ok(granted.body.expiresAt > Date.now());
	assert.ok(granted.body.expiresAt <= Date.now() + 300000);
	const rows = granted.body.report.sections.flatMap((section) => section.rows);
	assert.equal(rows.find((row) => row.label === "Current accounts").value, "2");
	assert.equal(rows.find((row) => row.label === "Current projects").value, "1");
	assert.equal(
		rows.find((row) => row.label === "Background workers").value,
		"0 of 2 active",
	);
	assert.equal(
		rows.find((row) => row.label === "Processing speed").value,
		"Awaiting measurements",
	);
	const data = granted.body.report.analytics;
	assert.equal(data.feedback.yes, 1);
	assert.equal(data.feedback.recent[0].worked, comment);
	assert.equal(data.tiers.owner, 1);
	assert.equal(data.tiers.pro, 0);
	assert.equal(data.accounts, 2);
	assert.equal(data.months.length, 6);
	await founder.locator(".owner-comments summary").click();
	await founder.getByText(comment, { exact: true }).waitFor();
	assert.equal(await founder.locator("#owner-panel img").count(), 0);
	for (const width of [320, 390, 1280]) {
		await founder.setViewportSize({ width, height: 820 });
		assert(
			await founder.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth + 1,
			),
		);
	}
	const serialized = JSON.stringify(granted.body);
	for (const sensitive of [
		ownerEmail,
		testerEmail,
		regular.id,
		account.id,
		note,
		password,
		cookie.value,
		"biscuit tin",
	]) {
		assert.equal(
			serialized.includes(sensitive),
			false,
			"The owner response must exclude personal and secret fixture values.",
		);
	}
	assert.deepEqual(await read(otherSession, account.id), locked);
	assert.equal((await read(tester, regular.id)).status, 404);
	if (process.env.FIRSTCUT_TEST_OWNER_SCREENSHOT) {
		assert.equal(await founder.locator("#owner-panel").count(), 1);
		await founder.evaluate(async () => {
			window.scrollTo({ top: 0, behavior: "instant" });
			await document.fonts.ready;
			await new Promise((done) =>
				requestAnimationFrame(() => requestAnimationFrame(done)),
			);
		});
		await founder.screenshot({
			path: process.env.FIRSTCUT_TEST_OWNER_SCREENSHOT,
			animations: "disabled",
		});
	}
	operator.revokeOwner();
	assert.deepEqual(await read(founder, account.id), anonymous);
	assert.deepEqual(await read(otherSession, account.id), anonymous);
	assert.deepEqual(await verify(founder, account.id, password), anonymous);
	await founder.reload();
	await checkSignIn(founder);
	assert.equal(
		await founder.getByRole("heading", { name: "Security activity" }).count(),
		0,
	);
	assert.deepEqual(errors, []);
	console.log(
		"PASS real HTTPS owner UI and service: signed-out and tester denial, stale session revocation at designation, direct sign-in, password renewal and session isolation, redacted live aggregates, owner revocation.",
	);
} finally {
	await browser?.close();
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
