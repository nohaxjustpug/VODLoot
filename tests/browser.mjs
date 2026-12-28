import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { checkLandingBrand, checkWordmark } from "./brand.mjs";

const evidence = new URL("../evidence/", import.meta.url);
const projectName = "Lantern workshop QA";
const quote =
	"Why did the lantern blink twice? I finally found the answer: the spring had flipped inside the socket.";
const vtt = `WEBVTT

00:00:00.000 --> 00:00:24.000
${quote}

00:00:24.000 --> 00:00:48.000
Once we turned it around, the lantern worked for the first time in twelve years.
`;
const notes = 'Keep the setup, then the "spring" reveal.';

async function downloadText(page, format) {
	const [file] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: `Export ${format}` }).click(),
	]);
	assert.equal(
		file.suggestedFilename(),
		`vodloot-vault.${format.toLowerCase()}`,
	);
	assert.equal(await file.failure(), null);
	return readFile(await file.path(), "utf8");
}

const axePath = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

async function checkAccessibility(page, name) {
	if (!(await page.evaluate(() => Boolean(window.axe))))
		await page.addScriptTag({ path: axePath });
	const findings = await page.evaluate(async () => {
		const result = await window.axe.run(document, {
			runOnly: {
				type: "tag",
				values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
			},
		});
		return result.violations.map((issue) => [
			issue.id,
			issue.nodes.map((node) => node.target),
		]);
	});
	assert.deepEqual(findings, [], `${name} accessibility findings`);
}

async function screenshot(page, name, fullPage = true) {
	await checkAccessibility(page, name);
	await page.screenshot({
		path: decodeURIComponent(new URL(name, evidence).pathname),
		fullPage,
	});
}

async function recordingProgressFlow(page, base) {
	// Hold a simulated request open so each stage can be exercised independently
	// of recognition speed. The recording suite checks real model I/O.
	let stage;
	let token;
	const release = Promise.withResolvers();
	await page.route("**/api/transcribe", async (route) => {
		token = route.request().headers()["x-firstcut-job"];
		await release.promise;
		await route.fulfill({ json: { transcript: vtt } });
	});
	await page.route("**/api/transcribe/progress?*", (route) => {
		if (!stage || !token)
			return route.fulfill({ status: 404, json: { error: "Pending" } });
		assert.equal(new URL(route.request().url()).searchParams.get("job"), token);
		return route.fulfill({ json: stage });
	});
	await page.goto(base);
	const open = page.getByRole("button", {
		name: "Import recording",
		exact: true,
	});
	await open.click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Recording file").setInputFiles({
		name: "Progress check.wav",
		mimeType: "audio/wav",
		buffer: Buffer.from("simulated"),
	});
	await dialog.getByRole("checkbox").check();
	await dialog.getByRole("button", { name: "Transcribe and analyze" }).click();
	try {
		const bar = dialog.getByRole("progressbar");
		await bar.waitFor();
		assert.equal(await bar.getAttribute("value"), null);
		stage = { stage: "decoding", percent: null };
		await dialog.getByText("Preparing audio", { exact: true }).waitFor();
		assert.equal(await bar.getAttribute("value"), null);
		stage = { stage: "transcribing", percent: 47 };
		await dialog.getByText("Transcribing speech", { exact: true }).waitFor();
		assert.equal(await bar.getAttribute("value"), "47");
		await checkAccessibility(page, "transcription progress");
		assert.match(
			await dialog.locator("#recording-elapsed").innerText(),
			/\d+:\d{2}/,
		);
		await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
		await dialog.waitFor({ state: "hidden" });
	} finally {
		release.resolve();
	}
	await open.click();
	assert.ok(await dialog.getByRole("progressbar").isHidden());
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
}

