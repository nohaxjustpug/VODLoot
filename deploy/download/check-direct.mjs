// Real HTTPS navigation. No routing, interception, debug logs or test certificate overrides.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, firefox } from "playwright-core";

const dir = process.argv[2];
assert(/^\.tools\/download\.[a-zA-Z0-9]+$/.test(dir));
assert(
	!process.env.DEBUG &&
		!process.env.PWDEBUG &&
		!process.env.NODE_TLS_REJECT_UNAUTHORIZED,
);
const root = "https://download.vodloot.com";
const browser = process.argv.includes("--firefox")
	? await firefox.launch()
	: await chromium.launch({ channel: "chrome" });
let step = "page";
try {
	const context = await browser.newContext({
		serviceWorkers: "block",
		acceptDownloads: false,
	});
	const page = await context.newPage();
	const paths = new Set([
		"/",
		"/download.js",
		"/download.css",
		"/vodloot.svg",
		"/session",
		"/access",
		"/logout",
	]);
	let clean = true;
	page.on("requestfailed", (req) => {
		if (paths.has(new URL(req.url()).pathname))
			console.log("Network failure", req.failure()?.errorText?.slice(0, 55));
	});
	page.on("response", async (res) => {
		const url = new URL(res.url());
		if (url.origin !== root || !paths.has(url.pathname)) {
			clean = false;
			return;
		}
		const headers = await res.request().allHeaders();
		console.log(
			url.pathname,
			res.status(),
			headers.origin === root
				? "origin matched"
				: headers.origin === "null"
					? "null origin"
					: "origin missing or other",
			headers["sec-fetch-site"],
		);
	});
	const r = await page.goto(`${root}/`, { waitUntil: "networkidle" });
	assert.equal(r.status(), 200);
	assert(
		(await r.body()).equals(
			readFileSync(new URL("./web/index.html", import.meta.url)),
		),
	);
	assert.equal(await page.evaluate(() => navigator.onLine), true);
	assert(clean && page.url() === `${root}/`);
	await page.locator("#code").waitFor();
	step = "code";
	const script = await page.evaluate(async () =>
		(await fetch("/download.js")).text(),
	);
	assert.equal(
		script,
		readFileSync(new URL("./web/download.js", import.meta.url), "utf8"),
	);
	const code = readFileSync(`${dir}/access`, "utf8").match(/.{4}/g).join("-");
	await page.locator("#code").pressSequentially(code, { delay: 125 });
	step = "unlock";
	const [res] = await Promise.all([
		page.waitForResponse(`${root}/access`, { timeout: 18000 }),
		page.locator("#submit").click(),
	]);
	if (res.status() !== 200) throw Error();
	await page.locator("#downloads").waitFor({ timeout: 5000 });
	console.log("PASS entry as printed, real browser session");
	step = "logout";
	const [logout] = await Promise.all([
		page.waitForResponse(`${root}/logout`, { timeout: 18000 }),
		page.locator("#logout").click(),
	]);
	assert.equal(logout.status(), 200);
	await page.locator("#code").waitFor({ timeout: 6000 });
	assert.equal(
		(
			await context.request.get(`${root}/session`, { maxRedirects: 0 })
		).status(),
		401,
	);
	console.log("PASS signed out and session ended.");
} catch {
	console.log("Stopped", step);
	process.exitCode = 1;
} finally {
	await browser.close();
}
