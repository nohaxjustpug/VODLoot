import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

// Real UI, cookies, private endpoints, SQLite and report. Only the OS operator
// prompt is replaced by calls to its trusted local functions on this fixture.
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

	const visitor = await windowAt("/#owner");
	await visitor.getByRole("button", { name: "Create account" }).waitFor();
	const anonymous = await read(visitor, "unknown");
	assert.equal(anonymous.status, 404);
	assert.equal(await visitor.locator('a[href="#owner"]').count(), 0);

	const tester = await windowAt();
	const regular = await sign(tester, testerEmail, true);
	const testerResult = await read(tester, regular.id);
	assert.deepEqual(testerResult, anonymous);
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
	const locked = await read(founder, account.id);
	assert.equal(locked.status, 428);
	assert.equal(locked.cache, "no-store");
	assert.ok(locked.body.challenge && !locked.body.report);

	const otherSession = await windowAt();
	await sign(otherSession, ownerEmail, false);
	const separate = await read(otherSession, account.id);
	assert.equal(separate.status, 428);
	assert.notEqual(separate.body.challenge, locked.body.challenge);
	const code = operator.authorizeOwner(locked.body.challenge);
	// A second authenticated browser belonging to the same synthetic owner
	// must still complete its own verification.
	const denied = await otherSession.evaluate(
		async ({ id, challenge, code }) => {
			const response = await fetch("/api/account/owner/verify", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Firstcut-Account": id,
				},
				body: JSON.stringify({ challenge, code }),
			});
			return response.status;
		},
		{ id: account.id, challenge: locked.body.challenge, code },
	);
	assert.equal(denied, 403);

	await founder.bringToFront();
	await founder.getByRole("link", { name: "Settings", exact: true }).click();
	await founder
		.getByRole("link", { name: "Owner dashboard", exact: true })
		.click();
	await founder.getByLabel("Authorization code").fill(code);
	await founder.getByRole("button", { name: "Open dashboard" }).click();
	for (const title of [
		"Service health",
		"Usage and cost",
		"Beta progress",
		"Security activity",
	])
		await founder.getByRole("heading", { name: title, exact: true }).waitFor();
	const granted = await read(founder, account.id);
	assert.equal(granted.status, 200);
	assert.equal(granted.cache, "no-store");
	assert.ok(granted.body.expiresAt > Date.now());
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
	const serialized = JSON.stringify(granted.body);
	for (const sensitive of [
		ownerEmail,
		testerEmail,
		regular.id,
		account.id,
		note,
		password,
		cookie.value,
		code,
		locked.body.challenge,
		"biscuit tin",
	]) {
		assert.equal(
			serialized.includes(sensitive),
			false,
			"The owner response must exclude personal and secret fixture values.",
		);
	}
	assert.equal((await read(otherSession, account.id)).status, 428);
	assert.equal((await read(tester, regular.id)).status, 404);
	if (process.env.FIRSTCUT_TEST_OWNER_SCREENSHOT) {
		await founder.screenshot({
			path: process.env.FIRSTCUT_TEST_OWNER_SCREENSHOT,
			fullPage: true,
		});
	}
	operator.revokeOwner();
	assert.deepEqual(await read(founder, account.id), anonymous);
	assert.deepEqual(await read(otherSession, account.id), anonymous);
	await founder.reload();
	await founder.getByRole("button", { name: "Create account" }).waitFor();
	assert.equal(
		await founder.getByRole("heading", { name: "Security activity" }).count(),
		0,
	);
	assert.deepEqual(errors, []);
	console.log(
		"PASS real HTTPS owner UI and service: signed-out and tester denial, stale session revocation at designation, second-session isolation, single-session verification, redacted live aggregates, owner revocation.",
	);
} finally {
	await browser?.close();
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
