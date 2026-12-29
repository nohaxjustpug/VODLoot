// Run from the repository root with the actual app executable as the argument.
// Run on a disposable profile with the project's test recording and installed backgrounds.
const ownerPack = process.env.VODLOOT_TEST_STARTERS === "1";
const savedBackground = ownerPack
	? (process.env.VODLOOT_TEST_BACKGROUND ?? "extra-03")
	: "drop";

import assert from "node:assert/strict";
import {
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

assert.ok(process.argv[2], "Pass the packaged VODLoot executable");
assert.ok(["extra-03", "gta-12", "file", "drop"].includes(savedBackground));
const executablePath = await realpath(resolve(process.argv[2]));
const root = fileURLToPath(new URL("../", import.meta.url));
const workshop = await realpath(join(root, "examples", "clock-workshop.mp4"));
const evidence = join(root, ".tools", "desktop-qa");
await mkdir(evidence, { recursive: true });
const profile = await mkdtemp(join(tmpdir(), "vodloot-smoke-"));
const profilePath = await realpath(profile);
const pageErrors = [];
let app;
let savedTitle, license;

async function launch() {
	app = await electron.launch({
		executablePath,
		args: [],
		env: { ...process.env, VODLOOT_SMOKE: "1", VODLOOT_SMOKE_DIR: profile },
		timeout: 45000,
	});
	const userData = await realpath(
		await app.evaluate(({ app }) => app.getPath("userData")),
	);
	assert.ok(
		userData === profilePath || userData.startsWith(profilePath + sep),
		"Refusing to test outside the disposable desktop profile",
	);
	const page = await app.firstWindow({ timeout: 45000 });
	page.on("pageerror", (error) => pageErrors.push(error.message));
	page.setDefaultTimeout(20000);
	await page
		.locator('nav a[href="#radar"][aria-current="page"]')
		.waitFor({ timeout: 45000 });
	assert.equal(await page.evaluate(() => typeof window.require), "undefined");
	return page;
}

async function verifyTitleBar(page) {
	const frame = await app.evaluate(({ BrowserWindow }) => {
		const main = BrowserWindow.getAllWindows()[0];
		return {
			buttons: main.getWindowButtonPosition(),
			content: main.getContentSize(),
			size: main.getSize(),
			canMinimize: main.isMinimizable(),
			canClose: main.isClosable(),
			canFullscreen: main.isFullScreenable(),
		};
	});
	assert.deepEqual(frame.buttons, { x: 16, y: 19 });
	assert(frame.canClose && frame.canFullscreen && frame.canMinimize);
	assert.equal(
		frame.content[1],
		frame.size[1],
		"Native title strip must not consume extra space",
	);
	const brand = page.locator(".frame > header .brand");
	await brand.waitFor();
	const layout = await brand.evaluate((el) => {
		const header = el.closest("header");
		return {
			drag: getComputedStyle(header).getPropertyValue("-webkit-app-region"),
			brandDrag: getComputedStyle(el).getPropertyValue("-webkit-app-region"),
			x: el.getBoundingClientRect().x,
			y: header.getBoundingClientRect().y,
			h: header.getBoundingClientRect().height,
		};
	});
	assert.equal(layout.drag, "drag");
	assert.equal(layout.brandDrag, "no-drag");
	assert.equal(layout.y, 0);
	assert(layout.x >= 85 && layout.h >= 50);
	await brand.click();
	await page.locator('nav a[href="#radar"][aria-current="page"]').waitFor();
	console.log(
		"PASS native traffic lights, full-height content, drag region and clickable brand",
		layout,
	);
}

async function capture(page, name) {
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({
		path: join(evidence, `${name}.png`),
		animations: "disabled",
	});
	assert.ok(
		await page.evaluate(
			() =>
				document.documentElement.scrollWidth <=
				document.documentElement.clientWidth + 1,
		),
		`${name} overflows horizontally`,
	);
}

async function downloaded(name) {
	const file = join(profile, name);
	for (let attempt = 0; attempt < 150; attempt++) {
		try {
			const bytes = await readFile(file);
			if (bytes.length) return bytes;
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
		}
		await delay(100);
	}
	throw Error(`Missing desktop download in isolated profile: ${name}`);
}

async function checkMovie(page, kind, seconds, ext = "mp4") {
	const editor = page.locator("dialog.cut-editor");
	const message = `${ext.toUpperCase()} download requested.`;
	await editor.locator("[data-output-format]").selectOption(ext);
	await editor
		.locator(kind === "clip" ? "[data-single]" : "[data-export]")
		.click();
	await editor
		.locator("[data-export-stage]")
		.filter({ hasText: message })
		.waitFor({ timeout: 45000 })
		.catch(async (error) => {
			if (
				(await editor.locator("[data-export-stage]").textContent()) !== message
			)
				throw Error(
					"Desktop " +
						kind +
						" export failed. " +
						(await editor.locator("[data-export-stage]").textContent()),
					{ cause: error },
				);
		});
	const bytes = await downloaded(`clock-workshop-${kind}.${ext}`);
	assert.equal(bytes.toString("ascii", 4, 8), "ftyp");
	assert(
		bytes.includes(Buffer.from("avc1")) && !bytes.includes(Buffer.from("moof")),
	);
	assert(bytes.includes(Buffer.from("mp4a")));
	assert.equal(bytes.toString("ascii", 8, 12) === "qt  ", ext === "mov");
	if (process.env.VODLOOT_TEST_QUICKTIME === "1")
		await writeFile(join(evidence, `clock-workshop-${kind}.${ext}`), bytes, {
			mode: 0o600,
		});
	const result = await page.evaluate(async (encoded) => {
		const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
		const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
		const movie = document.createElement("video");
		const audio = new AudioContext();
		try {
			await new Promise((resolve, reject) => {
				const timer = setTimeout(
					() => reject(Error("Export decode timeout")),
					10000,
				);
				movie.onloadeddata = () => {
					clearTimeout(timer);
					resolve();
				};
				movie.onerror = () => {
					clearTimeout(timer);
					reject(Error("Could not decode movie"));
				};
				movie.src = url;
			});
			const track = await audio.decodeAudioData(bytes.buffer);
			let moved = 0;
			if (movie.videoHeight === 1920) {
				const canvas = document.createElement("canvas");
				canvas.width = 40;
				canvas.height = 24;
				const ctx = canvas.getContext("2d", { willReadFrequently: true });
				let previous;
				for (const seconds of [0.3, 1.7, 2.4, 3.6]) {
					await new Promise((resolve, reject) => {
						const timeout = setTimeout(
							() => reject(Error("Export seek timeout")),
							5000,
						);
						movie.onseeked = () => {
							clearTimeout(timeout);
							resolve();
						};
						movie.currentTime = seconds;
					});
					ctx.drawImage(movie, 40, 1120, 1000, 640, 0, 0, 40, 24);
					const pixels = ctx.getImageData(0, 0, 40, 24).data;
					if (previous) {
						let changed = 0;
						for (let i = 0; i < pixels.length; i += 4) {
							if (
								Math.abs(pixels[i] - previous[i]) +
									Math.abs(pixels[i + 1] - previous[i + 1]) +
									Math.abs(pixels[i + 2] - previous[i + 2]) >
								48
							)
								changed++;
						}
						if (changed > 24) moved++;
					}
					previous = pixels;
				}
			}
			return {
				moved,
				pixels: movie.videoHeight * movie.videoWidth,
				frame: [movie.videoWidth, movie.videoHeight],
				seconds: track.duration,
				audible: track
					.getChannelData(0)
					.some((sample) => Math.abs(sample) > 0.001),
			};
		} finally {
			movie.removeAttribute("src");
			movie.load();
			URL.revokeObjectURL(url);
			await audio.close();
		}
	}, bytes.toString("base64"));
	if (kind === "sequence") {
		assert.deepEqual(result.frame, [1080, 1920]);
		assert.ok(
			result.moved >= 2,
			"Expected moving background in the actual movie",
		);
	}
	assert.ok(
		result.pixels > 0 && result.audible,
		"Expected video with audible speech",
	);
	assert.ok(
		Math.abs(result.seconds - seconds) < 0.6,
		`Unexpected ${kind} length: ${result.seconds}`,
	);
	console.log(
		"PASS",
		kind,
		"decoded with audio",
		result.seconds.toFixed(2),
		"s",
	);
}

async function checkRecordingQueue(page) {
	const bytes = await readFile(workshop);
	const importFiles = async (names) => {
		const form = page.locator("form#recording");
		await form.locator("#recording-file").setInputFiles(
			names.map((name) => ({
				name: `${name}.mp4`,
				mimeType: "video/mp4",
				buffer: bytes,
			})),
		);
		await form.locator('[name="rights"]').check();
		await form.getByRole("button", { name: "Add to queue" }).click();
		await form.waitFor({ state: "hidden" });
	};
	const first = "Workshop A";
	const removed = "Workshop B";
	const last = "Workshop C";
	const queue = page.locator("#recording-queue");
	const item = (name) =>
		queue.locator("[data-queue-id]").filter({
			has: page.getByText(name, { exact: true }),
		});
	const starts = [];
	const modes = [];
	// Pause the first local handoff so even a fast processor has a waiting
	// item to cancel. All accepted audio goes through the real desktop engine.
	const gate = Promise.withResolvers();
	const path = "**/api/transcribe";
	const hold = async (route) => {
		const headers = route.request().headers();
		starts.push(decodeURIComponent(headers["x-firstcut-project"]));
		modes.push(headers["x-vodloot-speech"]);
		if (starts.length === 1) await gate.promise;
		await route.continue();
	};
	await page.route(path, hold);
	try {
		await page.locator('.pagehead [data-act="recording"]').click();
		await Promise.all([
			page.waitForRequest(path),
			importFiles([first, removed]),
		]);
		await item(first).waitFor();
		await item(removed).waitFor();
		// Exercise the real native close event but choose Keep processing
		// without displaying an unattended dialog.
		// Electron handles this natively. Playwright's default auto-accept
		// would race the already-closed Chromium beforeunload notification.
		page.once("dialog", (event) => assert.equal(event.type(), "beforeunload"));
		const choice = await app.evaluate(({ BrowserWindow, dialog }) => {
			const win = BrowserWindow.getAllWindows()[0];
			const original = dialog.showMessageBoxSync;
			return new Promise((resolve) => {
				const timer = setTimeout(() => {
					dialog.showMessageBoxSync = original;
					resolve(null);
				}, 5000);
				dialog.showMessageBoxSync = (_window, options) => {
					clearTimeout(timer);
					dialog.showMessageBoxSync = original;
					resolve(options.buttons[options.defaultId]);
					return 0;
				};
				win.close();
			});
		});
		assert.equal(choice, "Keep processing");
		console.log("PASS native quit warning keeps queue processing");
		await queue.locator('[data-act="recording"]').click();
		await page.locator('#recording [name="speech"]').selectOption("detailed");
		await importFiles([last]);
		await item(last).waitFor();
		assert.equal(await item(removed).getAttribute("data-state"), "queued");
		assert.equal(await item(last).getAttribute("data-state"), "queued");
		await capture(page, "recording-queue");
		await item(removed).locator('[data-act="queue-cancel"]').click();
		await item(removed)
			.locator('[data-act="queue-cancel"]')
			.waitFor({ state: "hidden" });
		await page.locator('nav a[href="#vault"]').click();
		await page.locator('#queue-link a[href="#radar"]').waitFor();
		gate.resolve();
		await page.locator('#queue-link a[href="#radar"]').click();
		const open = (name) => item(name).locator('[data-act="queue-open"]');
		await open(first).waitFor({ timeout: 120000 });
		await open(last).waitFor({ timeout: 120000 });
		assert.deepEqual(starts, [first, last]);
		assert.deepEqual(modes, ["fast", "detailed"]);
		const project = page.locator("#project");
		assert.equal(
			await project.locator("option:checked").innerText(),
			"clock-workshop",
		);
		assert(
			!(await project.locator("option").allTextContents()).includes(removed),
		);
		const ids = new Set();
		for (const name of [first, last]) {
			await open(name).click();
			await page
				.locator(".sourcemeta")
				.filter({ hasText: /Automatic transcript · succeeded/ })
				.waitFor();
			await page.locator("article.candidate").first().waitFor();
			assert.equal(await project.locator("option:checked").innerText(), name);
			ids.add(await project.inputValue());
		}
		assert.equal(ids.size, 2);
		console.log(
			"PASS multi-file queue, add while busy, cancel waiting, navigate and open both analyzed projects",
		);
	} finally {
		gate.resolve();
		await page.unroute(path, hold);
	}
}

async function checkSavedEditorRecords() {
	for (const name of ["projects.vls", "media.vls", "styles.vls"]) {
		const bytes = await readFile(join(profilePath, "Workspace", name));
		assert(bytes.length > 28, `Missing record payload in ${name}`);
		for (const value of [
			workshop,
			"clock-workshop.mp4",
			"Workshop opening",
			`"background":"${savedBackground}"`,
			'"captions":"pop"',
		])
			assert(!bytes.includes(value), `Plaintext editor data in ${name}`);
	}
}

async function checkRestoredSequence(page, projectId) {
	// The queue uses in-memory Files with the same bytes. Reopen the exact
	// on-disk project from before that exercise, without supplying a new file.
	let prompted = false;
	page.once("filechooser", () => {
		prompted = true;
	});
	await page.locator("#project").selectOption(projectId);
	await page.locator('[data-act="sequence"]').click();
	const editor = page.locator("dialog.cut-editor");
	await editor.locator("[data-play]:enabled").waitFor();
	assert.equal(
		await editor.locator(".cut-title").textContent(),
		"clock-workshop",
	);
	assert.deepEqual(await editor.locator(".cut-desc strong").allTextContents(), [
		"1. Workshop opening",
		"2. Second cut",
	]);
	assert.deepEqual(await editor.locator(".cut-desc small").allTextContents(), [
		"0:01.00 – 0:03.00",
		"0:05.00 – 0:07.00",
	]);
	await editor.locator("[data-style-mode]").click();
	await editor.locator('[data-layout="split"][aria-pressed="true"]').waitFor();
	await editor.locator(`[data-current="${savedBackground}"]`).waitFor();
	if (savedBackground === "gta-12")
		assert.equal(
			await editor.locator("[data-short-offset]").inputValue(),
			"95",
		);
	if (savedBackground === "file")
		await editor.locator('[data-short-status][data-result="ready"]').waitFor();
	assert.equal(await editor.locator("[data-short-focus]").inputValue(), "51");
	await editor.locator("[data-caption-mode]").click();
	await editor.locator('[data-captions="pop"][aria-pressed="true"]').waitFor();
	const preview = editor.locator(".cut-stage canvas:visible");
	await preview.waitFor();
	await editor.locator("[data-play]").click();
	await preview.scrollIntoViewIfNeeded();
	for (const start of [1, 5]) {
		await page.waitForFunction((start) => {
			const video = document.querySelector(".cut-stage video");
			return (
				!video.paused &&
				!video.seeking &&
				video.videoWidth === 160 &&
				video.videoHeight === 96 &&
				video.currentTime >= start + 0.25 &&
				video.currentTime < start + 2
			);
		}, start);
		assert(
			await preview.evaluate((canvas) => {
				const { x, y, width, height } = canvas.getBoundingClientRect();
				const top = document.elementFromPoint(x + width / 2, y + height / 4);
				const pixel = canvas
					.getContext("2d")
					.getImageData(canvas.width / 2, canvas.height / 4, 1, 1).data;
				return top === canvas && pixel[3] === 255;
			}),
			"Expected a visible source frame above the saved footage",
		);
	}
	await editor.getByText("Preview finished.", { exact: true }).waitFor();
	assert(!prompted, "Restoring the source must not open a file picker");
	await capture(page, "restored-sequence");
	await editor.locator("[data-close]").click();
	console.log(
		"PASS app restart, protected source and style records, both saved cuts play with the selected background and Pop without reattachment",
	);
}

async function checkDeletion(page, id) {
	const remove = page.locator(`.desktop-delete[data-pid="${id}"]`);
	const count = await page.locator("#project option").count();
	const ownerDialog = page.locator("#dialog");
	const original = await readFile(workshop);
	await remove.click();
	assert.match(await ownerDialog.innerText(), /clock-workshop/);
	await ownerDialog.getByRole("button", { name: "Cancel" }).click();
	assert.equal(await page.locator("#project option").count(), count);
	await remove.click();
	await ownerDialog.locator('[data-act="confirm-delete"]').click();
	await remove.waitFor({ state: "detached" });
	assert.equal(await page.locator("#project option").count(), count - 1);
	assert.deepEqual(
		await page.evaluate(
			async (id) => [
				await window.vodlootMedia.lookup(id, "source"),
				await window.vodlootMedia.lookup(id, "background"),
				await window.vodlootMedia.settings(id),
			],
			id,
		),
		[null, null, null],
	);
	assert.deepEqual(await readFile(workshop), original);
	console.log(
		"PASS cancel and confirm deletion, original file retained, project links and styles cleared",
	);
}

try {
	if (process.env.VODLOOT_LICENSED === "1")
		license = await (await import("./license-check.mjs")).rehearsal();
	let page = await launch();
	await verifyTitleBar(page);
	await license?.linkMac(page);
	await page.locator('[data-act="sample"]:visible').first().waitFor();
	await page.locator(".desktop-drop").waitFor();
	await page.locator("dialog[open]").waitFor({ state: "hidden" });
	await capture(page, "empty");
	await page.keyboard.press("Meta+o");
	await page.locator("form#recording").waitFor();
	await page.keyboard.press("Escape");
	await page.keyboard.press("Meta+Comma");
	await page.getByRole("heading", { name: "Local workspace" }).waitFor();
	assert.doesNotMatch(
		await page.locator("main").innerText(),
		/local@desktop|Sign out|Tester access|Delete account/,
	);
	await page.getByRole("button", { name: "Replay quick tour" }).click();
	const tour = page.getByRole("dialog", { name: "VODLoot quick tour" });
	await tour.waitFor();
	await capture(page, "quick-tour");
	await page.keyboard.press("Escape");
	await tour.waitFor({ state: "hidden" });
	console.log("PASS packaged Settings tour replay and keyboard dismissal");
	await page.keyboard.press("Meta+1");
	await page.locator(".desktop-drop").waitFor();
	console.log("PASS desktop shortcuts and local settings");
	await page.locator('[data-act="sample"]:visible').first().click();
	const candidate = page.locator("article.candidate").first();
	await candidate.locator('[data-act="save"]').waitFor();
	await capture(page, "radar");
	const order = page.locator("#order");
	assert.equal(
		await order.evaluate((el) => getComputedStyle(el).appearance),
		"base-select",
	);
	await order.click();
	await page.waitForFunction(() => document.querySelector("#order:open"));
	await capture(page, "menu");
	await page.keyboard.press("Escape");
	await page.waitForFunction(() => !document.querySelector("#order:open"));
	savedTitle = (await candidate.locator("h3").textContent()).trim();
	assert.ok(savedTitle.length);
	await candidate.locator('[data-act="save"]').click();
	await candidate.locator('[data-act="save"]:disabled').waitFor();
	await page.locator('nav a[href="#vault"]').click();
	const row = page.locator("#rows article");
	await row.locator('[data-act="log-post"]').waitFor();
	assert.equal((await row.locator("h3").textContent()).trim(), savedTitle);
	const search = page.locator("#search");
	await search.fill("no match 52961");
	await row.waitFor({ state: "hidden" });
	await search.fill(savedTitle.slice(0, 12));
	await row.waitFor();
	await capture(page, "vault");
	await search.fill("");
	await page.locator('[data-act="export"][data-format="csv"]').click();
	const csv = (await downloaded("vodloot-vault.csv")).toString("utf8");
	assert.ok(
		csv.includes("start_ms,end_ms") &&
			csv.includes("The midnight repair club") &&
			csv.includes(savedTitle.replaceAll('"', '""')),
		"Missing saved moment in CSV",
	);
	await page.locator('nav a[href="#intel"]').click();
	await page
		.locator("#intel-root")
		.getByText("No published posts yet")
		.waitFor();
	console.log("PASS sample, Vault, CSV contents and Intel Lite");
	await app.close();
	app = undefined;

	page = await launch();
	await page.locator('nav a[href="#vault"]').click();
	assert.equal(
		(await page.locator("#rows article h3").textContent()).trim(),
		savedTitle,
	);
	console.log("PASS saved moment persisted across app restart");
	await page.locator('nav a[href="#radar"]').click();
	await page.locator('[data-act="recording"]:visible').first().click();
	const form = page.locator("form#recording");
	await form.locator("#recording-file").setInputFiles(workshop);
	await form.locator('[name="rights"]').check();
	await capture(page, "import");
	assert(
		await form
			.locator("#recording-file")
			.evaluate((el) => el.offsetHeight >= 40),
	);
	console.log("PASS custom picker, Vault search and recording controls");
	await form.getByRole("button", { name: "Transcribe and analyze" }).click();
	await form.waitFor({ state: "hidden", timeout: 60000 });
	await page
		.locator(".sourcemeta")
		.filter({ hasText: /Automatic transcript/ })
		.waitFor({ timeout: 120000 });
	assert.equal(
		await page.locator("#project option:checked").textContent(),
		"clock-workshop",
	);
	const workshopId = await page.locator("#project").inputValue();
	await page.locator('article.candidate [data-act="clip"]').first().click();
	const editor = page.locator("dialog.cut-editor");
	await editor.locator("[data-add]:enabled").waitFor();
	const player = editor.locator("[data-toggle]");
	await player.click();
	await page.waitForFunction(
		() => !document.querySelector(".cut-editor video").paused,
	);
	await player.click();
	await editor.locator("[data-volume]").click();
	assert(
		await editor
			.locator("video")
			.evaluate((video) => video.muted && video.paused),
	);
	await editor.locator("[data-scrub]").press("Home");
	await editor.locator("[data-scrub]").press("ArrowRight");
	assert(
		await editor.locator("video").evaluate((video) => video.currentTime > 0),
	);
	await editor.locator("[data-volume]").click();
	console.log("PASS custom playback, pause, mute and keyboard seek");
	async function add(title, start, end) {
		await editor.locator("[data-title]").fill(title);
		await editor.locator("[data-start]").fill(String(start));
		await editor.locator("[data-end]").fill(String(end));
		await editor.locator("[data-add]").click();
		await editor.locator("li").filter({ hasText: title }).waitFor();
	}
	await add("Workshop opening", 1, 3);
	await capture(page, "editor");
	await app.evaluate(({ BrowserWindow }) =>
		BrowserWindow.getAllWindows()[0].setSize(910, 670),
	);
	await capture(page, "compact");
	await app.evaluate(({ BrowserWindow }) =>
		BrowserWindow.getAllWindows()[0].setSize(1320, 810),
	);
	console.log(
		"PASS recording import, automatic transcript, candidate and saved trim",
	);
	await checkMovie(page, "clip", 2);
	await add("Second cut", 5, 7);
	await editor.locator("[data-style-mode]").click();
	await editor.locator('button[data-layout="split"]').click();
	await editor.locator("[data-browse-backgrounds]").click();
	const library = page.getByRole("dialog", { name: "Background library" });
	await library.locator("[data-library-item]").first().waitFor();
	if (ownerPack) {
		assert.equal(await library.locator("[data-library-item]").count(), 22);
		await capture(page, "background-library");
		const gta = savedBackground === "gta-12";
		await library
			.locator(`[data-library-filter="${gta ? "Mega Ramp" : "Parkour"}"]`)
			.click();
		assert.equal(
			await library.locator("[data-library-item]:visible").count(),
			gta ? 16 : 4,
		);
	}
	if (savedBackground === "file") {
		await library.locator("[data-library-file]").click();
		await editor.locator("[data-short-rights]").check();
		await editor
			.locator("[data-short-file]")
			.setInputFiles(join(root, "tests", "fixtures", "moving-signals.mp4"));
		await editor.locator('[data-short-status][data-result="ready"]').waitFor();
	} else {
		await library.locator(`[data-library-item="${savedBackground}"]`).click();
		await library.locator("[data-library-use]").click();
	}
	await editor.locator(`[data-current="${savedBackground}"]`).waitFor();
	if (savedBackground === "gta-12")
		await editor.locator("[data-short-offset]").press("End");
	await editor.locator("[data-short-focus]").press("ArrowRight");
	assert.equal(await editor.locator("[data-short-focus]").inputValue(), "51");
	await editor.locator("[data-caption-mode]").click();
	await editor.locator('button[data-captions="pop"]:enabled').click();
	await editor.locator("canvas:visible").waitFor();
	await capture(page, "vertical");
	await checkMovie(page, "sequence", 4);
	if (process.env.VODLOOT_TEST_QUICKTIME === "1") {
		await editor.locator("[data-output-quality]").selectOption("maximum");
		await checkMovie(page, "sequence", 4, "mov");
		console.log(
			"PASS QuickTime MOV selection and desktop save at maximum quality",
		);
	}
	console.log(
		"PASS portrait sequence with moving background and Pop enabled",
		savedBackground,
	);
	await editor.locator("[data-close]").click();
	await checkRecordingQueue(page);
	await app.close();
	app = undefined;
	await checkSavedEditorRecords();
	page = await launch();
	await checkRestoredSequence(page, workshopId);
	await checkDeletion(page, workshopId);
	await license?.finish(page);
	assert.deepEqual(pageErrors, []);
	console.log("PASS packaged desktop workflow");
} finally {
	try {
		await license?.stop();
		console.log("Account service closed");
	} finally {
		await app?.close();
		console.log("QA app closed");
		await rm(profile, { recursive: true, force: true, maxRetries: 3 });
	}
}
