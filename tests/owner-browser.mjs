import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { preview } from "vite";

// Disposable UI fixtures. Server-side grants and transport have separate integration tests.
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const base = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({
		viewport: { width: 320, height: 720 },
	});
	const page = await context.newPage();
	page.setDefaultTimeout(6000);
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.message));
	const owner = {
		id: "synthetic-owner",
		email: "owner@example.invalid",
		owner: true,
	};
	const other = { id: "synthetic-tester", email: "tester@example.invalid" };
	let identity = other;
	let expiresAt = 0;
	let duration = 300000;
	let reads = 0;
	const challenge = "fixture-challenge-0123456789";
	const code = "disposable-test-code";
	const privateValue = "SYNTHETIC OWNER REPORT";
	await page.route("**/api/**", (route) => {
		const req = route.request();
		const path = new URL(req.url()).pathname;
		switch (path) {
			case "/api/workspace-mode":
				return route.fulfill({ json: { privateAccounts: true } });
			case "/api/account/session":
				return route.fulfill({ json: { account: identity, usage: null } });
			case "/api/account/projects":
				return route.fulfill({ json: { projects: [] } });
			case "/api/transcribe/queue":
			case "/api/account/recording-jobs":
				return route.fulfill({ json: { jobs: [] } });
			case "/api/account/owner":
				reads++;
				if (
					identity !== owner ||
					req.headers()["x-firstcut-account"] !== owner.id
				)
					return route.fulfill({ status: 404, json: { error: "Unavailable" } });
				if (expiresAt <= Date.now())
					return route.fulfill({
						status: 428,
						json: { challenge, error: "Verify" },
					});
				return route.fulfill({
					json: {
						expiresAt,
						report: {
							generatedAt: Date.now(),
							sections: [
								{
									title: "Service health",
									rows: [{ label: "Current status", value: privateValue }],
								},
								{
									title: "Usage and cost",
									rows: [
										{
											label: "Hosting cost",
											value: "Billing data unavailable",
										},
									],
								},
								{
									title: "Beta progress",
									rows: [
										{
											label: "Participants",
											value: "No study data configured",
										},
									],
								},
								{
									title: "Security activity",
									rows: [{ label: "Owner access", value: "Fixture event" }],
								},
							],
						},
					},
				});
			case "/api/account/owner/verify":
				assert.equal(req.headers()["x-firstcut-account"], owner.id);
				if (
					req.postDataJSON().code !== code ||
					req.postDataJSON().challenge !== challenge
				)
					return route.fulfill({
						status: 403,
						json: { error: "Verification failed" },
					});
				expiresAt = Date.now() + duration;
				return route.fulfill({ json: { ok: true } });
			default:
				throw new Error(`Unexpected fixture request: ${path}`);
		}
	});
	const link = page.getByRole("link", { name: "Owner dashboard", exact: true });
	const secret = page.getByText(privateValue, { exact: true });
	await page.goto(`${base}/#owner`);
	await page.getByRole("heading", { name: "Radar", exact: true }).waitFor();
	assert.equal(await link.count(), 0);
	identity = null;
	await page.goto(`${base}/?visitor#owner`);
	await page.getByRole("button", { name: "Create account" }).waitFor();
	assert.equal(await link.count(), 0);
	assert.equal(reads, 0);
	identity = owner;
	await page.goto(`${base}/?private#settings`);
	await link.click();
	const input = page.getByLabel("Authorization code");
	const verify = page.getByRole("button", { name: "Open dashboard" });
	await input.fill("wrong");
	await verify.click();
	await page
		.getByRole("alert")
		.filter({ hasText: "Authorization failed" })
		.waitFor();
	assert.equal(await secret.count(), 0);
	await page.getByRole("button", { name: "Check access again" }).click();
	await input.fill(code);
	await verify.click();
	await secret.waitFor();
	assert.equal(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
		true,
	);
	assert.equal(
		await page.evaluate(() => localStorage.length + sessionStorage.length),
		0,
	);
	await page.addScriptTag({
		path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
	});
	const findings = await page.evaluate(async () =>
		(
			await window.axe.run(document, {
				runOnly: {
					type: "tag",
					values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
				},
			})
		).violations.map((v) => v.id),
	);
	assert.deepEqual(findings, []);
	await page.evaluate(() => {
		Object.defineProperty(document, "hidden", {
			value: true,
			configurable: true,
		});
		document.dispatchEvent(new Event("visibilitychange"));
	});
	assert.equal(await secret.count(), 0);
	const previousReads = reads;
	await page.evaluate(() => {
		delete document.hidden;
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await secret.waitFor();
	assert.ok(reads > previousReads);
	await page.getByRole("link", { name: "Back to Settings" }).click();
	await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
	assert.equal(await secret.count(), 0);
	expiresAt = 0;
	duration = 750;
	await link.click();
	await input.fill(code);
	await verify.click();
	await secret.waitFor();
	await page
		.getByRole("alert")
		.filter({ hasText: "Owner verification expired" })
		.waitFor();
	assert.equal(await secret.count(), 0);
	duration = 300000;
	await page.getByRole("button", { name: "Check access again" }).click();
	await input.fill(code);
	await verify.click();
	await secret.waitFor();
	await page.evaluate(() =>
		window.dispatchEvent(
			new PageTransitionEvent("pagehide", { persisted: true }),
		),
	);
	assert.equal(await secret.count(), 0);
	identity = other;
	await page.evaluate(() =>
		window.dispatchEvent(
			new PageTransitionEvent("pageshow", { persisted: true }),
		),
	);
	await page.getByRole("heading", { name: "Radar", exact: true }).waitFor();
	assert.equal(await link.count(), 0);
	assert.equal(await secret.count(), 0);
	assert.deepEqual(errors, []);
	console.log(
		"PASS synthetic owner UI: guest and tester routing, invalid code, verified read-only report, narrow accessibility, expiry, hidden-tab clearing, session change and history restoration.",
	);
} finally {
	await browser?.close();
	await server.close();
}