async function desktopFlow(page, base) {
	const button = (name) => page.getByRole("button", { name, exact: true });
	await page.goto(base);
	await button("Explore sample").waitFor();
	await checkLandingBrand(page);
	await screenshot(page, "overview.png");
	await button("Explore sample").click();
	const trigger = button("View context").first();
	await trigger.waitFor();
	await trigger.focus();
	await page.keyboard.press("Shift+Tab");
	await page.keyboard.press("Tab");
	assert.ok(
		await trigger.evaluate((el) => el.matches(":focus-visible")),
		"candidate context must be keyboard reachable",
	);
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog");
	await dialog.getByRole("heading", { name: "Verbatim evidence" }).waitFor();
	const transcriptRows = dialog.locator("ol.transcript > li.cue");
	const selectedRows = transcriptRows.filter({ hasText: "Selected" });
	const contextRows = transcriptRows.filter({ hasText: "Context" });
	const selectedCount = await selectedRows.count();
	const contextCount = await contextRows.count();
	assert.ok(
		selectedCount > 0 && contextCount > 0,
		"sample must show evidence and its neighbor",
	);
	assert.equal(await transcriptRows.count(), selectedCount + contextCount);
	assert.equal(
		await dialog.locator("li.cue.selectedcue").count(),
		selectedCount,
	);
	const cues = await transcriptRows.allTextContents();
	const bounds = cues.map((text) => text.match(/\d{2}:\d{2}/)?.[0]);
	assert.ok(bounds.every(Boolean), "every cue must have a timestamp");
	assert.equal(
		new Set(bounds).size,
		cues.length,
		"each sample cue appears once",
	);
	await screenshot(page, "transcript-context.png", false);
	await page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	assert.ok(
		await trigger.evaluate((el) => el.matches(":focus-visible")),
		"Escape must restore visible focus to the originating candidate",
	);
	await button("Save to Vault").first().click();
	await button("Saved to Vault").first().waitFor();
	await screenshot(page, "sample-radar.png");

	await button("Import transcript").click();
	await dialog.getByLabel("Project name").fill(projectName);
	const transcript = dialog.getByLabel("Transcript", { exact: true });
	await transcript.fill("Missing timestamp evidence.");
	const rights = dialog.getByRole("checkbox");
	await button("Analyze transcript").click();
	assert.equal(await rights.evaluate((el) => el.validity.valueMissing), true);
	await rights.check();
	await button("Analyze transcript").click();
	await dialog.getByRole("alert").filter({ hasText: /.+/ }).waitFor();

	await dialog.getByLabel("Transcript file").setInputFiles({
		name: "lantern.vtt",
		mimeType: "text/vtt",
		buffer: Buffer.from(vtt),
	});
	await page.waitForFunction(
		(value) => document.querySelector("textarea")?.value === value,
		vtt,
	);
	await button("Analyze transcript").click();
	await dialog.waitFor({ state: "hidden" });
	await page
		.getByLabel("Source project")
		.getByRole("option", { name: projectName, exact: true })
		.waitFor({ state: "attached" });
	await button("View context").first().click();
	await dialog.getByRole("heading", { name: "Editorial angle" }).waitFor();
	await page.keyboard.press("Escape");
	await button("Feedback").first().click();
	await dialog.getByLabel("Reason").fill("Useful setup and payoff");
	await dialog.getByLabel("Estimated minutes saved").fill("2");
	await button("Save feedback").click();
	await button("Save to Vault").first().click();
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await page
		.getByLabel("Project", { exact: true })
		.selectOption({ label: projectName });
	assert.equal(await button("Edit saved moment").count(), 1);
	await button("Edit saved moment").click();
	await dialog.getByLabel("Status").selectOption("used");
	await dialog.getByLabel("Tags", { exact: false }).fill("lantern, spring");
	await dialog.getByLabel("Notes").fill(notes);
	await button("Save changes").click();
	const search = page.getByLabel("Search saved moments");
	await search.fill("missing-tag-938");
	await page.getByRole("heading", { name: "No matching moments" }).waitFor();
	await search.fill("lantern");
	await button("Edit saved moment").waitFor();
	await page.reload();
	await page
		.getByLabel("Project", { exact: true })
		.selectOption({ label: projectName });
	await page.getByText(notes, { exact: false }).waitFor();
	await screenshot(page, "vault.png");

	const rows = JSON.parse(await downloadText(page, "JSON"));
	assert.equal(
		rows.length,
		1,
		"project export must exclude the sample project",
	);
	const row = rows[0];
	assert.equal(row.project, projectName);
	assert.equal(row.sample, false);
	assert.equal(row.notes, notes);
	assert.equal(row.status, "used");
	assert.deepEqual(row.tags, ["lantern", "spring"]);
	assert.equal(row.feedback.reason, "Useful setup and payoff");
	assert.equal(row.feedback.minutes, 2);
	assert.ok(row.evidence.length > 0 && row.end_ms > row.start_ms);
	assert.ok(
		[0, 24000].includes(row.start_ms) && [24000, 48000].includes(row.end_ms),
	);
	const lines = [
		quote,
		"Once we turned it around, the lantern worked for the first time in twelve years.",
	];
	const expected = lines
		.slice(row.start_ms / 24000, row.end_ms / 24000)
		.join(" ");
	assert.equal(row.excerpt.replace(/\s+/g, " "), expected);
	const csv = await downloadText(page, "CSV");
	assert.ok(csv.includes(`"${notes.replaceAll('"', '""')}"`));
	assert.ok(
		csv.includes(projectName) &&
			csv.includes(row.source_id) &&
			csv.includes("start_ms"),
	);
	assert.ok(!csv.includes("The midnight repair club"));
}

