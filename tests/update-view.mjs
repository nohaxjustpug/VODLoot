// Disposable renderer and bridge. No cookies, installer downloads or live API.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const bundle = await build({
	entryPoints: ["desktop/update-view.ts"],
	bundle: true,
	globalName: "updates",
	platform: "browser",
	format: "iife",
	write: false,
	outdir: "fixture",
});
const bundleFile = (ext) =>
	bundle.outputFiles.find((x) => x.path.endsWith(ext)).text;
const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
try {
	const page = await browser.newPage({ reducedMotion: "reduce" });
	const errors = [];
	page.on("pageerror", (err) => errors.push(err.message));
	await page.route("**/*", (route) => route.abort());
	await page.setContent(
		'<html class="desktop"><body><div id="app"></div></body></html>',
	);
	await page.addStyleTag({
		content:
			["style.css", "src/controls.css", "desktop/workspace.css"]
				.map((f) => readFileSync(f, "utf8"))
				.join("\n") + bundleFile(".css"),
	});
	await page.addScriptTag({ content: bundleFile(".js") });
	await page.evaluate(() => {
		const root = document.getElementById("app");
		window.draw = (settings = true) => {
			root.innerHTML = `<aside><nav><a href="#settings">Settings</a></nav><div class="railfoot"><div>On this Mac</div></div></aside><div class="frame"><main>${settings ? '<div class="pagehead"><h1>Settings</h1></div><section class="panel"><h2>Local workspace</h2></section><section class="panel"><button class="btn" data-act="study-feedback">Write feedback</button></section>' : ""}</main></div>`;
		};
		window.draw();
		window.updates.installUpdateView();
	});
	assert.equal(await page.locator(".update-panel").count(), 0);
	await page.evaluate(() => {
		const status = { version: "0.2.7", automatic: true, phase: "current" };
		window.vodlootUpdates = {
			status: async () => status,
			check: async () => ({ ...status, phase: "checking" }),
			install: async () => ({ ...status, phase: "opening" }),
			automatic: async (automatic) => ({ ...status, automatic }),
			subscribe: (fn) => {
				window.report = (phase, percent) =>
					fn({ ...status, next: "0.2.8", phase, percent });
				return () => {};
			},
		};
		window.updates.installUpdateView();
	});
	const panel = page.locator(".update-panel");
	const phase = async (value) =>
		page.locator(`.update-panel[data-phase="${value}"]`).waitFor();
	await phase("current");
	await page.getByRole("switch").click();
	assert.equal(
		await page.getByRole("switch").getAttribute("aria-checked"),
		"false",
	);
	await page.getByRole("button", { name: "Check for updates" }).click();
	await phase("checking");
	await page.evaluate(() => window.report("downloading", 43));
	assert.equal(await page.locator("progress").getAttribute("value"), "43");
	for (const width of [320, 390, 820, 1024, 1440]) {
		await page.setViewportSize({ width, height: 780 });
		for (const value of ["downloading", "error", "link", "ready"]) {
			await page.evaluate((v) => window.report(v, 43), value);
			await phase(value);
			if (value === "link") {
				assert.ok(
					await page.getByRole("button", { name: "Check again" }).isEnabled(),
				);
				assert.equal(
					await page
						.getByRole("link", { name: "Connect account" })
						.getAttribute("href"),
					"#desktop",
				);
			}
			assert.equal(await panel.count(), 1);
			assert.ok(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
			);
		}
	}
	if (process.env.VODLOOT_UPDATE_EVIDENCE)
		await panel.screenshot({ path: process.env.VODLOOT_UPDATE_EVIDENCE });
	await page.evaluate(() => window.draw(false));
	const notice = page.getByRole("button", { name: "Update ready" });
	await notice.click();
	assert.equal(await page.evaluate(() => location.hash), "#settings");
	await page.evaluate(() => window.draw());
	await phase("ready");
	await page.waitForFunction(
		() => document.activeElement?.textContent === "Install update",
	);
	await page.keyboard.press("Enter");
	await phase("opening");
	assert.equal(await notice.count(), 0);
	assert.deepEqual(errors, []);
	console.log(
		"PASS update bridge opt-in, automatic preference, manual check, real progress, failure, linking, sidebar navigation, focus, install and five responsive widths.",
	);
} finally {
	await browser.close();
}
