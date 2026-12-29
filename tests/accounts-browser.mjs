import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { startHost } from "../server/host.ts";
import { checkLandingBrand, checkWordmark } from "./brand.mjs";
import { testTls } from "./test-tls.mjs";

const root = await mkdtemp(join(tmpdir(), "firstcut-account-test-"));
const directory = join(root, "accounts");
const tls = true;
process.env.FIRSTCUT_ACCOUNT_DIR = directory;
process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
let server, browser;
const originalPassword = "Local example only 815!";
let password = originalPassword;
function issueCode(kind, email) {
	return execFileSync(
		process.execPath,
		["scripts/account-access.ts", kind, email],
		{ encoding: "utf8", env: process.env, stdio: ["ignore", "pipe", "pipe"] },
	).trim();
}
try {
	const { cert, key, pin: certificatePin } = testTls(root);
	process.env.FIRSTCUT_TLS_CERT = cert;
	process.env.FIRSTCUT_TLS_KEY = key;
	server =
		process.env.FIRSTCUT_TEST_HOST === "1"
			? await startHost()
			: await preview({ preview: { host: "127.0.0.1", port: 0 } });
	const base = `${tls ? "https" : "http"}://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: certificatePin
			? [`--ignore-certificate-errors-spki-list=${certificatePin}`]
			: [],
	});
	const context = await browser.newContext();
	const page = await context.newPage();
	page.setDefaultTimeout(15000);
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const button = (name) => page.getByRole("button", { name, exact: true });
	const settings = () =>
		page.getByRole("link", { name: "Settings", exact: true }).click();
	const projects = () =>
		page.evaluate(async () => {
			const { account } = await (await fetch("/api/account/session")).json();
			return (
				await (
					await fetch("/api/account/projects", {
						headers: { "X-Firstcut-Account": account.id },
					})
				).json()
			).projects;
		});
	const session = () =>
		page.evaluate(async () => (await fetch("/api/account/session")).json());
	const hero = page.getByRole("heading", {
		name: /Stop watching hours of footage to find one moment/,
	});
	const radar = page.getByRole("heading", {
		name: "Radar",
		level: 1,
		exact: true,
	});
	async function checkVisitor() {
		await hero.waitFor();
		assert.equal(await page.locator(".plan-summary").count(), 1);
		assert.equal(await page.locator(".plan-summary a").count(), 0);
		await button("Create account").waitFor();
		await button("Sign in").waitFor();
		assert.equal(
			await page.getByRole("link", { name: "Vault", exact: true }).count(),
			0,
		);
	}
	async function checkRadar() {
		await radar.waitFor();
		assert.equal(await page.locator(".plan-summary").count(), 0);
		assert.equal(await hero.count(), 0);
		assert.equal(
			await page.getByRole("link", { name: "Overview", exact: true }).count(),
			0,
		);
	}
	async function auth(email, register, credential = password) {
		if (register) {
			await button("Create account").click();
			await page.getByLabel("Invitation code").fill(issueCode("invite", email));
		} else if (await hero.isVisible()) {
			await button("Sign in").click();
		}
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page.getByLabel("Password", { exact: true }).fill(credential);
		await button(register ? "Create account" : "Sign in").click();
		await checkRadar();
	}
	async function logout() {
		await settings();
		await button("Sign out").click();
		await checkVisitor();
	}
	for (const [variant, title] of [
		["time-saved", "Start your cut list at a timestamp."],
		["overlooked-moments", "What else was in that recording?"],
		["past-performance", "What would you try on the next cut?"],
	]) {
		await page.goto(`${base}/?message=${variant}`);
		await page.getByRole("heading", { name: title, exact: true }).waitFor();
		if (variant === "time-saved" && process.env.FIRSTCUT_SCREENSHOTS === "1")
			await page.screenshot({
				path: "evidence/study-visitor.png",
				fullPage: true,
			});
		await button("Create account").waitFor();
		await page.locator(".samplepick").first().click();
		await page.getByRole("dialog").waitFor();
		await page.keyboard.press("Escape");
	}
	await page.goto(`${base}/?message=unlisted`);
	await checkVisitor();
	console.log(
		"PASS three signed-out message previews, sample context and unknown-message fallback",
	);
	await page.goto(base);
	await checkVisitor();
	await checkLandingBrand(page);
	const proof = button("Read in context");
	const sampleQuote = page.locator(".proofquote blockquote");
	const originalQuote = await sampleQuote.innerText();
	for (const label of ["Next", "Next", "Previous", "Previous"]) {
		const previous = await sampleQuote.innerText();
		await button(`${label} sample highlight`).click();
		const current = await sampleQuote.innerText();
		assert.notEqual(current, previous);
		assert.equal(await page.locator(".proofscale .selected").count(), 1);
		await proof.click();
		await page
			.getByRole("dialog")
			.getByText(current, { exact: true })
			.first()
			.waitFor();
		await page.keyboard.press("Escape");
	}
	assert.equal(await sampleQuote.innerText(), originalQuote);
	await proof.focus();
	await page.keyboard.press("Enter");
	const excerpt = await page.locator(".proofquote blockquote").innerText();
	await page
		.getByRole("dialog")
		.getByText(excerpt, { exact: true })
		.first()
		.waitFor();
	await page.keyboard.press("Escape");
	assert.ok(await proof.evaluate((el) => document.activeElement === el));
	const projectWrites = [];
	page.on("request", (request) => {
		if (
			new URL(request.url()).pathname.startsWith("/api/account/projects") &&
			request.method() !== "GET"
		)
			projectWrites.push(request.method());
	});
	await page.locator(".samplepick").first().click();
	await page.getByRole("dialog").waitFor();
	await page.keyboard.press("Escape");
	await page.getByRole("dialog").waitFor({ state: "hidden" });
	assert.deepEqual(projectWrites, []);
	assert.equal((await session()).account, null);
	assert.equal(
		(
			await context.request.post(`${base}/api/transcribe`, {
				ignoreHTTPSErrors: tls,
			})
		).status(),
		401,
	);
	await button("Create account").click();
	await page.getByLabel("Email", { exact: true }).fill("alpha@example.invalid");
	await checkWordmark(page);
	await page.getByLabel("Invitation code").fill("invalid-test-code");
	await page.getByLabel("Password", { exact: true }).fill(password);
	await button("Create account").click();
	await page.waitForFunction(() =>
		document.querySelector("#auth-error")?.textContent.trim(),
	);
	await button("Sign in").click();
	await auth("alpha@example.invalid", true);
	await page.goto(`${base}/?message=past-performance`);
	await checkRadar();
	await checkWordmark(page);
	await settings();
	await button("Write feedback").click();
	await page
		.getByLabel("Where did you get stuck?")
		.fill("Testing a private study response.");
	const [study] = await Promise.all([
		page.waitForEvent("download"),
		button("Download answers").click(),
	]);
	assert.equal(study.suggestedFilename(), "vodloot-study-feedback.json");
	assert.deepEqual(JSON.parse(await readFile(await study.path(), "utf8")), {
		form: "firstcut-study-v1",
		answers: { obstacle: "Testing a private study response." },
	});
	await page.goto(base);
	await checkRadar();
	const sessionCookie = (await context.cookies()).find(
		(c) => c.name === "firstcut_session",
	);
	assert.ok(sessionCookie?.httpOnly);
	assert.equal(sessionCookie.secure, tls);
	assert.deepEqual(await projects(), []);
	await page.goto(base);
	await checkRadar();
	await page.goto(`${base}/#workspace`);
	await checkRadar();
	await page.reload();
	await checkRadar();
	await button("Explore sample").click();
	await button("Save to Vault").first().click();
	await button("Saved to Vault").first().waitFor();
	const [{ record }] = await projects();
	assert.equal(Object.keys(record.annotations).length, 1);
	await page.reload();
	await button("Saved to Vault").first().waitFor();
	assert.deepEqual(
		await page.evaluate(() =>
			Object.keys(localStorage).filter((k) => k.startsWith("firstcut:")),
		),
		[],
	);
	await page.goto(`${base}/#vault`);
	await page
		.getByRole("heading", { name: "Vault", level: 1, exact: true })
		.waitFor();
	await page.goto(`${base}/#settings`);
	await page
		.getByRole("heading", { name: "Settings", level: 1, exact: true })
		.waitFor();
	const uid = (await session()).account.id;
	await logout();
	await page.goBack();
	assert.equal((await session()).account, null);
	await page.waitForFunction(
		() =>
			document.querySelector("h1") &&
			!document.querySelector("nav a[href='#vault']"),
	);
	assert.equal(
		await page.getByRole("link", { name: "Settings", exact: true }).count(),
		0,
	);
	await page.goto(base);
	await checkVisitor();
	await auth("bravo@example.invalid", true);
	assert.deepEqual(await projects(), []);
	assert.equal((await session()).usage.projects, 0);
	const staleWrite = await context.request.delete(
		`${base}/api/account/projects/${record.project.id}`,
		{
			headers: { Origin: base, "X-Firstcut-Account": uid },
			ignoreHTTPSErrors: tls,
			data: { revision: 1 },
		},
	);
	assert.equal(staleWrite.status(), 412);
	await button("Explore sample").click();
	await button("Save to Vault").last().click();
	await button("Saved to Vault").waitFor();
	const bravoProjects = await projects();
	assert.equal(bravoProjects.length, 1);
	assert.notEqual(bravoProjects[0].record.project.id, record.project.id);
	await logout();
	await auth("alpha@example.invalid", false);
	assert.equal((await projects())[0].record.project.id, record.project.id);
	await settings();
	await page.getByRole("heading", { name: "Account usage" }).waitFor();
	assert.equal((await session()).usage.maxSeconds, 7200);
	console.log(
		"PASS visitor sample preview, sign-up and returning sign-in to Radar, direct workspace links, persisted Vault save, sign-out, owner isolation, stale-tab refusal and account usage",
	);

	if (process.env.FIRSTCUT_TEST_SPEECH === "1") {
		await page.getByRole("link", { name: "Radar", exact: true }).click();
		await button("Import recording").click();
		const dialog = page.getByRole("dialog");
		await dialog
			.getByLabel("Recording file")
			.setInputFiles("examples/clock-workshop.mp4");
		await dialog.getByRole("checkbox").check();
		await dialog
			.getByRole("button", { name: "Transcribe and analyze" })
			.click();
		await dialog.waitFor({ state: "hidden", timeout: 120000 });
		await page
			.getByText("Automatic transcript", { exact: false })
			.first()
			.waitFor();
		const bill = (await session()).usage;
		assert.ok(bill.usedSeconds >= 19 && bill.usedSeconds <= 21);
		assert.equal(bill.projects, 2);
		await button("Edit clip").first().click();
		const editor = page.getByRole("dialog", { name: "Cut editor" });
		await editor.getByLabel("Cut title").fill("Workshop introduction");
		await editor.getByLabel("Start (seconds)").fill("1");
		await editor.getByLabel("End (seconds)").fill("3");
		await editor.getByRole("button", { name: "Add to sequence" }).click();
		await editor
			.locator("li")
			.getByText("Workshop introduction", { exact: false })
			.first()
			.waitFor();
		await editor.getByRole("button", { name: "Close editor" }).click();
		const saved = (await projects()).find(
			(p) => p.record.project.transcriptOrigin === "whisper-local",
		);
		assert.equal(saved.record.cutDraft.cuts[0].start_ms, 1000);
		await page.reload();
		await button("Open cut editor").click();
		await page
			.getByRole("dialog", { name: "Cut editor" })
			.locator("li")
			.getByText("Workshop introduction", { exact: false })
			.first()
			.waitFor();
		await page
			.getByRole("dialog", { name: "Cut editor" })
			.getByRole("button", { name: "Close editor" })
			.click();
		console.log(
			"PASS real signed-in transcription charged " +
				bill.usedSeconds +
				" seconds, clip trimmed from attached recording and sequence recovered after reload",
		);
	}
	await logout();
	await button("Sign in").click();
	await button("Reset password").click();
	const email = "alpha@example.invalid";
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Recovery code").fill(issueCode("recover", email));
	password = "Another local sample password!";
	await page.getByLabel("New password", { exact: true }).fill(password);
	await button("Reset password").click();
	await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
	assert.equal((await session()).account, null);
	await auth(email, false);
	assert.ok(
		(await projects()).some((p) => p.record.project.id === record.project.id),
	);
	console.log(
		`PASS ${tls ? "HTTPS with Secure cookie" : "loopback HTTP"}: invitation required, operator recovery and original project access`,
	);
	await settings();
	const ownerState = await session();
	const ownerProjects = await projects();
	const [download] = await Promise.all([
		page.waitForEvent("download"),
		button("Export workspace").click(),
	]);
	assert.equal(download.suggestedFilename(), "vodloot-workspace.json");
	assert.equal(await download.failure(), null);
	const contents = await readFile(await download.path(), "utf8");
	const archive = JSON.parse(contents);
	assert.deepEqual(
		Object.keys(archive).sort(),
		[
			"version",
			"account",
			"projects",
			"usage",
			"monthlyUsage",
			"publications",
			"recordingJobs",
		].sort(),
	);
	assert.equal(archive.version, 1);
	assert.deepEqual(archive.publications, []);
	assert.deepEqual(archive.usage, ownerState.usage);
	assert.equal(
		archive.monthlyUsage.reduce((total, row) => total + row.seconds, 0),
		ownerState.usage.usedSeconds,
	);
	const jobList = await page.evaluate(
		async (owner) =>
			(
				await (
					await fetch("/api/account/recording-jobs", {
						headers: { "X-Firstcut-Account": owner },
					})
				).json()
			).jobs,
		uid,
	);
	assert.deepEqual(archive.recordingJobs, jobList);
	assert.deepEqual(archive.account, ownerState.account);
	assert.deepEqual(archive.projects, ownerProjects);
	const oldCookies = await context.cookies();
	const oldSession = oldCookies.find((c) => c.name === "firstcut_session");
	assert.ok(oldSession?.value);
	for (const excluded of [
		oldSession.value,
		password,
		originalPassword,
		"bravo@example.invalid",
		bravoProjects[0].record.project.id,
	])
		assert.ok(
			!contents.includes(excluded),
			"Export contained credentials or another workspace",
		);
	assert.ok(
		!/"(?:password(?:_hash)?|salt|sessions?|access_codes|token|digest|worker_pid)"\s*:/i.test(
			contents,
		),
		"Export contains internal credentials or worker metadata",
	);

	await button("Delete account").click();
	const deletion = page.getByRole("dialog");
	await deletion.getByRole("button", { name: "Cancel", exact: true }).click();
	await deletion.waitFor({ state: "hidden" });
	assert.deepEqual((await session()).account, ownerState.account);

	await button("Delete account").click();
	await deletion
		.getByLabel("Current password")
		.fill("Incorrect private password");
	const confirmation = deletion.getByLabel("Type DELETE", { exact: true });
	await confirmation.fill("KEEP");
	await deletion
		.getByRole("button", { name: "Delete permanently", exact: true })
		.click();
	assert.equal(
		await confirmation.evaluate((input) => input.validity.patternMismatch),
		true,
	);
	await confirmation.fill("DELETE");
	await deletion
		.getByRole("button", { name: "Delete permanently", exact: true })
		.click();
	await deletion
		.getByRole("alert")
		.filter({ hasText: /current password was incorrect/i })
		.waitFor();
	assert.deepEqual(await projects(), ownerProjects);
	await deletion.getByLabel("Current password").fill(password);
	await deletion
		.getByRole("button", { name: "Delete permanently", exact: true })
		.click();
	await checkVisitor();
	assert.equal((await session()).account, null);
	const replay = await browser.newContext({ ignoreHTTPSErrors: tls });
	try {
		await replay.addCookies([oldSession]);
		const res = await replay.request.get(`${base}/api/account/projects`, {
			headers: { Origin: base, "X-Firstcut-Account": uid },
		});
		assert.equal(res.status(), 401);
	} finally {
		await replay.close();
	}
	await button("Sign in").click();
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Password", { exact: true }).fill(password);
	await button("Sign in").click();
	await page.waitForFunction(() =>
		document.querySelector("#auth-error")?.textContent.trim(),
	);
	assert.equal((await session()).account, null);
	await auth("bravo@example.invalid", false, originalPassword);
	assert.deepEqual(await projects(), bravoProjects);
	console.log(
		"PASS owner-only JSON download, canceled and incorrect-password deletion, session revocation, deleted account sign-in refusal and surviving workspace",
	);
	assert.deepEqual(errors, []);
} finally {
	await browser?.close();
	if (server) await new Promise((resolve) => server.httpServer.close(resolve));
	await rm(root, { recursive: true, force: true });
}
