// A disposable loopback origin and code only. The two installers are downloaded,
// compared and discarded. Never execute one, log a credential or accept a host.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

export async function browserChecks({ origin, pin, code, folder, releases }) {
	assert(/^https:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin));
	assert(/^[A-Za-z0-9+/]{43}=$/.test(pin));
	assert(/^[A-Z0-9]{20}$/.test(code));
	assert(releases.some((item) => item.name.endsWith("-x64.exe")));
	const paths = new Set([
		"/",
		"/download.css",
		"/download.js",
		"/vodloot.svg",
		"/session",
	]);
	for (const release of releases) {
		assert(
			/^VODLoot-\d+\.\d+\.\d+-(?:x64\.exe|arm64\.dmg)$/.test(release.name),
		);
		paths.add(`/files/${release.name}`);
	}
	const wrong = (code.startsWith("A") ? "B" : "A") + code.slice(1);
	const scratch = await mkdtemp(join(folder, "browser-"));
	let browser;
	let stage = "loopback browser setup";
	let blocked = 0,
		errors = 0,
		posts = 0;
	try {
		browser = await chromium.launch({
			...(process.env.CHROME_PATH
				? { executablePath: process.env.CHROME_PATH }
				: { channel: "chrome" }),
			args: [`--ignore-certificate-errors-spki-list=${pin}`],
		});
		const context = await browser.newContext({
			acceptDownloads: true,
			serviceWorkers: "block",
			reducedMotion: "reduce",
		});
		await context.route("**/*", async (route) => {
			const req = route.request();
			const url = new URL(req.url());
			const body = req.postData() ?? "";
			const leak = [url.href, req.headers().referer ?? ""].some((value) =>
				[code, wrong].some((secret) => value.includes(secret)),
			);
			if (url.origin === origin && !url.search && !leak) {
				if (req.method() === "GET" && paths.has(url.pathname) && !body)
					return route.continue();
				if (req.method() === "POST") {
					// A no-referrer POST can lose its Origin in Firefox and WebKit.
					// Verify the same-site exception on unlock and logout.
					const headers = await req.allHeaders();
					if (headers.origin !== origin || headers.referer !== `${origin}/`) {
						blocked++;
						return route.abort();
					}
					if (
						(url.pathname === "/access" &&
							[code, wrong].some(
								(x) => body === JSON.stringify({ code: x }),
							)) ||
						(url.pathname === "/logout" && (!body || body === "{}"))
					) {
						posts++;
						if (posts === 1) return route.fulfill({ status: 403, body: "{}" });
						return route.continue();
					}
				}
			}
			blocked++;
			return route.abort();
		});
		const page = await context.newPage();
		page.setDefaultTimeout(12000);
		page.on("pageerror", () => errors++);
		async function fits(selector) {
			await page.locator(selector).waitFor();
			for (const width of [320, 390, 1280]) {
				await page.setViewportSize({ width, height: 800 });
				assert(
					await page.evaluate((s) => {
						const rect = document.querySelector(s).getBoundingClientRect();
						return (
							document.documentElement.scrollWidth <= innerWidth + 1 &&
							rect.left >= -1 &&
							rect.right <= innerWidth + 1 &&
							rect.height >= 36
						);
					}, selector),
				);
			}
		}
		async function attempt(value) {
			await page.locator("#code").fill(value);
			const [reply] = await Promise.all([
				page.waitForResponse(
					(response) => response.url() === `${origin}/access`,
				),
				page.locator("#submit").click(),
			]);
			return reply.status();
		}
		stage = "locked page and hidden input";
		await page.goto(origin);
		await fits("#submit");
		assert(await page.locator("#downloads").isHidden());
		const field = page.locator("#code");
		assert.equal(await field.getAttribute("type"), "password");
		await page.locator("#toggle").click();
		assert.equal(await field.getAttribute("type"), "text");
		await page.locator("#toggle").click();
		assert.equal(await field.getAttribute("type"), "password");
		stage = "browser origin rejection";
		assert.equal(await attempt(wrong), 403);
		await page
			.locator("#error")
			.filter({ hasText: /verify the site/i })
			.waitFor();
		assert(await page.locator("#downloads").isHidden());
		stage = "rejected access code";
		assert.equal(await attempt(wrong), 401);
		await page
			.locator("#error")
			.filter({ hasText: /check your access code/i })
			.waitFor();
		assert(await page.locator("#downloads").isHidden());
		stage = "approved code and reload";
		assert.equal(await attempt(code), 200);
		await page.locator("#downloads").waitFor();
		assert(!(await field.inputValue()));
		assert(!page.url().includes(code));
		assert(
			await page.evaluate(
				(value) =>
					!JSON.stringify([localStorage, sessionStorage]).includes(value),
				code,
			),
		);
		await page.reload();
		await fits("#download");
		assert(await page.locator("#access").isHidden());

		for (const { name, bytes, sha256 } of releases) {
			const windows = name.endsWith(".exe");
			const platform = windows ? "Windows" : "Mac";
			stage = `${platform} selection and browser download`;
			if (releases.length > 1)
				await page.locator(windows ? "#windows" : "#mac").click();
			const link = page.locator("#download");
			assert((await link.innerText()).includes(`Download for ${platform}`));
			assert(
				(await link.evaluate((el) => el.href)) === `${origin}/files/${name}`,
			);
			assert((await page.locator("#warning").innerText()).length > 0);
			const [download] = await Promise.all([
				page.waitForEvent("download", { timeout: 60000 }),
				link.click(),
			]);
			assert(download.suggestedFilename() === name);
			const saved = join(scratch, name);
			await download.saveAs(saved);
			assert((await download.failure()) === null);
			assert.equal((await stat(saved)).size, bytes);
			const digest = createHash("sha256");
			for await (const chunk of createReadStream(saved)) digest.update(chunk);
			assert.equal(digest.digest("hex"), sha256);
			await download.delete();
			stage = `${platform} local release checks`;
			const before = posts;
			if (!(await page.locator("#check").isVisible()))
				await page.locator("#downloads summary").click();
			await fits("#check");
			assert((await page.locator("#digest").innerText()).trim() === sha256);
			const picker = page.locator("#verify");
			await picker.setInputFiles({
				name,
				mimeType: "application/octet-stream",
				buffer: Buffer.from("wrong file"),
			});
			await page
				.locator("#result")
				.filter({ hasText: /File mismatch/i })
				.waitFor();
			await picker.setInputFiles(saved);
			await page
				.locator("#result")
				.filter({ hasText: /File matches this release/i })
				.waitFor({ timeout: 60000 });
			assert.equal(posts, before);
			assert.equal(blocked, 0);
			console.log(
				`PASS ${platform} browser download, size, SHA-256 and local file checks.`,
			);
		}
		stage = "sign out and session denial";
		const [logout] = await Promise.all([
			page.waitForResponse((reply) => reply.url() === `${origin}/logout`),
			page.locator("#logout").click(),
		]);
		assert(logout.ok());
		await page.locator("#access").waitFor();
		await page.reload();
		await page.locator("#access").waitFor();
		assert(await page.locator("#downloads").isHidden());
		assert.equal(posts, 4);
		assert.equal(blocked, 0);
		assert.equal(errors, 0);
		await context.close();
		console.log(
			"PASS private download on phone and desktop widths, bad code rejection, reload, logout and local checks without uploads.",
		);
	} catch {
		// Never propagate a Playwright call log containing input values or cookies.
		throw Error(`Private download browser check failed during ${stage}.`);
	} finally {
		try {
			await browser?.close();
		} finally {
			await rm(scratch, { recursive: true, force: true });
		}
	}
}
