// Use only the QA application with disposable Mac and account profiles.
import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import desktop from "./package.json" with { type: "json" };

export async function rehearsal() {
	const target = await realpath(
		await mkdtemp(join(tmpdir(), "vodloot-activate-")),
	);
	let operator, host, browser;
	async function stop() {
		// Close each disposable context while HTTPS is still available. This also
		// releases Chrome's copy of the downloaded disk image before shutdown.
		for (const context of browser?.contexts() ?? []) await context.close();
		operator?.close();
		const closing = host?.close();
		host?.httpServer.closeAllConnections();
		await closing;
		console.log("QA account connections closed");
		await browser?.close();
		console.log("QA browser closed");
		await rm(target, { recursive: true, force: true });
	}
	try {
		const config = JSON.parse(
			await readFile(".tools/desktop-issuer.json", "utf8"),
		);
		const pin = createHash("sha256")
			.update(
				new X509Certificate(config.ca).publicKey.export({
					format: "der",
					type: "spki",
				}),
			)
			.digest("base64");
		const dir = join(target, "accounts");
		const fixture = join(target, `VODLoot-${desktop.version}-arm64.dmg`);
		if (!process.env.VODLOOT_MAC_INSTALLER)
			await writeFile(fixture, "VODLoot download fixture");
		const file = process.env.VODLOOT_MAC_INSTALLER || fixture;
		const sha = async (path) =>
			createHash("sha256")
				.update(await readFile(path))
				.digest("hex");
		Object.assign(process.env, {
			FIRSTCUT_ACCOUNT_DIR: dir,
			FIRSTCUT_BILLING: "local",
			VODLOOT_LICENSE_KEY: resolve("../.vodloot-licensing/issuer.pem"),
			VODLOOT_MAC_INSTALLER: file,
			VODLOOT_MAC_SHA256: await sha(file),
		});
		host = await startHost(44239);
		operator = createAccounts(dir);
		browser = await chromium.launch({
			...(process.env.CHROME_PATH
				? { executablePath: process.env.CHROME_PATH }
				: { channel: "chrome" }),
			args: [`--ignore-certificate-errors-spki-list=${pin}`],
		});
		const web = await browser.newPage();
		web.setDefaultTimeout(12000);
		const url = "https://127.0.0.1:44239";
		const email = "licensed-tester@example.invalid";
		const link = operator.issueCode("tester", email);
		await web.goto(`${url}/#tester/${link}`);
		await web.getByRole("heading", { name: "Join the private beta" }).waitFor();
		assert.equal(
			await web.evaluate(
				async () => (await fetch("/api/account/installer")).status,
			),
			403,
		);
		await web.getByLabel("Email", { exact: true }).fill(email);
		await web
			.getByLabel("Password", { exact: true })
			.fill("Disposable profile password for testing");
		await web
			.getByRole("button", { name: "Create account", exact: true })
			.click();
		await web.locator('nav a[href="#desktop"]').click();
		await web.getByText("Tester · Free Pro", { exact: true }).waitFor();
		assert.equal(await web.locator('nav a[href="#radar"]').count(), 0);
		assert.equal(
			await web.evaluate(
				async () => (await fetch("/api/transcribe/queue")).status,
			),
			404,
		);
		await web.locator('nav a[href="#settings"]').click();
		await web.getByText("Pro · Free tester access", { exact: true }).waitFor();
		await web.locator('nav a[href="#desktop"]').click();
		await web.getByText("Tester · Free Pro", { exact: true }).waitFor();
		assert.equal(
			await web.locator('a[href="#owner"],a[href="#plans"]').count(),
			0,
		);
		const ready = web.waitForEvent("download");
		await web.getByRole("link", { name: /Download for Mac/ }).click();
		const download = await ready;
		assert.equal(download.suggestedFilename(), basename(file));
		assert.equal(
			await sha(await download.path()),
			process.env.VODLOOT_MAC_SHA256,
		);
		await web.screenshot({
			path: ".tools/license-website.png",
			animations: "disabled",
		});
		await web.setViewportSize({ width: 360, height: 760 });
		assert(
			await web.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
		console.log(
			"PASS tester link, free Pro, owner link hidden, protected installer and byte check, narrow screen",
		);
		async function linkMac(page) {
			await page.locator('nav a[href="#desktop"]').click();
			await page.getByText("Trial", { exact: true }).waitFor();
			await page.screenshot({
				path: ".tools/license-desktop.png",
				animations: "disabled",
			});
			await page.locator("#lic-start").click();
			const code = await page.locator(".lic-code").innerText();
			const handoff = await page.locator("#lic-open").getAttribute("href");
			// The QA application never opens the default browser. Follow only its
			// synthetic account URL in our separate disposable browser context.
			assert(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){2}$/.test(code));
			assert(handoff === `${url}/#desktop/link/${code.replaceAll("-", "")}`);
			await web.goto(handoff);
			await web.locator("#lic-match").waitFor();
			assert(new URL(web.url()).hash === "#desktop");
			assert((await web.locator("#lic-match").innerText()).includes(code));
			await web.locator("#lic-approve").click();
			await web.getByRole("heading", { name: "Mac linked" }).waitFor();
			await page.getByText("Tester · Free Pro", { exact: true }).waitFor();
			assert.equal(
				await page.evaluate(
					async () => (await fetch("/api/account/owner")).status,
				),
				403,
			);
			await page.locator('nav a[href="#radar"]').click();
			console.log(
				"PASS packaged app Trial to tester Pro, desktop cannot access owner endpoint",
			);
		}
		async function finish(page) {
			await page.keyboard.press("Escape");
			await page.locator('nav a[href="#desktop"]').click();
			await page.getByText("Tester · Free Pro", { exact: true }).waitFor();
			await page.locator('nav a[href="#settings"]').click();
			await page.locator('[data-act="study-feedback"]').click();
			await page
				.locator('#study-feedback [name="worked"]')
				.fill("Synthetic submission");
			await page.locator('#study-feedback [name="includeUsage"]').check();
			await page.locator('#study-feedback [value="share"]').click();
			await page.getByText("Shared with the owner.").waitFor();
			const shared = () =>
				web.evaluate(async () => {
					const { account } = await (
						await fetch("/api/account/session")
					).json();
					const r = await fetch("/api/account/export", {
						headers: { "X-Firstcut-Account": account.id },
					});
					return (await r.json()).shared;
				});
			const saved = await shared();
			assert.equal(saved.feedback.worked, "Synthetic submission");
			assert.ok(saved.snapshots[0].projects > 0);
			assert.ok(saved.snapshots[0].seconds > 0);
			const owner = await browser.newPage();
			owner.setDefaultTimeout(12000);
			const ownerEmail = "operator@example.invalid";
			const password = "Private synthetic operator profile";
			await owner.goto(`${url}/#desktop/register`);
			await owner.getByLabel("Email", { exact: true }).fill(ownerEmail);
			await owner
				.getByLabel("Invitation code")
				.fill(operator.issueCode("invite", ownerEmail));
			await owner.getByLabel("Password", { exact: true }).fill(password);
			await owner
				.getByRole("button", { name: "Create account", exact: true })
				.click();
			await owner.getByLabel("Link code").waitFor();
			operator.designateOwner(ownerEmail);
			// Discard the revoked pre-designation page before opening the owner link.
			await owner.goto("about:blank");
			await owner.goto(`${url}/#owner`);
			await owner.bringToFront();
			await owner
				.getByRole("heading", { name: "Sign in", exact: true })
				.waitFor();
			assert.equal(
				await owner.getByText(/owner dashboard|site operations/i).count(),
				0,
			);
			await owner.getByLabel("Email", { exact: true }).fill(ownerEmail);
			await owner.getByLabel("Password", { exact: true }).fill(password);
			await owner.getByRole("button", { name: "Sign in", exact: true }).click();
			await owner.locator(".owner-totals").waitFor();
			assert.equal(
				await owner
					.locator("#owner-panel code, #owner-panel input[type=password]")
					.count(),
				0,
			);
			await owner.locator(".owner-comments summary").click();
			await owner.getByText("Synthetic submission", { exact: true }).waitFor();
			assert.equal(
				await owner
					.locator(".owner-segments li")
					.filter({ hasText: "Testers" })
					.locator("strong")
					.innerText(),
				"1",
			);
			await owner.screenshot({
				path: ".tools/owner-synthetic.png",
				animations: "disabled",
			});
			await web.bringToFront();
			await web.locator(".lic-privacy summary").click();
			await web.locator("#lic-delete").click();
			await web.locator("#lic-delete").click();
			await web
				.getByText("Shared feedback and Mac summaries removed.")
				.waitFor();
			assert.equal((await shared())?.feedback, undefined);
			await web.locator("#lic-revoke").click();
			await web.locator("#lic-revoke").click();
			await web.getByLabel("Link code").waitFor();
			await page.locator('nav a[href="#desktop"]').click();
			await page.getByText("Trial", { exact: true }).waitFor();
			await page.locator('nav a[href="#intel"]').click();
			await page.getByText("Connect Pro", { exact: true }).waitFor();
			await owner.bringToFront();
			await owner.reload();
			await owner.getByText(/No responses shared yet/).waitFor();
			await owner.locator('nav a[href="#desktop"]').click();
			await owner.getByText("Owner · Free Pro", { exact: true }).waitFor();
			await page.locator('nav a[href="#desktop"]').click();
			await page.locator("#lic-start").click();
			const ownerCode = await page.locator(".lic-code").innerText();
			await owner.getByLabel("Link code").fill(ownerCode);
			await owner.getByRole("button", { name: "Approve Mac" }).click();
			await page.getByText("Owner · Free Pro", { exact: true }).waitFor();
			assert.equal(
				await page
					.getByRole("link", { name: /Owner dashboard/ })
					.getAttribute("href"),
				`${url}/#owner`,
			);
			assert.equal(
				await page.evaluate(
					async () => (await fetch("/api/account/owner")).status,
				),
				403,
			);
			console.log(
				"PASS designated owner on the account site, shared comment received and removed, complimentary owner Pro on Mac, admin data stays in browser",
			);
			console.log(
				"PASS persistent license, voluntary usage report, feedback withdrawal, unlink and downgrade",
			);
		}
		return { linkMac, finish, stop };
	} catch (error) {
		await stop();
		throw error;
	}
}
