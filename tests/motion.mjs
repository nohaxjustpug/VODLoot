import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { startMarketing } from "../scripts/marketing.ts";

const viewport = { width: 390, height: 560 };
const step = ".workflow li:first-child";
const hero = ".herocopy > h1";
const view = ".frame main.view-enter";

// Wait for actual presentation frames, including delivery of intersection events.
// Keep animationstart history so a short animation can't finish before inspection.
async function settle(page) {
	await page.evaluate(async () => {
		const frame = () => new Promise((done) => requestAnimationFrame(done));
		await frame();
		await frame();
	});
	await page.waitForFunction(() =>
		document
			.getAnimations()
			.every(
				(animation) =>
					animation.timeline !== document.timeline ||
					animation.playState === "finished",
			),
	);
	assert.ok(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
		"no sideways scrolling",
	);
}

async function checkMotion(page, site, app, reduced) {
	await page.addInitScript(
		(selectors) => {
			window.starts = [];
			document.addEventListener("animationstart", (event) => {
				window.starts.push({
					name: event.animationName,
					matches: selectors.filter((selector) =>
						event.target.matches(selector),
					),
				});
			});
		},
		[step, hero, view, "dialog", ".cut-row.added", ".cut-row.moved"],
	);
	const count = (selector) =>
		page.evaluate(
			(s) => window.starts.filter((event) => event.matches.includes(s)).length,
			selector,
		);
	async function checkEntrance(selector) {
		if (!reduced)
			await page.waitForFunction(
				(s) => window.starts.some((event) => event.matches.includes(s)),
				selector,
			);
		await settle(page);
		if (reduced)
			assert.deepEqual(await page.evaluate(() => window.starts), [], selector);
	}

	await page.goto(site);
	await settle(page);
	assert.ok((await page.locator(step).boundingBox()).y > viewport.height);
	assert.equal(await count(step), 0, "a later section entered prematurely");
	const scrollTo = (selector) =>
		page
			.locator(selector)
			.evaluate((node) =>
				node.scrollIntoView({ block: "center", behavior: "instant" }),
			);
	await scrollTo(step);
	await checkEntrance(step);
	const firstVisit = await count(step);
	await scrollTo("h1");
	await settle(page);
	await scrollTo(step);
	await settle(page);
	assert.equal(await count(step), firstVisit, "scrolling replayed an entrance");

	const open = page.getByRole("button", { name: "Explore sample" });
	await open.press("Enter");
	const dialog = page.getByRole("dialog");
	await dialog.waitFor();
	await checkEntrance("dialog");
	await page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	assert.ok(await open.evaluate((node) => node.matches(":focus-visible")));

	await page.goto(app);
	await open.waitFor();
	await checkEntrance(hero);
	await open.click();
	await page.getByRole("button", { name: "View context" }).first().waitFor();
	await checkEntrance(view);
	const radar = await count(view);
	if (!reduced) assert.equal(radar, 1, "only the finished analysis enters");
	await page.getByRole("button", { name: "Save to Vault" }).first().click();
	await page.getByRole("button", { name: "Saved to Vault" }).first().waitFor();
	await settle(page);
	assert.equal(await count(view), radar, "saving replayed the Radar entrance");
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await page.getByRole("button", { name: "Edit saved moment" }).waitFor();
	await settle(page);
	if (reduced) assert.deepEqual(await page.evaluate(() => window.starts), []);
	else assert.ok((await count(view)) > radar, "missing Vault entrance");

	await page.getByRole("button", { name: "Edit clip" }).click();
	await dialog
		.getByLabel("Attach authorized source video")
		.setInputFiles(
			fileURLToPath(new URL("./fixtures/moving-signals.mp4", import.meta.url)),
		);
	const button = (name) => dialog.getByRole("button", { name, exact: true });
	await button("Add to sequence").waitFor();
	await dialog.getByLabel("Start (seconds)").fill("0");
	await dialog.getByLabel("End (seconds)").fill("1");
	await button("Add to sequence").click();
	await dialog.locator("li").first().waitFor();
	await checkEntrance(".cut-row.added");
	await dialog.getByLabel("Cut title").fill("Second test cut");
	await dialog.getByLabel("Start (seconds)").fill("3");
	await dialog.getByLabel("End (seconds)").fill("4");
	await button("Add to sequence").click();
	await button("Move up").last().click();
	await dialog
		.locator("li")
		.first()
		.filter({ hasText: "Second test cut" })
		.waitFor();
	await checkEntrance(".cut-row.moved");
	if (!reduced)
		assert.equal(await count(".cut-row.moved"), 2, "both cuts move");
}

const marketing = await startMarketing(0);
let workspace;
let browser;
try {
	workspace = await preview({
		preview: { host: "127.0.0.1", port: 0 },
		logLevel: "error",
	});
	const site = `http://127.0.0.1:${marketing.address().port}`;
	const app = `http://127.0.0.1:${workspace.httpServer.address().port}`;
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const errors = [];
	for (const reducedMotion of ["no-preference", "reduce"]) {
		const page = await browser.newPage({ viewport, reducedMotion });
		page.setDefaultTimeout(6000);
		page.on("pageerror", (error) => errors.push(error.message));
		await page.route("**/*", (route) => {
			const { origin } = new URL(route.request().url());
			if (origin === site || origin === app) return route.continue();
			errors.push(`Unexpected external request to ${origin}`);
			return route.abort();
		});
		await checkMotion(page, site, app, reducedMotion === "reduce");
		await page.close();
		console.log(`PASS marketing and workspace motion (${reducedMotion})`);
	}
	const fallback = await browser.newPage({
		viewport,
		javaScriptEnabled: false,
	});
	await fallback.goto(site);
	for (const selector of ["h1", step, ".paths a:first-of-type"]) {
		assert.ok(
			await fallback.locator(selector).evaluate((node) =>
				node.checkVisibility({
					opacityProperty: true,
					visibilityProperty: true,
				}),
			),
			`hidden without JavaScript: ${selector}`,
		);
	}
	assert.deepEqual(errors, []);
	console.log("PASS public content visible without JavaScript");
} finally {
	await browser?.close();
	await workspace?.close();
	marketing.close();
}
