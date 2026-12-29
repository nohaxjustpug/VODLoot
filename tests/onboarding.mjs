// Desktop renderer in Chrome, with simulated Trial and linked tester sessions.
// The desktop main process starts new profiles at #desktop and others at #radar.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { build } from "vite";

const { output } = await build({
	configFile: false,
	logLevel: "error",
	build: { write: false },
	plugins: [
		{
			name: "tour-fixture",
			transformIndexHtml: {
				order: "pre",
				handler: (html) => html.replace("./src/ui.ts", "./desktop/entry.ts"),
			},
		},
	],
});
const files = new Map(
	output.map((item) => [
		`/${item.fileName}`,
		item.type === "asset" ? item.source : item.code,
	]),
);
files.set("/vodloot.svg", await readFile("public/vodloot.svg"));
const origin = "https://desktop.invalid";
const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
try {
	for (const [width, height, windows, tester] of [
		[900, 650, true, false],
		[1350, 810, false, true],
		[320, 560, false, false],
	]) {
		const context = await browser.newContext({
			viewport: { width, height },
			userAgent: windows
				? "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
				: "Mozilla/5.0 (Macintosh; Intel Mac OS X)",
			reducedMotion: windows ? "no-preference" : "reduce",
			serviceWorkers: "block",
		});
		const errors = [];
		const plan = tester ? "pro" : "trial";
		const fixtures = {
			"/api/workspace-mode": {
				privateAccounts: true,
				activation: true,
				portableAudio: true,
			},
			"/api/account/session": {
				account: { id: "local", email: "local@desktop.invalid" },
				usage: {
					plan,
					tester,
					projects: 0,
					maxProjects: 20,
					bytes: 0,
					maxBytes: 33554432,
					usedSeconds: 0,
					maxSeconds: 36000,
					maxRecordingMinutes: 30,
				},
			},
			"/api/account/activation": {
				plan,
				source: tester ? "tester" : "trial",
				origin: "https://app.vodloot.com",
				linked: tester,
				expiresAt: null,
				pending: false,
				offline: !tester,
			},
			"/api/account/projects": { projects: [] },
			"/api/account/recording-jobs": { jobs: [] },
			"/api/transcribe/queue": { jobs: [] },
		};
		await context.route("**/*", (route) => {
			const req = route.request();
			const url = new URL(req.url());
			const p = url.pathname === "/" ? "/index.html" : url.pathname;
			if (url.origin === origin) {
				if (
					Object.hasOwn(fixtures, p) &&
					(req.method() === "GET" || p === "/api/account/activation")
				)
					return route.fulfill({ json: fixtures[p] });
				if (files.has(p))
					return route.fulfill({
						body: files.get(p),
						contentType: p.endsWith(".html")
							? "text/html"
							: p.endsWith(".css")
								? "text/css"
								: p.endsWith(".svg")
									? "image/svg+xml"
									: "application/javascript",
					});
			}
			errors.push(`${req.method()} ${p}`);
			return route.abort();
		});
		const page = await context.newPage();
		page.setDefaultTimeout(5000);
		page.on("pageerror", (e) => errors.push(e.message));
		await page.goto(`${origin}/#desktop`);
		const enter = page.getByRole("link", {
			name: tester ? "Open Radar" : "Continue with Trial",
		});
		const tour = page.getByRole("dialog", { name: "VODLoot quick tour" });
		const next = tour.locator("[data-tour-next]");
		const settings = page.locator('nav a[href="#settings"]');
		const replay = page.getByRole("button", { name: "Replay quick tour" });
		const radar = page.locator('nav a[href="#radar"]');
		await enter.waitFor();
		assert.equal(await tour.count(), 0);
		await enter.click();
		await tour.waitFor();
		assert.equal(await tour.getByRole("button", { name: "Back" }).count(), 0);
		for (let i = 0; i < 4; i++) {
			await tour.getByText(`${i + 1} of 4`, { exact: true }).waitFor();
			assert.doesNotMatch(
				await tour.innerText(),
				/\b(owner|admin(?:istrator)?|dashboard)\b/i,
			);
			assert.equal(await tour.locator('a[href*="owner"]').count(), 0);
			assert.equal(
				await next.evaluate((el) => el === document.activeElement),
				true,
			);
			const card = await tour.locator(".tour-card").boundingBox();
			assert(
				card.x >= 0 &&
					card.y >= 52 &&
					card.x + card.width <= width &&
					card.y + card.height <= height,
				JSON.stringify(card),
			);
			assert(
				await tour
					.locator(".tour-card")
					.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
			);
			if (i < 3 && width >= 900) {
				const spot = await tour.locator(".tour-spot").boundingBox();
				assert(spot, "Expected highlighted control");
				assert(
					spot.x + spot.width <= card.x ||
						spot.x >= card.x + card.width ||
						spot.y >= card.y + card.height ||
						spot.y + spot.height <= card.y,
					"Spotlight covered",
				);
			}
			if (process.env.FIRSTCUT_SCREENSHOTS === "1")
				await page.screenshot({ path: `.tools/tour-${width}-${i + 1}.png` });
			if (i === 1) {
				await page.keyboard.press("ArrowLeft");
				await tour.getByText("1 of 4", { exact: true }).waitFor();
				await page.keyboard.press("ArrowRight");
			}
			if (i === 3) {
				await tour.getByText("Quality", { exact: true }).waitFor();
				assert.equal(await next.textContent(), "Done");
			}
			await next.click();
		}
		await tour.waitFor({ state: "detached" });
		await page.waitForFunction(() =>
			document.activeElement?.matches('[data-act="recording"]'),
		);
		await settings.click();
		await replay.click();
		await tour.getByRole("button", { name: "Skip tour" }).click();
		await tour.waitFor({ state: "detached" });
		await settings.click();
		await replay.click();
		await tour.waitFor();
		await page.keyboard.press("Escape");
		await tour.waitFor({ state: "detached" });
		await settings.click();
		await radar.click();
		await page.locator(".desktop-drop").waitFor();
		assert.equal(await tour.count(), 0);
		await page.reload();
		await page.locator(".desktop-drop").waitFor();
		assert.equal(await tour.count(), 0);
		assert.deepEqual(errors, []);
		console.log(
			"PASS desktop quick tour, keyboard, skip, dismissal, replay and returning profile",
			width,
			plan,
		);
		await context.close();
	}
} finally {
	await browser.close();
}