async function legacyCopyFlow(page, base) {
	await page.goto(base);
	await page.getByRole("button", { name: "Explore sample" }).click();
	await page.getByRole("button", { name: "Skip", exact: true }).first().click();
	await page.waitForFunction(() =>
		Object.keys(localStorage).some(
			(key) =>
				key.startsWith("firstcut:v1:project:") &&
				Object.keys(JSON.parse(localStorage.getItem(key)).annotations).length,
		),
	);
	const original = await page.evaluate(() => {
		const key = Object.keys(localStorage).find((k) =>
			k.startsWith("firstcut:v1:project:"),
		);
		const record = JSON.parse(localStorage.getItem(key));
		record.project.provider = "firstcut-local-rules/1";
		localStorage.setItem(key, JSON.stringify(record));
		return [key, localStorage.getItem(key)];
	});
	await page.reload();
	const button = page.getByRole("button", {
		name: "Analyze a copy with the new model",
	});
	await button.waitFor();
	await checkWidth(page);
	await button.click();
	await page.getByText(/Local model · Experimental/).waitFor();
	await page.getByRole("button", { name: "View context" }).first().waitFor();
	assert.equal(
		await page.evaluate((key) => localStorage.getItem(key), original[0]),
		original[1],
	);
	const copy = await page.evaluate(
		(old) =>
			JSON.parse(
				localStorage.getItem(
					Object.keys(localStorage).find(
						(key) => key !== old && key.startsWith("firstcut:v1:project:"),
					),
				),
			),
		original[0],
	);
	assert.equal(copy.project.provider, "firstcut-radar-linear/1");
	assert.equal(copy.project.status, "succeeded");
	assert.deepEqual(copy.annotations, {});
	assert.equal(copy.project.text, JSON.parse(original[1]).project.text);
	await checkWidth(page);
}

async function recoveryFlow(page, base) {
	await page.goto(base);
	await page.getByRole("button", { name: "Explore sample" }).click();
	await page.getByRole("button", { name: "View context" }).first().waitFor();
	// Recreate the durable state left by closing the browser mid-job.
	await page.evaluate(() => {
		const key = Object.keys(localStorage).find((k) =>
			k.startsWith("firstcut:v1:project:"),
		);
		const record = JSON.parse(localStorage.getItem(key));
		record.project.status = "running";
		record.project.moments = [];
		localStorage.setItem(key, JSON.stringify(record));
	});
	await page.reload();
	await page.getByRole("button", { name: "Resume analysis" }).click();
	await page.getByRole("button", { name: "Skip", exact: true }).first().click();
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await page.getByText("skipped", { exact: true }).waitFor();
	await page.getByRole("link", { name: "Settings", exact: true }).click();
	await page
		.getByRole("button", { name: "Delete project", exact: true })
		.click();
	await page.getByRole("button", { name: "Delete permanently" }).click();
	await page.reload();
	await page
		.getByText("Your projects will appear here after import.")
		.waitFor();
}

async function checkWidth(page) {
	const sizes = await page.evaluate(() => {
		const dialog = document.querySelector("dialog[open]");
		return {
			page: document.documentElement.scrollWidth - window.innerWidth,
			dialog: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
		};
	});
	assert.ok(sizes.page <= 1, `page overflows the viewport by ${sizes.page}px`);
	assert.ok(sizes.dialog <= 1, `dialog content overflows by ${sizes.dialog}px`);
}

async function checkActionLabel(button) {
	const boxes = await button.evaluate((el) => {
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		const lineTops = new Set();
		while (walker.nextNode()) {
			if (!walker.currentNode.textContent.trim()) continue;
			const range = document.createRange();
			range.selectNodeContents(walker.currentNode);
			for (const rect of range.getClientRects()) {
				if (rect.width > 0) lineTops.add(Math.round(rect.top));
			}
		}
		const bounds = el.getBoundingClientRect();
		return {
			lines: lineTops.size,
			left: bounds.left,
			right: bounds.right,
			viewport: window.innerWidth,
		};
	});
	assert.equal(boxes.lines, 1, "the action label must fit on one line");
	assert.ok(
		boxes.left >= 0 && boxes.right <= boxes.viewport + 1,
		"action must fit horizontally",
	);
}

