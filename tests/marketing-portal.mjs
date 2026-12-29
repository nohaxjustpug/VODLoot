// Browser rehearsal using synthetic account API replies. No installer is executed.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { preview } from "vite";
import desktop from "../desktop/package.json" with { type: "json" };

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
let browser;
try {
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const context = await browser.newContext({ serviceWorkers: "block" });
	await context.addInitScript({
		path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
	});
	const page = await context.newPage();
	page.setDefaultTimeout(6000);
	const expected = Buffer.from("synthetic release");
	const windows = {
		name: `VODLoot-${desktop.version}-x64.exe`,
		bytes: expected.byteLength,
		sha256: createHash("sha256").update(expected).digest("hex"),
	};
	const macBytes = Buffer.alloc(expected.length, 77);
	const mac = {
		name: `VODLoot-${desktop.version}-arm64.dmg`,
		bytes: macBytes.byteLength,
		sha256: createHash("sha256").update(macBytes).digest("hex"),
	};
	let installer = windows,
		macInstaller;
	let source = "tester";
	const errors = [];
	const requests = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await context.route("**/*", (route) => {
		const req = route.request();
		const { origin: host, pathname } = new URL(req.url());
		requests.push(pathname);
		if (host !== origin || req.method() !== "GET") {
			errors.push(req.url());
			return route.abort();
		}
		const account = {
			id: "synthetic",
			email: "tester@example.invalid",
			owner: source === "owner",
		};
		const usage = {
			tester: source === "tester",
			plan: source === "trial" ? "trial" : "pro",
		};
		switch (pathname) {
			case "/api/workspace-mode":
				return route.fulfill({
					json: {
						privateAccounts: true,
						licensing: true,
						installer,
						macInstaller,
					},
				});
			case "/api/account/session":
				return route.fulfill({ json: { account, usage } });
			case "/api/account/devices":
				return route.fulfill({ json: { ...usage, source, devices: [] } });
			default:
				if (!pathname.startsWith("/api/")) return route.continue();
				errors.push(pathname);
				return route.abort();
		}
	});
	async function open() {
		await page.goto("about:blank");
		await page.goto(`${origin}/#desktop`);
		await page.getByLabel("Link code").waitFor();
		assert.equal(await page.getByRole("tab").count(), 2);
		assert.equal(await page.getByRole("tabpanel").count(), 1);
		for (const platform of ["mac", "windows"])
			assert.equal(
				await page
					.locator(`a[href="https://vodloot.com/download#${platform}"]`)
					.count(),
				1,
			);
		assert.equal(await page.locator('a[href="#plans"]').count(), 0);
		assert.equal(
			await page.locator('a[href="#owner"]').count(),
			source === "owner" ? 1 : 0,
		);
	}
	async function fileCheck(buffer, message, name = windows.name) {
		const count = requests.length;
		const [dialog] = await Promise.all([
			page.waitForEvent("filechooser"),
			page.getByRole("button", { name: "Check downloaded file" }).click(),
		]);
		await dialog.setFiles({
			name,
			mimeType: "application/octet-stream",
			buffer,
		});
		await page
			.getByRole("tabpanel")
			.locator(".lic-result")
			.filter({ hasText: message })
			.waitFor();
		assert.equal(requests.length, count, "Local file check made a request");
	}
	async function checkLayout() {
		assert.deepEqual(
			await page.evaluate(async () => {
				// Measure the selected panel once the short entrance animation has
				// finished. File chooser speed varies between machines.
				await document.fonts.ready;
				await Promise.allSettled(
					document
						.getAnimations()
						.filter((item) =>
							Number.isFinite(item.effect?.getComputedTiming().endTime),
						)
						.map((item) => item.finished),
				);
				const audit = await window.axe.run(document, {
					runOnly: {
						type: "tag",
						values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
					},
				});
				return {
					issues: audit.violations.map((v) => [
						v.id,
						v.nodes.map((n) => n.target),
					]),
					overflow: document.documentElement.scrollWidth > innerWidth,
				};
			}),
			{ issues: [], overflow: false },
		);
	}
	const downloads = page.locator("a[download]");
	const macTab = page.getByRole("tab", { name: /Mac/ });
	const windowsTab = page.getByRole("tab", { name: /Windows/ });
	for (const width of [320, 390, 1280]) {
		await page.setViewportSize({ width, height: 820 });
		await open();
		assert.match(await page.locator("#desktop-panel").innerText(), /unsigned/);
		assert.equal(
			await downloads.getAttribute("href"),
			"/api/account/installer",
		);
		assert.match(await downloads.innerText(), /Windows/);
		await fileCheck(Buffer.from("short"), "size mismatch");
		await fileCheck(Buffer.alloc(expected.length), "File mismatch");
		await fileCheck(expected, "File matches");
		await page.locator("#desktop-panel summary").first().click();
		await page.locator("#desktop-panel details[open] code").waitFor();
		assert.equal(
			await page.locator("#desktop-panel code").textContent(),
			windows.sha256,
		);
		await checkLayout();
		await windowsTab.press("ArrowRight");
		assert.equal(await macTab.getAttribute("aria-selected"), "true");
		assert.equal(await downloads.isVisible(), false);
		assert.match(await page.getByRole("tabpanel").innerText(), /FileVault/);
		await macTab.press("Home");
		assert.equal(await downloads.isVisible(), true);
		if (process.env.FIRSTCUT_SCREENSHOTS === "1")
			await page.screenshot({
				path: `.tools/marketing-portal-${width}.png`,
				animations: "disabled",
				fullPage: true,
			});
	}
	source = "owner";
	await open();
	assert.equal(await downloads.count(), 1);
	for (source of ["trial", "subscription"]) {
		await open();
		assert.equal(await downloads.count(), 0);
		assert.equal(await page.locator("#lic-check-file").count(), 0);
	}
	source = "tester";
	for (installer of [
		undefined,
		{ ...windows, name: "evil-x64.exe" },
		{ ...windows, bytes: 0 },
		{ ...windows, sha256: "<b>invalid</b>" },
	]) {
		await open();
		assert.equal(await downloads.count(), 0);
	}
	installer = mac;
	await open();
	assert.match(await downloads.innerText(), /Mac/);
	assert.equal(await downloads.getAttribute("href"), "/api/account/installer");
	assert.equal(await page.locator("#lic-check-file").count(), 0);
	await fileCheck(macBytes, "File matches", mac.name);
	installer = windows;
	macInstaller = mac;
	for (const width of [320, 1280]) {
		await page.setViewportSize({ width, height: 820 });
		await open();
		await macTab.click();
		const panel = page.getByRole("tabpanel");
		assert.equal(
			await panel.locator("a[download]").getAttribute("href"),
			"/api/account/installer/mac",
		);
		assert.match(await panel.innerText(), /macOS 14/);
		assert.match(await panel.innerText(), /Gatekeeper/);
		assert.match(await panel.innerText(), /notarization/);
		await fileCheck(macBytes, "size mismatch");
		await fileCheck(expected, "File mismatch", mac.name);
		await fileCheck(macBytes, "File matches", mac.name);
		await checkLayout();
		await macTab.press("ArrowLeft");
		assert.equal(
			await panel.locator("a[download]").getAttribute("href"),
			"/api/account/installer",
		);
		await fileCheck(expected, "File matches");
		await checkLayout();
		// A second launch should replace the URL immediately, and neither
		// navigation nor pressing Enter on the code should submit approval.
		await page.goto(`${origin}/#desktop/link/ABCD2345EFGH`);
		await page.locator("#lic-match").waitFor();
		assert.equal(new URL(page.url()).hash, "#desktop");
		assert.equal(await page.locator("#lic-match:focus").count(), 1);
		await page.keyboard.press("Enter");
		await page.getByRole("button", { name: "Approve this device" }).waitFor();
		await checkLayout();
		await page.locator("#lic-cancel").click();
		await page.getByLabel("Link code").waitFor();
		assert.equal(await page.getByLabel("Link code").inputValue(), "");
		assert.equal(await page.locator("#lic-approve").count(), 0);
		await page.goto(`${origin}/#desktop/link/ABCD2345EFGH`);
		await page.locator("#lic-match").waitFor();
		await page.reload();
		await page.getByLabel("Link code").waitFor();
		assert.equal(await page.locator("#lic-approve").count(), 0);
	}
	for (source of ["trial", "subscription"]) {
		await open();
		assert.equal(await downloads.count(), 0);
		assert.equal(await page.locator('input[type="file"]').count(), 0);
	}
	source = "tester";
	macInstaller = { ...mac, name: "bad.dmg" };
	await open();
	assert.equal(
		await page.locator('a[href="/api/account/installer/mac"]').count(),
		0,
	);
	assert.deepEqual(errors, []);
	console.log(
		"PASS synthetic license portal, tester and owner access, hidden downloads, single and dual releases, keyboard platform switch, local file checks with zero uploads, device approval focus, cancellation, reload and mobile and desktop accessibility",
	);
} finally {
	await browser?.close();
	server.httpServer.close();
}
