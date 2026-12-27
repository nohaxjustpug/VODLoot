import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";

const directory = await mkdtemp(join(tmpdir(), "firstcut-account-test-"));
process.env.FIRSTCUT_ACCOUNT_DIR = directory;
process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
let server, browser;
const password = "Local example only 815!";
try {
	server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
	const base = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch(
		process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" },
	);
	const context = await browser.newContext();
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const button = (name) => page.getByRole("button", { name, exact: true });
	const settings = () =>
		page.getByRole("link", { name: "Settings", exact: true }).click();
	const projects = () =>
		page.evaluate(async () => {
			const { account } = await (await fetch("/api/account/session")).json();
			return (
				await (
					await fetch("/api/account/projects", {
						headers: { "X-Firstcut-Account": account.id },
					})
				).json()
			).projects;
		});
	const session = () =>
		page.evaluate(async () => (await fetch("/api/account/session")).json());
	async function auth(email, register) {
		if (register) await button("Create account").click();
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page.getByLabel("Password", { exact: true }).fill(password);
		await button(register ? "Create account" : "Sign in").click();
		await page.getByRole("link", { name: "Settings", exact: true }).waitFor();
	}
	async function logout() {
		await settings();
		await button("Sign out").click();
		await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
	}
	await page.goto(base);
	await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();
	assert.equal(
		(await context.request.post(`${base}/api/transcribe`)).status(),
		401,
	);
	await auth("alpha@example.invalid", true);
	await button("Explore sample").click();
	await button("Save to Vault").first().click();
	await button("Saved to Vault").first().waitFor();
	const [{ record }] = await projects();
	assert.equal(Object.keys(record.annotations).length, 1);
	await page.reload();
	await button("Saved to Vault").first().waitFor();
	assert.deepEqual(
		await page.evaluate(() =>
			Object.keys(localStorage).filter((k) => k.startsWith("firstcut:")),
		),
		[],
	);
	const uid = (await session()).account.id;
	await logout();
	await auth("bravo@example.invalid", true);
	assert.deepEqual(await projects(), []);
	assert.equal((await session()).usage.projects, 0);
	const staleWrite = await context.request.delete(
		`${base}/api/account/projects/${record.project.id}`,
		{
			headers: { Origin: base, "X-Firstcut-Account": uid },
			data: { revision: 1 },
		},
	);
	assert.equal(staleWrite.status(), 412);
	await logout();
	await auth("alpha@example.invalid", false);
	assert.equal((await projects())[0].record.project.id, record.project.id);
	await settings();
	await page.getByRole("heading", { name: "Account usage" }).waitFor();
	assert.equal((await session()).usage.maxSeconds, 7200);
	console.log(
		"PASS private registration, sign-in, persisted Vault save, sign-out, owner isolation, stale-tab refusal and account usage",
	);

	if (process.env.FIRSTCUT_TEST_SPEECH === "1") {
		await page.getByRole("link", { name: "Radar", exact: true }).click();
		await button("Import recording").click();
		const dialog = page.getByRole("dialog");
		await dialog
			.getByLabel("Recording file")
			.setInputFiles("examples/clock-workshop.mp4");
		await dialog.getByRole("checkbox").check();
		await dialog
			.getByRole("button", { name: "Transcribe and analyze" })
			.click();
		await dialog.waitFor({ state: "hidden", timeout: 120000 });
		await page
			.getByText("Automatic transcript", { exact: false })
			.first()
			.waitFor();
		const bill = (await session()).usage;
		assert.ok(bill.usedSeconds >= 19 && bill.usedSeconds <= 21);
		assert.equal(bill.projects, 2);
		await button("Edit clip").first().click();
		const editor = page.getByRole("dialog", { name: "Cut editor" });
		await editor.getByLabel("Cut title").fill("Workshop introduction");
		await editor.getByLabel("Start (seconds)").fill("1");
		await editor.getByLabel("End (seconds)").fill("3");
		await editor.getByRole("button", { name: "Add to sequence" }).click();
		await editor
			.locator("li")
			.getByText("Workshop introduction", { exact: false })
			.first()
			.waitFor();
		await editor.getByRole("button", { name: "Close editor" }).click();
		const saved = (await projects()).find(
			(p) => p.record.project.transcriptOrigin === "whisper-local",
		);
		assert.equal(saved.record.cutDraft.cuts[0].start_ms, 1000);
		await page.reload();
		await button("Open cut editor").click();
		await page
			.getByRole("dialog", { name: "Cut editor" })
			.locator("li")
			.getByText("Workshop introduction", { exact: false })
			.first()
			.waitFor();
		console.log(
			"PASS real signed-in transcription charged " +
				bill.usedSeconds +
				" seconds, clip trimmed from attached recording and sequence recovered after reload",
		);
	}
	assert.deepEqual(errors, []);
} finally {
	await browser?.close();
	if (server) await new Promise((resolve) => server.httpServer.close(resolve));
	await rm(directory, { recursive: true, force: true });
}
