// Isolated browser checks of the manual record. No installer is opened.
// Pass the parent directory of the two candidate folders when testing a release.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import pins from "../desktop/qualification-pins.json" with { type: "json" };

const { version } = pins;
const origin = pathToFileURL(resolve("desktop/qualification.html")).href;
const folder = process.argv[2];
const kits = process.argv[3];
const pages = new Set([origin]);
const browser = await chromium.launch({
	...(process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" }),
	args: [
		"--disable-background-networking",
		"--host-resolver-rules=MAP * ~NOTFOUND",
	],
});
try {
	const context = await browser.newContext({
		offline: true,
		serviceWorkers: "block",
	});
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.name));
	page.on("request", (req) => {
		if (!pages.has(req.url())) errors.push("Unexpected request");
	});
	page.setDefaultTimeout(10000);
	const answer = (id, value = "pass") =>
		page.locator(`[data-step="${id}"][data-answer="${value}"]`);
	const file = page.locator("#file");
	const phase = page.locator("#phase");
	const save = async () => {
		const [download] = await Promise.all([
			page.waitForEvent("download"),
			page.locator("#export").click(),
		]);
		const result = JSON.parse(readFileSync(await download.path(), "utf8"));
		assert.equal(
			download.suggestedFilename(),
			`VODLoot-${version}-${result.platform}-${result.mode}-${result.review}.json`,
		);
		await download.delete();
		return result;
	};
	await page.goto(origin);
	assert.equal(
		await page.locator("header small").textContent(),
		`INTERNAL / ${version}`,
	);
	assert.equal((await save()).review, "pending");
	assert.equal(await answer("install").isDisabled(), true);
	await answer("computer", "hold").click();
	assert.equal((await save()).manualChecks.computer, "hold");
	assert.equal((await save()).review, "hold");
	assert.equal(await page.locator("#pick").isDisabled(), true);
	await page.locator("#restart").click();
	await page.locator("#retain").click();
	assert.equal(await phase.textContent(), "Stop this run");
	await page.locator("#restart").click();
	await page.locator("#clear").click();
	assert.equal(await phase.textContent(), "Checks pending");
	for (const width of [320, 390, 820, 1220]) {
		await page.setViewportSize({ width, height: 800 });
		assert(
			await page.evaluate(
				() =>
					document.documentElement.scrollWidth <=
					document.documentElement.clientWidth,
			),
		);
	}
	await file.setInputFiles({
		name: "unrelated.dmg",
		mimeType: "application/octet-stream",
		buffer: Buffer.from("fixture"),
	});
	const bad = await save();
	assert.equal(bad.review, "hold");
	assert.equal(bad.fileCheck, "wrong-name-or-size");
	assert(!JSON.stringify(bad).includes("unrelated"));
	assert.equal(await answer("computer").isDisabled(), true);
	console.log(
		"PASS offline report privacy, blocked files, manual stops, clear confirmation and 320–1220 px layouts.",
	);
	if (folder) {
		for (const platform of ["Mac", "Windows"]) {
			const dir = join(folder, `VODLoot ${platform} ${version}`);
			const expected = JSON.parse(
				readFileSync(join(dir, "release.json"), "utf8"),
			);
			const key = platform.toLowerCase();
			const name = `VODLoot-${version}-${key === "mac" ? "arm64.dmg" : "x64.exe"}`;
			assert.equal(expected.name, name);
			assert.deepEqual(
				pins.releaseFiles.find((pin) => pin.name === name),
				{ name, bytes: expected.bytes, sha256: expected.sha256 },
			);
			await page.goto(origin);
			await page.locator(`[data-platform="${key}"]`).click();
			assert.match(
				await page.locator("#step-remove").textContent(),
				platform === "Mac" ? /Applications to the Trash/ : /choose Uninstall/,
			);
			assert.equal(
				await page.locator("#candidate").textContent(),
				expected.name,
			);
			assert.equal(
				await page.locator("#expected").textContent(),
				`SHA-256 ${expected.sha256}`,
			);
			await file.setInputFiles(join(dir, expected.name));
			await page
				.locator('[data-result="verified"]')
				.waitFor({ timeout: 60000 });
			assert(await answer("install").isDisabled());
			const checked = await save();
			assert.equal(checked.fileCheck, "verified");
			assert.equal(checked.review, "pending");
			assert.equal(checked.platform, key);
			assert(Object.values(checked.manualChecks).every((a) => a === "pending"));
			// Exercise the interface only with simulated inputs. Temporary records are deleted.
			for (const id of Object.keys(checked.manualChecks))
				await answer(id).click();
			assert.equal((await save()).review, "pending");
			for (const input of await page
				.locator("#metrics input[type=number]")
				.all())
				await input.fill("8");
			await page.locator("[data-cpu]").first().click();
			await page.locator("#osVersion").fill("owner@test");
			assert.equal((await save()).measurements.osVersion, null);
			await page
				.locator("#osVersion")
				.fill(platform === "Mac" ? "14.0" : "26100");
			assert.equal((await save()).review, "complete");
			await page.locator("#ramGiB").fill("-1");
			assert.equal((await save()).review, "pending");
			console.log(
				"PASS",
				platform,
				"file hash and simulated review transitions. No native install.",
			);
			if (kits) {
				const kit = join(
					kits,
					platform === "Mac"
						? `VODLoot Mac Check ${version}`
						: `VODLoot Windows PC Check ${version}`,
				);
				const target = pathToFileURL(join(kit, "Start Here.html")).href;
				pages.add(target);
				await page.goto(target);
				assert.equal(await page.locator("h1").textContent(), "Offline Trial");
				assert.equal(
					await page
						.locator("[data-platform], [data-step=download],[data-step=pair]")
						.count(),
					0,
				);
				assert.equal(
					await page.locator("#candidate").textContent(),
					expected.name,
				);
				await answer("computer").click();
				assert(await answer("install").isDisabled());
				await file.setInputFiles(join(kit, expected.name));
				await page
					.locator('[data-result="verified"]')
					.waitFor({ timeout: 60000 });
				const pending = await save();
				assert.equal(pending.mode, "offline-trial");
				assert.equal(pending.review, "pending");
				assert.match(
					await page.locator("#step-save").textContent(),
					/saved project and trim remain/,
				);
				assert.match(
					await page.locator("#requirements").textContent(),
					/login protects the encrypted workspace/,
				);
				for (const id of Object.keys(pending.manualChecks))
					if (id !== "computer") await answer(id).click();
				await page.locator("[data-cpu]").first().click();
				await page
					.locator("#osVersion")
					.fill(platform === "Mac" ? "14.0" : "26100");
				for (const input of await page
					.locator("#metrics input[type=number]")
					.all())
					await input.fill("8");
				assert.equal((await save()).review, "trial-only");
				await page.locator("#restart").click();
				await page.locator("#clear").click();
				await answer("install", "hold").click();
				assert.equal((await save()).review, "hold");
				console.log(
					"PASS",
					platform,
					"isolated Trial checks. Simulated outcomes cannot qualify hosted delivery.",
				);
			}
		}
	} else
		console.log(
			"File checks skipped. Supply the parent directory of both candidates.",
		);
	assert.deepEqual(errors, []);
	await context.close();
} finally {
	await browser.close();
}
