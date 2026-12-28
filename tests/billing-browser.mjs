import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { testTls } from "./test-tls.mjs";

const root = await mkdtemp(join(tmpdir(), "firstcut-test-billing-"));
const directory = join(root, "private");
const errors = [];
const blocked = [];
const button = (scope, name) =>
	scope.getByRole("button", { name, exact: true });
let server, browser, operator;

async function accessibility(page, name) {
	const { fits, issues } = await page.evaluate(async () => ({
		fits: [
			document.documentElement,
			...document.querySelectorAll("dialog[open]"),
		].every((element) => element.scrollWidth <= element.clientWidth),
		issues: (
			await window.axe.run(document, {
				runOnly: {
					type: "tag",
					values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
				},
			})
		).violations.map(({ id, nodes }) => [
			id,
			nodes.map(({ target }) => target),
		]),
	}));
	assert.ok(fits, `${name} must fit without horizontal scrolling`);
	assert.deepEqual(issues, [], `${name} automated accessibility findings`);
}

try {
	const { cert, key, pin } = testTls(root);
	Object.assign(process.env, {
		FIRSTCUT_BILLING: "local",
		FIRSTCUT_PRIVATE_ACCOUNTS: "1",
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
	});
	// Select only the local simulator before loading the application.
	const { startHost } = await import("../server/host.ts");
	const { createAccounts } = await import("../server/accounts.ts");
	server = await startHost(0);
	operator = createAccounts(directory);
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	const billing = `${base}/api/account/billing`;
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});
	async function register(name, width) {
		const context = await browser.newContext({
			viewport: { width, height: 720 },
			serviceWorkers: "block",
		});
		context.setDefaultTimeout(10000);
		// Keep the production CSP. Install the audit library from the local checkout.
		await context.addInitScript({
			path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
		});
		await context.route("**/*", (route) => {
			const target = new URL(route.request().url());
			if (target.origin === base) return route.continue();
			blocked.push(target.origin);
			return route.abort();
		});
		const page = await context.newPage();
		page.on("pageerror", (error) => errors.push(error.message));
		await page.goto(`${base}/#register`);
		assert.equal(
			await page.evaluate(
				async () => (await fetch("/api/account/billing")).status,
			),
			401,
		);
		const email = `${name}@example.invalid`;
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page
			.getByLabel("Invitation code")
			.fill(operator.issueCode("invite", email));
		await page
			.getByLabel("Password", { exact: true })
			.fill("Disposable test rehearsal 153!");
		await button(page, "Create account").click();
		await page.getByRole("heading", { name: "Radar", exact: true }).waitFor();
		const session = () =>
			page.evaluate(async () => (await fetch("/api/account/session")).json());
		const id = (await session()).account.id;
		const read = (owner = id, action, revision) =>
			page.evaluate(
				async ({ owner, action, revision }) => {
					const response = await fetch("/api/account/billing", {
						method: action ? "POST" : "GET",
						headers: {
							"X-Firstcut-Account": owner,
							"Content-Type": "application/json",
						},
						body: action ? JSON.stringify({ action, revision }) : undefined,
					});
					return { status: response.status, body: await response.json() };
				},
				{ owner, action, revision },
			);
		await page.getByRole("link", { name: "Settings", exact: true }).click();
		const panel = page.locator("#billing-panel");
		await button(panel, "Review Starter").waitFor();
		assert.match(await panel.innerText(), /test mode/i);
		async function check(status, starter) {
			const response = await read();
			assert.equal(response.status, 200);
			const state = response.body;
			assert.equal(state.mode, "local");
			assert.equal(state.plan, starter ? "starter" : "trial");
			assert.equal(state.status, status);
			assert.ok(Number.isSafeInteger(state.revision));
			if (starter) assert.ok(state.endsAt > Date.now());
			const seconds = starter ? 36000 : 7200;
			const minutes = starter ? 90 : 30;
			const { usage } = await session();
			assert.equal(usage.maxSeconds, seconds);
			assert.equal(usage.maxRecordingMinutes, minutes);
			await page
				.locator("#account-usage")
				.filter({ hasText: `/ ${seconds / 60}` })
				.filter({ hasText: `${minutes} minutes per recording` })
				.waitFor();
			return state;
		}
		return { id, page, panel, read, check };
	}
	const first = await register("billing-alpha", 320);
	const other = await register("billing-bravo", 1280);
	const { page, panel } = first;
	const dialog = page.getByRole("dialog");
	async function checkImport(minutes) {
		await page.getByRole("link", { name: "Radar", exact: true }).click();
		await button(page, "Import recording").click();
		await dialog
			.locator("#recording-limits")
			.filter({ hasText: `Up to ${minutes} minutes` })
			.waitFor();
		await button(dialog, "Cancel").click();
		await page.getByRole("link", { name: "Settings", exact: true }).click();
		await panel.locator("button").first().waitFor();
	}
	await first.check("trial", false);
	await checkImport(30);
	await other.check("trial", false);
	await accessibility(other.page, "Desktop trial");
	await accessibility(page, "320 px trial");
	await button(panel, "Review Starter").press("Enter");
	await page
		.getByRole("dialog", { name: "Test checkout", exact: true })
		.waitFor();
	assert.match(
		await dialog.innerText(),
		/\$14\.99 USD \/ month plus applicable tax/,
	);
	assert.match(
		await dialog.innerText(),
		/600 transcription minutes.*90 minutes per recording/,
	);
	assert.equal(await dialog.locator("input,iframe").count(), 0);
	await accessibility(page, "320 px test checkout");
	await button(dialog, "Back").click();
	await dialog.waitFor({ state: "hidden" });
	await first.check("trial", false);
	await button(panel, "Review Starter").click();
	async function submit(label, action, status = 200) {
		const [response] = await Promise.all([
			page.waitForResponse(
				(r) =>
					r.url() === billing &&
					r.request().method() === "POST" &&
					r.request().postDataJSON()?.action === action,
			),
			button(dialog, label).click(),
		]);
		assert.equal(response.status(), status, label);
		if (status === 200) await dialog.waitFor({ state: "hidden" });
		return response.request().postDataJSON().revision;
	}
	await submit("Simulate decline", "decline", 402);
	await dialog
		.getByRole("alert")
		.filter({ hasText: /declin/i })
		.first()
		.waitFor();
	await first.check("trial", false);
	const revision = await submit("Confirm test payment", "checkout");
	const active = await first.check("active", true);
	await checkImport(90);
	assert.ok(active.revision > revision);
	assert.equal((await first.read(first.id, "checkout", revision)).status, 409);
	assert.equal((await other.read(first.id)).status, 412);
	assert.equal(
		(await other.read(first.id, "refund", active.revision)).status,
		412,
	);
	assert.deepEqual(await first.check("active", true), active);
	await other.check("trial", false);
	await page.reload();
	await button(panel, "Cancel subscription").waitFor();
	assert.deepEqual(await first.check("active", true), active);
	await accessibility(page, "320 px Starter");
	console.log(
		"PASS local checkout, decline, retry, limits, persistence, stale replay and account isolation",
	);
	await button(panel, "Cancel subscription").click();
	await submit("Confirm cancellation", "cancel");
	const ending = await first.check("canceling", true);
	assert.equal(ending.endsAt, active.endsAt);
	await button(panel, "Resume subscription").click();
	await submit("Confirm renewal", "resume");
	assert.equal((await first.check("active", true)).endsAt, active.endsAt);
	await button(panel, "Test refund").click();
	const refundRevision = await submit("Confirm refund", "refund");
	await panel
		.getByText(/refunded/i)
		.first()
		.waitFor();
	const refunded = await first.check("refunded", false);
	await checkImport(30);
	assert.equal(
		(await first.read(first.id, "refund", refundRevision)).status,
		409,
	);
	assert.deepEqual(await first.check("refunded", false), refunded);
	await other.check("trial", false);
	await accessibility(page, "320 px refund");

	await button(panel, "Review Pro").click();
	await dialog.getByText(/1200 transcription minutes.*Intel Lite/).waitFor();
	assert.match(
		await dialog.innerText(),
		/\$29\.99 USD \/ month plus applicable tax/,
	);
	await accessibility(page, "320 px Pro checkout");
	await submit("Confirm test payment", "checkout");
	await panel.getByRole("heading", { name: "Pro", exact: true }).waitFor();
	assert.equal((await first.read()).body.plan, "pro");
	await page.locator("#account-usage").filter({ hasText: "/ 1200" }).waitFor();
	await checkImport(90);
	await accessibility(page, "320 px Pro");
	await button(panel, "Cancel subscription").click();
	await dialog.getByText(/Keep Pro until/).waitFor();
	await submit("Confirm cancellation", "cancel");
	assert.equal((await first.read()).body.plan, "pro");
	await button(panel, "Resume subscription").click();
	await submit("Confirm renewal", "resume");
	await button(panel, "Test refund").click();
	await dialog.getByText(/full \$29\.99 refund and end Pro/).waitFor();
	await submit("Confirm refund", "refund");
	await first.check("refunded", false);
	await other.check("trial", false);
	console.log(
		"PASS Pro simulation, 1200 minute allowance, cancellation, resume and refund",
	);
	assert.deepEqual(blocked, []);
	assert.deepEqual(errors, []);
	console.log(
		"PASS period-end cancellation, renewal and simulated refund, 320 px and desktop accessibility checks, no external requests",
	);
} finally {
	await browser?.close();
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
