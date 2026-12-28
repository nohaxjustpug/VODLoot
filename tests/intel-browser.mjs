// Disposable workspace, original sample transcript and explicitly synthetic post counts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { startHost } from "../server/host.ts";
import { testTls } from "./test-tls.mjs";

const root = await mkdtemp(join(tmpdir(), "vodloot-intel-"));
let browser, server;
try {
	const { cert, key, pin } = testTls(root);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: join(root, "accounts"),
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_BILLING: "local",
	});
	server = await startHost();
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	const email = "tester@example.invalid";
	const access = (kind) =>
		execFileSync(process.execPath, ["scripts/account-access.ts", kind, email], {
			encoding: "utf8",
			env: { ...process.env, VODLOOT_INVITE_ORIGIN: base },
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();
	const link = new URL(access("tester"));
	assert.equal(link.origin, base);
	assert.match(link.hash, /^#tester\/[\w-]{43}$/);
	const secret = link.hash.slice(8);
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});
	const page = await browser.newPage({
		viewport: { width: 1280, height: 870 },
	});
	await page.addInitScript({
		path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
	});
	page.setDefaultTimeout(9000);
	const errors = [];
	const calls = [];
	page.on("pageerror", (e) => errors.push(e.message));
	page.on("request", (req) => calls.push(req.url()));
	const button = (name) => page.getByRole("button", { name, exact: true });
	const nav = (name) => page.getByRole("link", { name, exact: true });
	const dialog = page.getByRole("dialog");
	async function check(name, width) {
		await page.setViewportSize({ width, height: 870 });
		const report = await page.evaluate(async () => {
			const checks = await window.axe.run(document, {
				runOnly: {
					type: "tag",
					values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
				},
			});
			return {
				width: Math.max(
					0,
					document.documentElement.scrollWidth - window.innerWidth,
				),
				violations: checks.violations.map((x) => [
					x.id,
					x.nodes.map((n) => n.target),
				]),
			};
		});
		assert.deepEqual(report, { width: 0, violations: [] });
		if (process.env.FIRSTCUT_SCREENSHOTS === "1")
			await page.screenshot({
				path: `.tools/fixture-${name}-${width}.png`,
				fullPage: !(await dialog.count()),
			});
	}
	await page.goto(link.href);
	await page.getByRole("heading", { name: "Join the private beta" }).waitFor();
	assert.equal(new URL(page.url()).hash, "#register");
	assert.ok(!(await page.content()).includes(secret));
	assert.equal(await page.getByLabel("Invitation code").count(), 0);
	await check("invitation", 390);
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page
		.getByLabel("Password", { exact: true })
		.fill("Private test password 301");
	await button("Create account").click();
	await button("Explore sample").waitFor();
	assert.equal(await nav("Upgrade").count(), 0);
	await nav("Settings").click();
	await page.getByText("Pro · Free tester access").waitFor();
	assert.equal(await page.locator("[data-billing]").count(), 0);
	await page.goto(`${base}/#plans`);
	await page.getByText("Pro · Free tester access").waitFor();
	await nav("Open Intel Lite").click();
	await page.getByText("No published posts yet").waitFor();
	await nav("Radar").click();
	await button("Explore sample").click();
	await button("Save to Vault").first().click();
	await button("Saved to Vault").first().waitFor();
	await button("Save to Vault").first().click();
	await page
		.getByRole("button", { name: "Saved to Vault", exact: true })
		.nth(1)
		.waitFor();
	await nav("Vault").click();

	async function log(index, platform, views, retention) {
		await button("Log post").nth(index).click();
		await dialog.getByLabel("Platform").selectOption(platform);
		await dialog.getByLabel("Views").fill(String(views));
		await dialog.getByLabel("Likes").fill("20");
		await dialog.getByLabel("Comments").fill("3");
		await dialog.getByLabel("Shares").fill("4");
		await dialog.getByLabel("Retention %").fill(retention);
		await dialog.getByLabel("Post URL").fill("https://example.invalid/sample");
		if (!index) await check("form", 320);
		await button("Save post").click();
		await page.getByText("Post saved.").waitFor();
	}
	await log(0, "TikTok", 1000, "65");
	await nav("Vault").click();
	await page.getByText("Posted · TikTok").waitFor();
	await log(1, "YouTube Shorts", 700, "");
	await page.reload();
	await button("Compare posts").waitFor();
	await page.locator(".intel-totals").getByText("1,700").waitFor();
	await check("intel", 1280);
	await check("intel", 320);
	await button("Compare posts").click();
	await page.getByRole("table").waitFor();
	await check("compare", 320);
	await page.keyboard.press("Escape");
	await button("Edit").first().click();
	await dialog.getByLabel("Views").fill("1200");
	await button("Save changes").click();
	await page.getByText("Post saved.").waitFor();
	await page.locator(".intel-totals").getByText("1,900").waitFor();
	await button("Remove").first().click();
	await button("Remove post").click();
	await page.getByText("Post removed.").waitFor();
	assert.equal(await page.locator(".intel-results li").count(), 1);
	assert.ok(
		calls.every(
			(url) =>
				!url.includes(secret) &&
				!url.includes("/api/account/billing") &&
				new URL(url).origin === base,
		),
	);
	const denied = await page.evaluate(async () => {
		const session = await (await fetch("/api/account/session")).json();
		return (
			await fetch("/api/account/billing", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Firstcut-Account": session.account.id,
				},
				body: JSON.stringify({ action: "checkout", tier: "pro", revision: 0 }),
			})
		).status;
	});
	assert.equal(denied, 403);
	access("end-test");
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await nav("View Pro").waitFor();
	assert.equal(await page.locator(".intel-results").count(), 0);
	assert.deepEqual(errors, []);
	console.log(
		"PASS single-use tester link, no card or billing calls, real Vault to Intel save, edit, compare, delete, downgrade and accessible mobile + desktop.",
	);
} finally {
	await browser?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
