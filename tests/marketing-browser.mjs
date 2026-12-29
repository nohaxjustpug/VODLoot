// Exercise only the standalone site. Never follow a link off this local server.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { publicFiles, startMarketing } from "../scripts/marketing.ts";
import { parseTranscript, SAMPLE } from "../src/engine.ts";

const pages = [
	"/",
	"/pricing.html",
	"/download.html",
	"/testers.html",
	"/affiliates.html",
	"/support.html",
	"/terms.html",
	"/privacy.html",
	"/billing.html",
];

const files = publicFiles();
const server = await startMarketing(0, files);
let browser;
try {
	const base = `http://127.0.0.1:${server.address().port}`;
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const context = await browser.newContext({ serviceWorkers: "block" });
	await context.addInitScript({
		path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
	});
	const errors = [];
	await context.route("**/*", (route) => {
		const req = route.request();
		const target = new URL(req.url());
		if (
			target.origin !== base ||
			target.pathname.startsWith("/api/") ||
			req.method() !== "GET"
		) {
			errors.push(`Unexpected request to ${target.origin}${target.pathname}`);
			return route.abort();
		}
		return route.continue();
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10000);
	page.on("pageerror", (err) => errors.push(err.message));
	page.on("response", (response) => {
		if (response.status() >= 400)
			errors.push(`${response.status()} ${response.url()}`);
	});
	const links = new Set();
	const targets = new Map();
	// A load event can arrive before Chrome reveals the incoming document.
	// Wait for that presentation before another navigation or viewport change.
	async function settleNavigation() {
		await page.evaluate(async () => {
			await new Promise((ready) => requestAnimationFrame(ready));
			await document.activeViewTransition?.finished;
		});
	}
	async function inspect(name, width) {
		await settleNavigation();
		const report = await page.evaluate(async () => {
			await document.fonts.ready;
			const result = await window.axe.run(document, {
				runOnly: {
					type: "tag",
					values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
				},
			});
			return {
				overflow: document.documentElement.scrollWidth > window.innerWidth,
				dialogOverflow: Array.from(
					document.querySelectorAll("dialog[open]"),
				).some((el) => el.scrollWidth > el.clientWidth),
				violations: result.violations.map((v) => [
					v.id,
					v.nodes.map((n) => n.target),
				]),
			};
		});
		assert.deepEqual(
			report,
			{ overflow: false, dialogOverflow: false, violations: [] },
			`${name} at ${width}px: ${JSON.stringify(report)}`,
		);
		if (process.env.FIRSTCUT_SCREENSHOTS === "1") {
			// Full-page screenshots resize the capture surface. Wait for cross-document
			// transitions first so the preceding page cannot appear above the new one.
			await page.evaluate(async () => {
				await document.activeViewTransition?.finished;
				await Promise.allSettled(
					document
						.getAnimations()
						.filter((animation) => animation.timeline === document.timeline)
						.map((animation) => animation.finished),
				);
			});
			await page.screenshot({
				path: `.tools/marketing-${name}-${width}.png`,
				fullPage: name !== "sample",
			});
		}
	}
	for (const width of [320, 390, 1280]) {
		await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
		for (const path of pages) {
			const response = await page.goto(base + path);
			assert.equal(response.status(), 200, path);
			assert.equal(await response.headerValue("set-cookie"), null);
			assert.equal(await page.locator("h1").count(), 1, path);
			assert.ok((await page.title()).trim(), path);
			await inspect(path === "/" ? "home" : path.slice(1, -5), width);
			targets.set(
				path,
				await page.locator("[id]").evaluateAll((els) => els.map((el) => el.id)),
			);
			for (const href of await page
				.locator("a[href]")
				.evaluateAll((els) => els.map((el) => el.href))) {
				const target = new URL(href);
				if (target.origin === base && target.protocol === "http:")
					links.add(href);
			}
			if (["/testers.html", "/affiliates.html"].includes(path)) {
				await page.locator("#email").fill("sample@example.org");
				await page.locator("select").selectOption({ index: 1 });
				if (path === "/testers.html") {
					await page.locator("#windows").check();
					await page.locator("[name=windows]").check();
				}
				await page.locator("[name=consent]").check();
				await page.locator("button[type=submit]").click();
				assert.match(
					await page.getByRole("status").innerText(),
					/Nothing was sent/,
				);
			}
			if (path === "/download.html") {
				assert.equal(
					await page
						.locator("#windows .download-copy .primary")
						.getAttribute("href"),
					"/testers.html#windows",
				);
				assert.ok(
					await page
						.locator("#windows .download-preview img")
						.evaluate((image) => image.complete && image.naturalWidth > 0),
				);
				assert.equal(
					await page.locator("header nav [aria-current]").innerText(),
					"Download",
				);
				assert.match(await page.locator("h1").innerText(), /Windows/);
				assert.match(await page.locator("#setup").innerText(), /unsigned/);
				const windows = page.getByRole("tab", { name: "Windows" });
				const mac = page.getByRole("tab", { name: "Mac" });
				assert.equal(await windows.getAttribute("aria-selected"), "true");
				await windows.focus();
				await page.keyboard.press("ArrowRight");
				assert.equal(await mac.getAttribute("aria-selected"), "true");
				assert.equal(
					await mac.evaluate((el) => document.activeElement === el),
					true,
				);
				assert.equal(await page.locator("#windows").isVisible(), false);
				assert.equal(new URL(page.url()).hash, "#mac");
				assert.equal(
					await page.locator("#mac .primary").getAttribute("href"),
					"/testers.html#mac",
				);
				assert.ok(
					await page
						.locator("#mac img")
						.evaluate((image) => image.complete && image.naturalWidth > 0),
				);
				assert.match(
					await page.locator("#mac-setup").innerText(),
					/Gatekeeper/,
				);
				await inspect("download-mac", width);
				await page.keyboard.press("Tab");
				assert.ok(
					await page
						.locator("#mac .primary")
						.evaluate((element) => document.activeElement === element),
				);
				await page.keyboard.press("Shift+Tab");
				await page.keyboard.press("Home");
				assert.equal(await windows.getAttribute("aria-selected"), "true");
				await mac.click();
				await page.goBack();
				await page.locator("#windows").waitFor();
				assert.equal(await windows.getAttribute("aria-selected"), "true");
				const faq = page.locator("details").first();
				const question = faq.locator("summary");
				await question.focus();
				await page.keyboard.press("Enter");
				assert.ok(await faq.locator("p").isVisible());
				await inspect("download-open", width);
				await page.keyboard.press("Enter");
				assert.equal(await faq.locator("p").isVisible(), false);
			}
			if (path !== "/") continue;
			const membership = page.getByRole("region", { name: "Memberships" });
			assert.deepEqual(await membership.locator("h3").allTextContents(), [
				"Trial",
				"Starter",
				"Pro",
			]);
			assert.equal(
				await membership.locator("a").getAttribute("href"),
				"/pricing.html",
			);
			assert.equal(await membership.locator("button").count(), 0);
			assert.ok(
				(await membership.boundingBox()).y >
					(await page.locator(".paths").boundingBox()).y,
			);
			const picks = page.locator("[data-pick]");
			assert.ok((await picks.count()) >= 2);
			const active = page.locator('[data-pick][aria-pressed="true"]');
			assert.equal(await active.count(), 1);
			const next = page.locator('[data-pick][aria-pressed="false"]').first();
			const index = await next.getAttribute("data-pick");
			await next.click();
			assert.equal(await active.count(), 1);
			assert.equal(await active.getAttribute("data-pick"), index);
			const open = page.getByRole("button", {
				name: "Read sample cut",
				exact: true,
			});
			await open.focus();
			await page.keyboard.press("Enter");
			const dialog = page.getByRole("dialog");
			await dialog.waitFor();
			await inspect("sample", width);
			const downloadControl = dialog
				.locator("[download], button")
				.filter({ hasText: /download|\.vtt/i })
				.first();
			const [download] = await Promise.all([
				page.waitForEvent("download"),
				downloadControl.click(),
			]);
			assert.match(download.suggestedFilename(), /\.vtt$/i);
			assert.equal(await download.failure(), null);
			const vtt = await readFile(await download.path(), "utf8");
			assert.match(vtt, /^WEBVTT/);
			const cues = parseTranscript(vtt);
			const source = parseTranscript(SAMPLE);
			assert.ok(cues.length > 0);
			for (const cue of cues)
				assert.ok(
					source.some(
						(s) =>
							s.text === cue.text &&
							s.start_ms === cue.start_ms &&
							s.end_ms === cue.end_ms,
					),
					"Download must preserve the source text and timestamps",
				);
			await page.keyboard.press("Escape");
			await dialog.waitFor({ state: "hidden" });
		}
	}
	for (const href of links) {
		const url = new URL(href);
		const path = url.pathname === "/index.html" ? "/" : url.pathname;
		if (!targets.has(path)) {
			const response = await fetch(url, { redirect: "manual" });
			assert.equal(response.status, 200, href);
			await response.body?.cancel();
		}
		if (url.hash)
			assert.ok(
				targets.get(path)?.includes(decodeURIComponent(url.hash.slice(1))),
				href,
			);
	}
	for (const path of pages.slice(1)) {
		const clean = path.slice(0, -5);
		for (const suffix of ["", "/", "?source=demo"]) {
			const response = await fetch(base + clean + suffix, {
				redirect: "manual",
			});
			assert.equal(response.status, 200, clean);
			assert.equal(await response.text(), files.get(path.slice(1)));
		}
	}
	for (const path of [
		"/api/workspace-mode",
		"/api/account/session",
		"/package.json",
		"/server/accounts.ts",
		"/.env.example",
	]) {
		const response = await fetch(base + path, { redirect: "manual" });
		assert.ok([403, 404].includes(response.status), path);
		await response.body?.cancel();
	}

	// Simulate only the HTML transform and HTTP results. No remote requests.
	const release = publicFiles({
		origin: "https://vodloot.com",
		email: "support@vodloot.com",
		reviewed: "2026-01-01",
	});
	for (const [path, content] of release) files.set(path, content);
	const posted = [];
	let code = 503;
	await page.route(`${base}/`, async (route) => {
		const req = route.request();
		if (req.method() !== "POST") return route.fallback();
		posted.push(new URLSearchParams(req.postData()));
		await route.fulfill({ status: code, body: "" });
	});
	for (const program of ["testers", "affiliates"]) {
		const path = `${program}.html`;
		const src = String(release.get(path));
		const send = page.locator("button[type=submit]");
		const status = page.getByRole("status");
		await page.goto(`${base}/${path}`);
		await settleNavigation();
		assert.equal(await send.isDisabled(), true);
		assert.ok(
			(await page.locator(".fallback a").getAttribute("href")).startsWith(
				"mailto:support@vodloot.com?",
			),
		);
		files.set(
			path,
			src
				.replace('data-netlify="true"', "")
				.replace(
					/(<form [^>]*>)/,
					`$1<input type="hidden" name="form-name" value="${program}">`,
				),
		);
		for (const width of [320, 390, 1280]) {
			await page.setViewportSize({ width, height: 830 });
			await page.goto(base);
			await settleNavigation();
			await page
				.locator(
					program === "testers"
						? ".lead a.primary"
						: "header nav a[href='/affiliates.html']",
				)
				.click();
			assert.equal(page.url(), `${base}/${path}`);
			await inspect(`published-${program}`, width);
			if (program === "testers") {
				const check = page.locator(".compat summary");
				await check.focus();
				await page.keyboard.press("Enter");
				const requirements = page.locator(".compat[open]");
				assert.match(await requirements.innerText(), /BitLocker is optional/);
				assert.match(await requirements.innerText(), /unsigned/);
				assert.match(await requirements.innerText(), /FileVault is optional/);
				await inspect("tester-requirements", width);
				await page.keyboard.press("Enter");
				assert.equal(await requirements.count(), 0);
			}
			const start = posted.length;
			await send.click();
			assert.equal(posted.length, start);
			await page.locator("#email").fill("sample+trial@example.org");
			await page.locator("select").selectOption({ index: 1 });
			await send.click();
			assert.equal(posted.length, start);
			await page.locator("[name=consent]").check();
			if (program === "testers") {
				await send.click();
				assert.equal(posted.length, start);
				await page.locator("#windows").check();
				assert.equal(await page.locator("[name=mac]").isDisabled(), true);
				await send.click();
				assert.equal(posted.length, start);
				await page.locator("[name=windows]").check();
			}
			await page.locator("#email").fill("sample@local");
			await send.click();
			assert.equal(posted.length, start);
			assert.equal(
				await page
					.locator("#email")
					.evaluate((input) => input.validity.patternMismatch),
				true,
			);
			await page.locator("#email").fill("sample+trial@example.org");
			// Extra controls must never be forwarded to the interest list.
			await page.locator("form").evaluate((form) => {
				const added = document.createElement("input");
				added.type = "hidden";
				added.name = "unrelated";
				added.value = "browser extension field";
				form.appendChild(added);
			});
			code = 503;
			await send.click();
			await status.filter({ hasText: "couldn’t confirm" }).waitFor();
			assert.equal(errors.pop(), `503 ${base}/`);
			assert.equal(
				await page.locator("#email").inputValue(),
				"sample+trial@example.org",
			);
			code = 200;
			await send.focus();
			await page.keyboard.press("Enter");
			await status
				.filter({
					hasText: program === "testers" ? "Request sent" : "Interest sent",
				})
				.waitFor();
			assert.equal(posted.length, start + 2);
			assert.equal(await send.isVisible(), false);
			assert.equal(await page.locator(".fallback").isVisible(), false);
			assert.equal(await page.locator("#email").inputValue(), "");
			assert.equal(
				await status.evaluate((node) => document.activeElement === node),
				true,
			);
			const data = posted.at(-1);
			assert.deepEqual([...data.keys()].sort(), [
				"bot-field",
				"consent",
				"email",
				"focus",
				"form-name",
				...(program === "testers" ? ["platform", "windows"] : []),
			]);
			if (program === "testers") {
				assert.equal(data.get("windows"), "11-x64");
				assert.equal(data.get("platform"), "windows");
			}
			assert.equal(data.get("bot-field"), "");
			assert.equal(data.get("form-name"), program);
			assert.equal(data.get("email"), "sample+trial@example.org");
			assert.ok(
				data
					.get("consent")
					.includes(program === "testers" ? "testing" : "affiliate"),
			);
			assert.equal(
				data.get("focus"),
				program === "testers" ? "Gaming & streams" : "YouTube",
			);
			assert.equal(page.url(), `${base}/${path}`);
			await inspect(`sent-${program}`, width);
		}
	}
	console.log(
		"PASS local preview, unconfigured email fallback, simulated Netlify opt-ins, validation, failure, retry and success. No delivery.",
	);
	await page.goto(`${base}/download#mac-setup`);
	await settleNavigation();
	await page.locator("#mac-setup").waitFor();
	await page.locator("#mac .primary").click();
	await settleNavigation();
	assert.equal(await page.locator("#mac").isChecked(), true);
	assert.equal(await page.locator("[name=windows]").isDisabled(), true);
	await inspect("tester-mac", 1280);
	await page.locator("[name=mac]").check();
	await page.locator("#windows").check();
	assert.equal(await page.locator("[name=mac]").isChecked(), false);
	await page.locator("#mac").check();
	await page.locator("#email").fill("mac+trial@example.org");
	await page.locator("select").selectOption({ index: 2 });
	await page.locator("[name=consent]").check();
	const beforeMac = posted.length;
	await page.locator("button[type=submit]").click();
	assert.equal(posted.length, beforeMac);
	await page.locator("[name=mac]").check();
	await page.locator("button[type=submit]").click();
	await page.getByRole("status").filter({ hasText: "Request sent" }).waitFor();
	assert.equal(posted.length, beforeMac + 1);
	assert.equal(posted.at(-1).get("platform"), "mac");
	assert.equal(posted.at(-1).get("mac"), "apple-silicon");
	assert.equal(posted.at(-1).has("windows"), false);
	console.log(
		"PASS Mac and Windows slides, history, keyboard, deep links, confirmation reset and separate tester requests.",
	);
	const configured = publicFiles({
		origin: "https://vodloot.com",
		email: "support@vodloot.com",
		reviewed: "2026-01-01",
		app: true,
	});
	for (const [path, content] of configured) files.set(path, content);
	for (const width of [320, 761, 961, 1280]) {
		await page.setViewportSize({ width, height: 830 });
		await page.goto(base);
		await settleNavigation();
		await page.locator("header nav a[href='/download.html']").click();
		assert.equal(page.url(), `${base}/download.html`);
		assert.equal(
			await page
				.locator("#windows .download-copy .primary")
				.getAttribute("href"),
			"https://app.vodloot.com/#desktop",
		);
		assert.equal(
			await page
				.locator("#setup")
				.getByRole("link", { name: "Desktop", exact: true })
				.getAttribute("href"),
			"https://app.vodloot.com/#desktop",
		);
		await inspect("configured-windows", width);
		await page.getByRole("tab", { name: "Mac" }).click();
		assert.equal(
			await page.locator("#mac .download-copy .primary").getAttribute("href"),
			"https://app.vodloot.com/#desktop",
		);
		await inspect("configured-mac", width);
	}
	console.log(
		"PASS account link in configured previews only. No account service or installer requested.",
	);
	assert.deepEqual(await context.cookies(), []);
	assert.deepEqual(errors, []);
	console.log(
		"PASS public pages, internal links, original sample download, keyboard dialog, isolated server, no cookies, axe and overflow at 320/390/1280 px.",
	);
} finally {
	server.close();
	server.closeAllConnections();
	for (const context of browser?.contexts() ?? []) await context.close();
	await browser?.close();
}
