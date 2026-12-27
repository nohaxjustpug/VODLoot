import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { startHost } from "../server/host.ts";
import { testTls } from "./test-tls.mjs";

const root = await mkdtemp(join(tmpdir(), "firstcut-restore-drill-"));
const source = join(root, "source");
const restored = join(root, "restored");
const keys = join(root, "keys"),
	archives = join(root, "archives");
await mkdir(keys, { mode: 0o700 });
await mkdir(archives, { mode: 0o700 });
process.env.FIRSTCUT_BACKUP_KEY_FILE = join(keys, "backup.key");
const snapshot = join(archives, "point-in-time.fcb");
const owner = "workshop@example.invalid";
const secondOwner = "other-workshop@example.invalid";
const password = "Local restore drill 45!";
const cutTitle = "Workshop introduction";
const before = "Keep the opening explanation.";
const after = "This change was made after the snapshot.";
const video = "examples/clock-workshop.mp4";
const speech = process.env.FIRSTCUT_TEST_SPEECH === "1";

process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
const { cert, key, pin } = testTls(root);
process.env.FIRSTCUT_TLS_KEY = key;
process.env.FIRSTCUT_TLS_CERT = cert;
let browser;
const servers = [];
async function start(directory) {
	process.env.FIRSTCUT_ACCOUNT_DIR = directory;
	const server =
		process.env.FIRSTCUT_TEST_HOST === "1"
			? await startHost()
			: await preview({ preview: { host: "127.0.0.1", port: 0 } });
	servers.push(server);
	return `https://127.0.0.1:${server.httpServer.address().port}`;
}
function operator(script, ...args) {
	return execFileSync(process.execPath, [`scripts/${script}.ts`, ...args], {
		encoding: "utf8",
		env: process.env,
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();
}
const button = (scope, name) =>
	scope.getByRole("button", { name, exact: true });
async function authenticate(page, email, register = false) {
	const action = register ? "Create account" : "Sign in";
	await button(page, action).click();
	if (register)
		await page
			.getByLabel("Invitation code")
			.fill(operator("account-access", "invite", email));
	await page.getByLabel("Email", { exact: true }).fill(email);
	await page.getByLabel("Password", { exact: true }).fill(password);
	await button(page, action).click();
	await page
		.getByRole("heading", { level: 1, name: "Radar", exact: true })
		.waitFor();
}
async function state(page) {
	return page.evaluate(async () => {
		const { account, usage } = await (
			await fetch("/api/account/session")
		).json();
		if (!account) return { account: null };
		const response = await fetch("/api/account/projects", {
			headers: { "X-Firstcut-Account": account.id },
		});
		if (!response.ok) throw new Error("Cannot read the signed-in workspace");
		const { projects } = await response.json();
		return { account, usage, projects };
	});
}
async function changeNote(page, note) {
	await button(page, "Edit saved moment").click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Notes").fill(note);
	await button(dialog, "Save changes").click();
	await page.getByText(`Notes · ${note}`, { exact: true }).waitFor();
}
async function uploadProject(page) {
	await button(page, speech ? "Import recording" : "Import transcript").click();
	const dialog = page.getByRole("dialog");
	if (speech) {
		await dialog.getByLabel("Recording file").setInputFiles(video);
	} else {
		await dialog
			.getByLabel("Project name")
			.fill("Clock workshop restore fixture");
		await dialog
			.getByLabel("Transcript", { exact: true })
			.fill(
				"[00:00–00:19] Our little workshop opens every Saturday. One morning I brought a clock that ran seven minutes slow.",
			);
	}
	await dialog.getByRole("checkbox").check();
	await button(
		dialog,
		speech ? "Transcribe and analyze" : "Analyze transcript",
	).click();
	await dialog.waitFor({ state: "hidden", timeout: 120000 });
	await button(page, "Save to Vault").first().click();
	await button(page, "Saved to Vault").first().waitFor();
	await button(page, "Open cut editor").click();
	const editor = page.getByRole("dialog", { name: "Cut editor" });
	if (!speech)
		await editor
			.getByLabel("Attach authorized source video")
			.setInputFiles(video);
	await editor.getByLabel("Cut title").fill(cutTitle);
	await editor.getByLabel("Start (seconds)").fill("1");
	await editor.getByLabel("End (seconds)").fill("3");
	await button(editor, "Add to sequence").click();
	await editor.locator("li").getByText(cutTitle, { exact: false }).waitFor();
	await button(editor, "Close editor").click();
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await changeNote(page, before);
}
try {
	const live = await start(source);
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});
	const ownerContext = await browser.newContext();
	const ownerPage = await ownerContext.newPage();
	ownerPage.setDefaultTimeout(15000);
	await ownerPage.goto(live);
	await authenticate(ownerPage, owner, true);
	await uploadProject(ownerPage);
	const expected = await state(ownerPage);
	assert.equal(expected.usage.projects, 1);
	assert.ok(expected.usage.bytes > 0);
	assert.equal(expected.usage.usedSeconds, speech ? 20 : 0);
	const saved = expected.projects[0].record;
	assert.equal(Object.values(saved.annotations)[0].notes, before);
	assert.equal(saved.cutDraft.cuts[0].title, cutTitle);

	const other = await browser.newPage();
	other.setDefaultTimeout(15000);
	await other.goto(live);
	await authenticate(other, secondOwner, true);
	const otherState = await state(other);
	assert.deepEqual(otherState.projects, []);
	const cookie = (await ownerContext.cookies()).find(
		(c) => c.name === "firstcut_session",
	);
	assert.ok(cookie);
	operator("workspace-backup", "keygen");
	operator("workspace-backup", "backup", snapshot);
	await changeNote(ownerPage, after);
	assert.equal(
		Object.values((await state(ownerPage)).projects[0].record.annotations)[0]
			.notes,
		after,
	);
	const started = performance.now();
	operator("workspace-backup", "restore", snapshot, restored);
	const recovered = await start(restored);

	const fresh = await browser.newContext();
	await fresh.addCookies([cookie]);
	const page = await fresh.newPage();
	page.setDefaultTimeout(15000);
	await page.goto(recovered);
	await button(page, "Sign in").waitFor();
	assert.deepEqual(await state(page), { account: null });
	await authenticate(page, owner);
	assert.deepEqual(await state(page), expected);
	console.log(
		"PASS restore through fresh login and project read",
		Math.round(performance.now() - started),
		"ms",
	);
	await button(page, "Open cut editor").click();
	const editor = page.getByRole("dialog", { name: "Cut editor" });
	await editor.locator("li").getByText(cutTitle, { exact: false }).waitFor();
	await editor.getByText(/Reattach clock-workshop.mp4/).waitFor();
	await button(editor, "Close editor").click();
	await page.getByRole("link", { name: "Vault", exact: true }).click();
	await page.getByText(`Notes · ${before}`, { exact: true }).waitFor();
	assert.equal(await page.getByText(after, { exact: false }).count(), 0);
	await changeNote(page, "Checked after restore.");
	assert.equal(
		Object.values((await state(ownerPage)).projects[0].record.annotations)[0]
			.notes,
		after,
	);
	const otherRestored = await browser.newPage();
	otherRestored.setDefaultTimeout(15000);
	await otherRestored.goto(recovered);
	await authenticate(otherRestored, secondOwner);
	assert.deepEqual(await state(otherRestored), otherState);
	console.log(
		`PASS live snapshot restored private projects, Vault notes, cut draft, usage (${expected.usage.usedSeconds}s transcription), and account isolation; old session rejected and post-snapshot changes excluded.`,
	);
} finally {
	await browser?.close();
	for (const server of servers)
		await new Promise((resolve) => server.httpServer.close(resolve));
	await rm(root, { recursive: true, force: true });
}
