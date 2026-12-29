import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { digest, release, serve } from "./download.mjs";

const root = resolve(process.argv[2]);
const { licensed, filename } = release(root);
const folder = await mkdtemp(join(tmpdir(), "vodloot-download-"));
const mount = join(folder, "disk");
const image = join(folder, filename);
const command = (binary, ...args) =>
	execFileSync(binary, args, { stdio: "pipe", timeout: 90000 });
let browser,
	mounted = false;
const { server, sha, url } = await serve(root);
try {
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const page = await browser.newPage({
		acceptDownloads: true,
		viewport: { width: 1220, height: 760 },
	});
	assert.equal((await page.request.get(new URL("/", url).href)).status(), 404);
	assert.equal((await page.request.post(url)).status(), 403);
	assert.equal((await page.goto(url)).status(), 200);
	assert(await page.locator("img").evaluate((image) => image.naturalWidth > 0));
	await page.screenshot({
		path: ".tools/desktop-qa/download.png",
		fullPage: true,
	});
	const steps = page.getByRole("list", { name: "Installation steps" });
	assert.equal(await steps.getByRole("listitem").count(), 3);
	assert.equal(
		await page.getByText("Connect this Mac").count(),
		Number(licensed),
	);
	assert.equal(
		await page.getByText(/tester link get Pro for free/).count(),
		Number(licensed),
	);
	assert.equal(await page.getByText("Try Radar").count(), Number(!licensed));
	await page.setViewportSize({ width: 320, height: 710 });
	await page.locator("summary").focus();
	await page.keyboard.press("Enter");
	assert.equal(await page.locator("code").isVisible(), true);
	assert((await page.locator("code").innerText()).includes(sha));
	assert(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	);
	await page.evaluate(() => window.scrollTo(0, 0));
	assert.equal(await page.locator("header").count(), 1);
	await page.screenshot({
		path: ".tools/desktop-qa/download-mobile.png",
		fullPage: true,
	});
	const waiting = page.waitForEvent("download");
	await page.getByRole("link", { name: "Download for Mac" }).click();
	const download = await waiting;
	assert.equal(download.suggestedFilename(), filename);
	await download.saveAs(image);
	assert.equal(await digest(image), sha);
	console.log("PASS browser download, filename, routes and SHA-256", sha);
	await mkdir(mount);
	command(
		"/usr/bin/hdiutil",
		"attach",
		"-readonly",
		"-nobrowse",
		"-mountpoint",
		mount,
		image,
	);
	mounted = true;
	assert.equal(await readlink(join(mount, "Applications")), "/Applications");
	command(
		"python3",
		"-I",
		"-B",
		"desktop/installer-layout.py",
		"verify",
		mount,
	);
	const bundle = join(mount, "VODLoot.app");
	assert.equal(
		await digest(join(mount, ".VolumeIcon.icns")),
		await digest(join(bundle, "Contents/Resources/electron.icns")),
	);
	console.log(
		"PASS VODLoot disk icon, paired Finder layout and branded background alias",
	);
	command("/usr/bin/codesign", "--verify", "--strict", "--deep", bundle);
	const copy = join(folder, "Installed.app");
	command("/usr/bin/ditto", bundle, copy);
	command("/usr/bin/codesign", "--verify", "--strict", "--deep", copy);
	for (const part of [
		"MacOS/VODLoot",
		"Resources/app.asar",
		"Resources/engine/engine.mjs",
		"Resources/engine/node",
		"Resources/engine/.tools/speech/model.bin",
	]) {
		assert.equal(
			await digest(join(copy, "Contents", part)),
			await digest(join(root, "VODLoot.app/Contents", part)),
		);
	}
	console.log(
		"PASS mounted image, Applications shortcut, temporary copy, signatures and engine files",
	);
} finally {
	server.close();
	await browser?.close();
	if (mounted) command("/usr/bin/hdiutil", "detach", mount);
	await rm(folder, { recursive: true, force: true });
}