async function compareCutFlow(page, base) {
	await page.goto(base);
	await page.getByRole("button", { name: "Explore sample" }).click();
	const source = page.getByLabel("Source project", { exact: true });
	await source.waitFor();
	const sourceId = await source.inputValue();
	const candidate = page.locator(`.candidate[data-source-id="${sourceId}"][data-evidence="s7 s8 s9"]`);
	await candidate.waitFor();
	const trigger = candidate.getByRole("button", { name: "Compare cuts" });
	await trigger.focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog");
	await dialog.getByRole("heading", { name: "Compare cuts" }).waitFor();
	await dialog.getByRole("radio", { name: /Keep original passage/ }).waitFor();
	assert.ok(await dialog.getByRole("radio", { name: /Keep original passage/ }).isChecked());
	await dialog.getByRole("radio", { name: /B · Opening \+ next cue/ }).check();
	await dialog.getByLabel("Editorial note").fill("Keep the reason.");
	await checkAccessibility(page, "compare cuts");
	await checkWidth(page);
	await dialog.getByRole("button", { name: "Save chosen cut to Vault" }).click();
	await dialog.waitFor({ state: "hidden" });
	await page.reload();
	await page.getByRole("link", { name: "Vault" }).click();
	const rows = JSON.parse(await downloadText(page, "JSON"));
	assert.equal(rows.length, 1);
	assert.equal(rows[0].start_ms, 88000);
	assert.equal(rows[0].end_ms, 113000);
	assert.equal(rows[0].notes, "Keep the reason.");
	assert.equal(rows[0].source_id, sourceId);
	await page.getByRole("link", { name: "Radar", exact: true }).click();
	await candidate.getByRole("button", { name: "Compare cuts" }).click();
	await dialog.getByRole("radio", { name: /Keep original passage/ }).check();
	await dialog.getByLabel("Editorial note").fill("Unsaved note");
	await page.keyboard.press("Escape");
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	assert.deepEqual(JSON.parse(await downloadText(page, "JSON")), rows);
	await page.getByRole("link", { name: "Radar", exact: true }).click();
	await candidate.getByRole("button", { name: "Compare cuts" }).click();
	await dialog.getByRole("radio", { name: /Keep original passage/ }).check();
	assert.equal(await dialog.getByLabel("Editorial note").inputValue(), "Keep the reason.");
	await dialog.getByRole("button", { name: "Save chosen cut to Vault" }).click();
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	const full = JSON.parse(await downloadText(page, "JSON"));
	assert.equal(full.length, 1);
	assert.equal(full[0].source_id, rows[0].source_id);
	assert.equal(full[0].start_ms, 88000);
	assert.equal(full[0].end_ms, 125000);
	assert.equal(full[0].notes, rows[0].notes);
}

async function sampleCutFlow(page, base) {
	for (const index of [1, 2]) {
		await page.goto(base);
		const cut = page.locator(".samplepick").nth(index);
		const title = await cut.locator("span").nth(1).innerText();
		await cut.focus();
		await page.keyboard.press("Enter");
		const dialog = page.getByRole("dialog");
		await dialog.getByRole("heading", { name: title, exact: true }).waitFor();
		await page.keyboard.press("Escape");
		await dialog.waitFor({ state: "hidden" });
		const opener = page
			.getByRole("button", { name: "View context", exact: true })
			.nth(index);
		assert.ok(
			await opener.evaluate((el) => el.matches(":focus-visible")),
			"return to matching sample cut",
		);
	}
}

async function narrowFlow(page, base) {
	const name = "Workshop".repeat(12);
	const tag = "transcript".repeat(8);
	const button = (label) =>
		page.getByRole("button", { name: label, exact: true });
	await page.goto(base);
	await button("Import transcript").click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Project name").fill(name);
	await dialog
		.getByLabel("Transcript", { exact: true })
		.fill(`[03:59:12–03:59:36] ${quote}`);
	await dialog.getByRole("checkbox").check();
	await checkWidth(page);
	await button("Analyze transcript").click();
	const save = button("Save to Vault").first();
	await save.waitFor();
	await page
		.getByText(/03:59:12.*03:59:36/)
		.first()
		.waitFor();
	await checkWidth(page);
	await checkActionLabel(save);
	await save.click();
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await button("Edit saved moment").click();
	await dialog.getByLabel("Tags", { exact: false }).fill(tag);
	await button("Save changes").click();
	await page.getByText(tag, { exact: true }).waitFor();
	await checkWidth(page);
	await checkActionLabel(button("Edit saved moment"));
	await page.getByRole("link", { name: "Settings", exact: true }).click();
	await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
	await page.getByText(name, { exact: true }).waitFor();
	await checkWidth(page);
	await checkActionLabel(button("Delete project"));
}

