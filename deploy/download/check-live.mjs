// Owner Mac only, after approval and HTTPS. Never print the code, cookies or request trace.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hostname, releaseFiles } from "../private-download.ts";

const stage = process.argv[2];
assert(/^\.tools\/download\.[a-zA-Z0-9]+$/.test(stage));
assert(
	!process.env.DEBUG &&
		!process.env.PWDEBUG &&
		!process.env.NODE_TLS_REJECT_UNAUTHORIZED,
);
const { chromium } = await import("playwright-core");
const origin = `https://${hostname}`;
const browser = await chromium.launch({
	channel: "chrome",
	args: ["--disable-background-networking"],
});
let step = "public access";
try {
	const context = await browser.newContext({
		acceptDownloads: true,
		serviceWorkers: "block",
	});
	const page = await context.newPage();
	page.setDefaultTimeout(20000);
	for (const [path, expected] of [
		["/session", 401],
		...releaseFiles.map((release) => [`/files/${release.name}`, 401]),
		["/api/account/owner", 404],
		["/api/billing/webhook", 404],
		["/api/workspace-mode", 404],
	]) {
		const response = await context.request.get(origin + path, {
			maxRedirects: 0,
		});
		assert.equal(response.status(), expected);
		assert.match(response.headers()["cache-control"], /no-store/);
		await response.dispose();
	}
	console.log(
		"PASS trusted HTTPS, anonymous download denials, absent account, owner and billing routes.",
	);
	step = "page integrity";
	// Serve only the known page and scripts before entering the code.
	await page.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin || url.search) return route.abort();
		if (
			["/", "/download.js", "/download.css", "/vodloot.svg"].includes(
				url.pathname,
			)
		) {
			const reply = await route.fetch({ maxRedirects: 0 });
			const expected = readFileSync(
				url.pathname === "/vodloot.svg"
					? new URL("../../public/vodloot.svg", import.meta.url)
					: new URL(
							"./web/" +
								(url.pathname === "/" ? "index.html" : url.pathname.slice(1)),
							import.meta.url,
						),
			);
			if (reply.status() !== 200 || !(await reply.body()).equals(expected))
				return route.abort();
			await route.fulfill({ response: reply });
		} else if (
			/^\/(session|access|logout)$/.test(url.pathname) ||
			releaseFiles.some((f) => url.pathname === `/files/${f.name}`)
		)
			await route.continue();
		else await route.abort();
	});
	await page.goto(`${origin}/`);
	await page.locator("#code").waitFor();
	assert.equal(page.url(), `${origin}/`);
	step = "unlock";
	const code = readFileSync(join(stage, "access"), "utf8");
	assert.match(code, /^[A-Z2-9]{20}$/);
	await page.locator("#code").fill(code);
	await page.locator("#submit").click();
	await page.locator("#downloads").waitFor();
	assert.equal(page.url(), `${origin}/`);
	for (const [i, release] of releaseFiles.entries()) {
		step = release.name;
		await page.locator(i ? "#mac" : "#windows").click();
		const start = Date.now();
		const [item] = await Promise.all([
			page.waitForEvent("download", { timeout: 60000 }),
			page.locator("#download").click(),
		]);
		assert.equal(item.suggestedFilename(), release.name);
		const file = await item.path();
		assert.equal(statSync(file).size, release.bytes);
		const hash = createHash("sha256");
		for await (const chunk of createReadStream(file)) hash.update(chunk);
		assert.equal(hash.digest("hex"), release.sha256);
		console.log(
			"PASS",
			release.name,
			release.bytes,
			"bytes, SHA-256 matches. Local elapsed ms",
			Date.now() - start,
		);
		await item.delete();
	}
	step = "sign out";
	await page.locator("#logout").click();
	await page.locator("#code").waitFor();
	assert.equal((await context.request.get(`${origin}/session`)).status(), 401);
	console.log("PASS signed out, access revoked.");
	await context.close();
} catch {
	console.error("Live check stopped at", step);
	process.exitCode = 1;
} finally {
	await browser.close();
}
