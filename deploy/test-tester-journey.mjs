// Run only inside the disposable, loopback-only test-hosted suite.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { verifyLicense } from "../desktop/license-client.mjs";

export async function testTesterJourney({
	browser,
	endpoint,
	operator,
	call,
	publicKey,
	windows,
	mac,
}) {
	const context = await browser.newContext({
		serviceWorkers: "block",
		acceptDownloads: true,
	});
	const email = "hosted-journey@example.invalid";
	const invitation = operator.issueCode("tester", email);
	const token = randomBytes(32).toString("hex");
	const password = randomBytes(24).toString("hex");
	const denied = [];
	try {
		const page = await context.newPage();
		page.setDefaultTimeout(12000);
		await context.route("**/*", (route) => {
			const req = route.request();
			const path = new URL(req.url());
			if (
				path.origin !== endpoint ||
				req.url().includes(invitation) ||
				req.headers().referer?.includes(invitation) ||
				(req.method() !== "GET" &&
					!(
						req.method() === "POST" &&
						["/api/account/register", "/api/account/devices"].includes(
							path.pathname,
						)
					))
			) {
				denied.push(path.pathname);
				return route.abort();
			}
			return route.continue();
		});
		const visit = await page.goto(`${endpoint}/#tester/${invitation}`);
		assert.equal((await visit.serverAddr()).ipAddress, "127.0.0.1");
		await page
			.getByRole("heading", { name: "Join the private beta" })
			.waitFor();
		assert.equal(new URL(page.url()).hash, "#register");
		assert(!(await page.content()).includes(invitation));
		const register = async (user, status) => {
			await page.getByLabel("Email", { exact: true }).fill(user);
			await page.getByLabel("Password", { exact: true }).fill(password);
			const [response] = await Promise.all([
				page.waitForResponse(
					(r) => r.url() === `${endpoint}/api/account/register`,
				),
				page
					.getByRole("button", { name: "Create account", exact: true })
					.click(),
			]);
			assert.equal(response.status(), status);
		};
		await register("wrong-address@example.invalid", 403);
		await page
			.locator("#auth-error")
			.filter({ hasText: /invalid|expired|email/i })
			.waitFor();
		await register(email, 200);
		await page.getByText("Tester · Free Pro", { exact: true }).waitFor();
		assert.equal(
			await page.locator("a[href='#owner'], [data-billing]").count(),
			0,
		);
		await call("/api/account/register", 403, {
			email,
			password,
			code: invitation,
		});
		for (const [platform, content] of [
			["Windows", windows],
			["Mac", mac],
		]) {
			await page.locator(`#lic-${platform}`).click();
			const [download] = await Promise.all([
				page.waitForEvent("download"),
				page.getByRole("link", { name: `Download for ${platform}` }).click(),
			]);
			assert.deepEqual(readFileSync(await download.path()), content);
			await download.delete();
		}
		const { code } = JSON.parse(
			await call("/api/account/device/start", 200, { token }),
		);
		await page.goto(`${endpoint}/#desktop/link/${code}`);
		await page.locator("#lic-match").waitFor();
		assert.equal(
			(await page.locator("#lic-match").innerText()).replaceAll("-", ""),
			code,
		);
		await call("/api/account/device/refresh", 409, { token });
		await page.locator("#lic-approve").click();
		await page.getByRole("heading", { name: "Device linked" }).waitFor();
		const refresh = async () => {
			const { license } = JSON.parse(
				await call("/api/account/device/refresh", 200, { token }),
			);
			return verifyLicense(license, publicKey, token)?.plan;
		};
		assert.equal(await refresh(), "pro");
		operator.endTest(email);
		assert.equal(await refresh(), "trial");
		for (const path of [
			"/api/account/installer",
			"/api/account/installer/mac",
		]) {
			const status = await page.evaluate(async (route) => {
				const response = await fetch(route, { cache: "no-store" });
				await response.body?.cancel();
				return response.status;
			}, path);
			assert.equal(status, 403);
		}
		assert.deepEqual(denied, []);
		console.log(
			"PASS invited signup, wrong address and replay refused, both fixture downloads, approved Pro, revocation and download denial.",
		);
	} finally {
		await context.close();
	}
}