async function studyFeedbackFlow(page, base) {
	await page.goto(`${base}/#settings`);
	const trigger = page.getByRole("button", { name: "Write feedback" });
	await trigger.focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Study feedback" });
	await dialog.waitFor();
	await checkWidth(page);
	await screenshot(page, "study-feedback.png", false);
	const download = dialog.getByRole("button", { name: "Download answers" });
	await download.click();
	await dialog
		.getByText("Answer at least one question to download a copy.")
		.waitFor();
	const writes = [];
	page.on("request", (req) => {
		if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method()))
			writes.push(req.url());
	});
	await dialog.getByLabel("What did you try?").selectOption("sample");
	await dialog.getByLabel("What worked for you?").fill("Fixture answer only.");
	await dialog
		.getByLabel("Would you use VODLoot for your next cut?")
		.selectOption("no");
	const [file] = await Promise.all([
		page.waitForEvent("download"),
		download.click(),
	]);
	assert.equal(file.suggestedFilename(), "vodloot-study-feedback.json");
	assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), {
		form: "firstcut-study-v1",
		answers: {
			source: "sample",
			worked: "Fixture answer only.",
			next_use: "no",
		},
	});
	await trigger.click();
	assert.equal(
		await dialog.getByLabel("What worked for you?").inputValue(),
		"",
	);
	await dialog.getByLabel("Where did you get stuck?").fill("Discard this.");
	await page.keyboard.press("Escape");
	assert.ok(await trigger.evaluate((el) => el === document.activeElement));
	await trigger.click();
	assert.equal(
		await dialog.getByLabel("Where did you get stuck?").inputValue(),
		"",
	);
	assert.deepEqual(writes, []);
}
async function mobileFlow(page, base) {
	await page.goto(base);
	await page.getByRole("button", { name: "Explore sample" }).waitFor();
	await checkWordmark(page);
	await screenshot(page, "mobile-overview.png");

	await checkWidth(page);
	await page.getByRole("button", { name: "Explore sample" }).click();
	await page.getByRole("button", { name: "View context" }).first().click();
	await page.getByRole("heading", { name: "Transcript context" }).waitFor();
	await checkWidth(page);
	await page.getByRole("button", { name: "Close dialog" }).click();
	await screenshot(page, "mobile-radar.png");
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await page
		.getByRole("heading", { name: "Your saved queue is empty" })
		.waitFor();
	await checkWidth(page);
}

await mkdir(evidence, { recursive: true });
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
	const errors = [];
	const externalRequests = [];
	for (const [test, viewport] of [
		[desktopFlow, { width: 1440, height: 920 }],
		[mobileFlow, { width: 390, height: 844 }],
		[legacyCopyFlow, { width: 320, height: 700 }],
		[recoveryFlow, { width: 1280, height: 800 }],
		[narrowFlow, { width: 320, height: 640 }],
		[studyFeedbackFlow, { width: 320, height: 640 }],
		[sampleCutFlow, { width: 900, height: 700 }],
		[compareCutFlow, { width: 320, height: 640 }],
		[recordingProgressFlow, { width: 390, height: 844 }],
	]) {
		const context = await browser.newContext({ viewport });
		try {
			const page = await context.newPage();
			page.setDefaultTimeout(7000);
			page.on("request", (request) => {
				const url = new URL(request.url());
				if (["http:", "https:"].includes(url.protocol) && url.origin !== base)
					externalRequests.push(url.origin);
			});
			page.on("pageerror", (error) => errors.push(error.message));
			await test(page, base);
			console.log(`PASS ${test.name} (${viewport.width} × ${viewport.height})`);
		} finally {
			await context.close();
		}
	}
	assert.deepEqual(externalRequests, [], "external requests from the app");
	assert.deepEqual(errors, [], "unhandled errors in the application");
} finally {
	await browser?.close();
	await server.close();
}
