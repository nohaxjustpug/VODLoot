// Browser check of the packaged Windows renderer. The app's native controls,
// file picker and actual OS behavior still require a Windows acceptance run.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { byteRange } from "../server/byte-range.ts";

const root = process.argv[2];
const recording = fileURLToPath(
	new URL("../examples/clock-workshop.mp4", import.meta.url),
);
assert(
	root && isAbsolute(root),
	"Pass the absolute packaged resources/engine/dist directory.",
);
const origin = "https://desktop.invalid";
const owner =
	process.env.VODLOOT_TEST_STARTERS === undefined
		? existsSync(join(root, "backgrounds/gta-01.mp4"))
		: process.env.VODLOOT_TEST_STARTERS === "1";
const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
try {
	for (const width of [900, 1400]) {
		const context = await browser.newContext({
			viewport: { width, height: width === 900 ? 650 : 930 },
			userAgent:
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
			serviceWorkers: "block",
			reducedMotion: "reduce",
		});
		const errors = [];
		const usage = {
			plan: "pro",
			tester: true,
			projects: 0,
			maxProjects: 20,
			bytes: 0,
			maxBytes: 33554432,
			usedSeconds: 0,
			maxSeconds: 36000,
			maxRecordingMinutes: 120,
		};
		const fixtures = {
			"/api/workspace-mode": {
				privateAccounts: true,
				activation: true,
				portableAudio: true,
			},
			"/api/account/session": {
				account: { id: "local-fixture", email: "local@desktop.invalid" },
				usage,
			},
			"/api/account/projects": { projects: [] },
			"/api/account/intel": [],
			"/api/account/recording-jobs": { jobs: [] },
			"/api/transcribe/queue": { jobs: [] },
		};
		let revision = 0;
		await context.route("**/*", async (route) => {
			const req = route.request();
			const url = new URL(req.url());
			const path = url.pathname;
			if (url.origin === origin) {
				if (req.method() === "GET") {
					if (
						/^\/backgrounds\/(?:drop|garden|gta-\d{2}|extra-\d{2})\.(?:jpg|mp4)$/.test(
							path,
						)
					) {
						const file = join(root, path.slice(1));
						if (path.endsWith(".jpg")) return route.fulfill({ path: file });
						const data = await readFile(file);
						const range = req.headers().range;
						const span = byteRange(range, data.length);
						if (!span) return route.fulfill({ status: 416 });
						const [first, last] = span;
						return route.fulfill({
							status: range ? 206 : 200,
							contentType: "video/mp4",
							headers: {
								"Accept-Ranges": "bytes",
								...(range
									? { "Content-Range": `bytes ${first}-${last}/${data.length}` }
									: {}),
							},
							body: data.subarray(first, last + 1),
						});
					}
					if (Object.hasOwn(fixtures, path))
						return route.fulfill({ json: fixtures[path] });
					if (
						path === "/" ||
						/^\/(?:assets\/[\w-]+\.(?:js|css)|vodloot\.svg|vodloot-icon\.png)$/.test(
							path,
						)
					)
						return route.fulfill({
							path: join(root, path === "/" ? "index.html" : path.slice(1)),
						});
				}
				if (
					req.method() === "PUT" &&
					/^\/api\/account\/projects\/[a-z\d-]+$/i.test(path)
				)
					return route.fulfill({ json: { revision: ++revision } });
			}
			errors.push(`${req.method()} ${path}`);
			return route.abort();
		});
		const page = await context.newPage();
		page.on("pageerror", (e) => errors.push(e.message));
		page.setDefaultTimeout(6000);
		await page.goto(origin);
		const brand = page.locator("html.desktop.windows .frame > header .brand");
		await brand.waitFor();
		await page.locator(".desktop-drop").waitFor();
		assert.match(await page.locator(".desktop-drop").innerText(), /this PC/);
		const geometry = async () => {
			const layout = await brand.evaluate((el) => {
				const header = el.closest("header");
				const rect = header.getBoundingClientRect();
				return {
					drag: getComputedStyle(header).getPropertyValue("-webkit-app-region"),
					actionable:
						getComputedStyle(el).getPropertyValue("-webkit-app-region"),
					height: rect.height,
					y: rect.y,
					margin:
						innerWidth -
						Math.max(
							...[...header.children].map(
								(child) => child.getBoundingClientRect().right,
							),
						),
					overflow:
						document.documentElement.scrollWidth -
						document.documentElement.clientWidth,
				};
			});
			assert.equal(layout.drag, "drag");
			assert.equal(layout.actionable, "no-drag");
			assert.equal(layout.y, 0);
			assert(
				layout.height >= 52 && layout.margin >= 155 && layout.overflow <= 1,
				JSON.stringify(layout),
			);
			return layout.margin;
		};
		const clearance = await geometry();
		await page.locator('[aria-keyshortcuts="Control+O"]').waitFor();
		await page.keyboard.press("Control+o");
		await page.locator("form#recording").waitFor();
		await page.keyboard.press("Escape");
		await page.keyboard.press("Control+Comma");
		await page.getByRole("heading", { name: "Local workspace" }).waitFor();
		await geometry();
		await brand.click();
		await page.locator(".desktop-drop").waitFor();
		await page.keyboard.press("Control+2");
		await page.locator('nav a[href="#vault"][aria-current="page"]').waitFor();
		await page.keyboard.press("Control+1");
		await page.locator(".desktop-sample [data-act=sample]").click();
		await page.locator("article.candidate [data-act=save]").first().waitFor();
		await geometry();
		assert(revision > 0, "Expected the sample project in the isolated account");
		await page.locator("article.candidate [data-act=clip]").first().click();
		const editor = page.locator("dialog.cut-editor");
		await editor.locator(".cut-source input").setInputFiles(recording);
		await editor.locator("[data-start]:enabled").fill("0.5");
		await editor.locator("[data-end]").fill("2.0");
		await editor.locator("[data-style-mode]:enabled").click();
		await editor.locator('[data-layout="split"]').click();
		await editor.locator("[data-browse-backgrounds]").click();
		const library = page.getByRole("dialog", { name: "Background library" });
		await library.waitFor();
		const items = library.locator("[data-library-item]:visible");
		assert.equal(await items.count(), owner ? 22 : 2);
		if (owner) {
			const search = library.getByRole("searchbox");
			await search.fill("GTA");
			assert.equal(await items.count(), 16);
			await search.fill("Minecraft");
			assert.equal(await items.count(), 4);
		}
		const choice = owner ? "extra-02" : "drop";
		await library.locator(`[data-library-item="${choice}"]`).click();
		await library.locator("[data-library-use]:enabled").waitFor();
		assert(
			await library.evaluate((el) => {
				const bounds = el.getBoundingClientRect();
				const video = el.querySelector("video");
				return (
					video.muted &&
					video.videoWidth > 0 &&
					bounds.left >= 0 &&
					bounds.top >= 0 &&
					bounds.right <= innerWidth &&
					bounds.bottom <= innerHeight &&
					el.scrollWidth <= el.clientWidth + 1
				);
			}),
			"Expected a loaded, muted preview inside the viewport",
		);
		await library.locator("[data-library-use]").click();
		await editor.locator(`[data-current="${choice}"]`).waitFor();
		await editor.locator("[data-own-video]").click();
		await editor.locator("[data-short-rights]").check();
		await editor.locator("[data-short-file]").setInputFiles(recording);
		await editor.locator('[data-short-status][data-result="ready"]').waitFor();
		console.log(
			"PASS Windows packaged library preview, selection and custom video",
			width,
		);
		const format = width === 900 ? "mp4" : "mov";
		await editor.locator("[data-output-format]").selectOption(format);
		await editor.locator("[data-output-quality]").selectOption("maximum");
		await editor.locator("[data-output-resolution]").selectOption("720");
		const [movie] = await Promise.all([
			page.waitForEvent("download", { timeout: 30000 }),
			editor.locator("[data-single]").click(),
		]);
		assert(movie.suggestedFilename().endsWith(`-clip.${format}`));
		const bytes = await readFile(await movie.path());
		assert.equal(bytes.toString("ascii", 4, 8), "ftyp");
		assert.equal(bytes.toString("ascii", 8, 12) === "qt  ", format === "mov");
		assert(
			bytes.includes(Buffer.from("avc1")) &&
				bytes.includes(Buffer.from("mp4a")),
		);
		assert(!bytes.includes(Buffer.from("moof")));
		console.log("PASS packaged Windows renderer export", format, width);
		assert.deepEqual(errors, []);
		await context.close();
		console.log(
			"PASS Windows renderer",
			width,
			"px, caption clearance",
			clearance,
			"px, drag CSS, brand, Ctrl+O/comma/2/1 and sample Radar",
		);
	}
} finally {
	await browser.close();
}
