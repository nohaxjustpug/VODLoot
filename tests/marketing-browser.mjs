// Exercise only the standalone site. Never follow a link off this local server.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { startMarketing } from "../scripts/marketing.ts";
import { SAMPLE, parseTranscript } from "../src/engine.ts";

const pages = [
	"/",
	"/pricing.html",
	"/support.html",
	"/terms.html",
	"/privacy.html",
	"/billing.html",
];

const server = await startMarketing(0);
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
	async function inspect(name, width) {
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
		if (process.env.FIRSTCUT_SCREENSHOTS === "1")
			await page.screenshot({
				path: `.tools/marketing-${name}-${width}.png`,
				fullPage: name !== "sample",
			});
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
			if (path !== "/") continue;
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
	assert.deepEqual(await context.cookies(), []);
	assert.deepEqual(errors, []);
	console.log(
		"PASS public pages, internal links, original sample download, keyboard dialog, isolated server, no cookies, axe and overflow at 320/390/1280 px.",
	);
} finally {
	await browser?.close();
	server.close();
}
