import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { preview } from "vite";
const server = await preview({
	preview: { host: "127.0.0.1", port: 0 },
	logLevel: "error",
});
let browser;
try {
	const base = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	for (const [mode, width, height] of [
		["activation", 1280, 800],
		["licensing", 320, 640],
	]) {
		const page = await browser.newPage({ viewport: { width, height } });
		page.setDefaultTimeout(4500);
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		const writes = [];
		const activation = mode === "activation";
		const records = {
			"/api/workspace-mode": { privateAccounts: true, [mode]: true },
			"/api/account/session": {
				account: { id: "test", email: "test@example.invalid" },
				usage: {
					plan: "pro",
					tester: true,
					projects: 0,
					maxProjects: 5,
					bytes: 0,
					maxBytes: 100,
					usedSeconds: 0,
					maxSeconds: 600,
					maxRecordingMinutes: 10,
				},
			},
			"/api/account/projects": { projects: [] },
			"/api/account/recording-jobs": { jobs: [] },
			"/api/transcribe/queue": { jobs: [] },
		};
		await page.route("**/*", (r) => {
			const req = r.request();
			const url = new URL(req.url());
			if (url.origin !== base) {
				errors.push(url.origin);
				return r.abort();
			}
			if (!url.pathname.startsWith("/api/")) return r.continue();
			if (url.pathname === "/api/account/feedback" && req.method() === "POST") {
				writes.push(req.postDataJSON());
				return r.fulfill({ json: { shared: true } });
			}
			if (!records[url.pathname] || req.method() !== "GET") {
				errors.push(url.pathname);
				return r.abort();
			}
			return r.fulfill({ json: records[url.pathname] });
		});
		await page.goto(`${base}/#settings`);
		if (activation) {
			await page.addStyleTag({ path: "desktop/workspace.css" });
			await page.evaluate(() =>
				document.documentElement.classList.add("desktop"),
			);
		}
		const open = page.getByRole("button", { name: "Write feedback" });
		await open.click();
		const dialog = page.getByRole("dialog", { name: "Study feedback" });
		await dialog.waitFor();
		const choice = dialog.getByLabel(
			"Would you pay for VODLoot after the beta?",
		);
		assert.equal(await choice.inputValue(), "");
		assert.equal(
			await dialog.locator("[name=includeUsage]").count(),
			activation ? 1 : 0,
		);
		if (activation)
			assert.ok(!(await dialog.locator("[name=includeUsage]").isChecked()));
		assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth));
		const prompts = [
			["What worked for you?", /transcription.*highlights/, "Found one"],
			[
				"How did your clip look?",
				/captions.*styles.*background videos/,
				"Clear captions",
			],
			[
				"Where did you get stuck?",
				/edit and export.*look and sound/,
				"Muffled sound",
			],
			[
				"What would you change first?",
				/use overall.*complicated/,
				"Fewer steps",
			],
		];
		await page.addScriptTag({
			path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
		});
		assert.deepEqual(
			await page.evaluate(async () =>
				(
					await window.axe.run("dialog", {
						runOnly: {
							type: "tag",
							values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
						},
					})
				).violations.map((v) => v.id),
			),
			[],
		);
		if (process.env.FIRSTCUT_SCREENSHOTS === "1")
			await page.screenshot({ path: `.tools/study-review-${mode}.png` });
		for (const [label, hint] of prompts) {
			const id = await dialog
				.getByLabel(label)
				.getAttribute("aria-describedby");
			assert.match(await dialog.locator(`#${id}`).textContent(), hint);
		}
		async function complete() {
			for (const [label, , text] of prompts)
				await dialog.getByLabel(label).fill(text);
			await dialog
				.getByLabel("Would you use VODLoot for your next cut?")
				.selectOption("yes");
			await choice.selectOption("no");
		}
		await complete();
		const [file] = await Promise.all([
			page.waitForEvent("download"),
			dialog.getByText("Download answers").click(),
		]);
		assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), {
			form: "firstcut-study-v1",
			answers: {
				worked: "Found one",
				captions: "Clear captions",
				obstacle: "Muffled sound",
				change: "Fewer steps",
				next_use: "yes",
				would_pay: "no",
			},
		});
		assert.deepEqual(writes, []);
		await open.click();
		assert.equal(await choice.inputValue(), "");
		await complete();
		await dialog.getByText("Share with owner").click();
		await page.getByText("Shared with the owner.").waitFor();
		assert.deepEqual(writes, [
			{
				action: "share",
				worked: "Found one\n\nCaptions and backgrounds — Clear captions",
				obstacle: "Muffled sound",
				change: "Fewer steps\n\nWould pay for VODLoot — No",
				next_use: "yes",
				includeUsage: false,
			},
		]);
		assert.deepEqual(errors, []);
		await page.close();
		console.log(
			"PASS",
			mode,
			width,
			"feedback prompts, keyboard labels, layout, accessibility, private download, opt-in sharing and separate paid interest",
		);
	}
} finally {
	await browser?.close();
	await server.close();
}
