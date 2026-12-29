// Run only inside the disposable, loopback-only test-hosted suite.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { verifyManifest } from "../desktop/update-client.cjs";
import { deviceClient } from "../desktop/license-client.mjs";

export async function testTesterJourney({
	email,
	invitation,
	verifyFeedback,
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
		for (const path of ["/", "/#register", "/#tester/invalid"]) {
			await page.goto(endpoint + path);
			await page
				.getByRole("heading", { name: "Sign in", exact: true })
				.waitFor();
			await page.getByText(/personal tester link/).waitFor();
			assert.equal(
				await page.locator("[data-act=auth-register],a[download]").count(),
				0,
			);
		}
		// Start a fresh document as a recipient opening the invitation would.
		await page.goto("about:blank");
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
		// Run the desktop client against the same loopback HTTPS fixture as
		// the browser. Keep its activation state in memory for this run only.
		let state;
		const device = deviceClient(
			process.env.FIRSTCUT_ACCOUNT_DIR,
			{
				origin: endpoint,
				publicKey: publicKey.export({ type: "spki", format: "pem" }),
			},
			async (_, route, token, input) => ({
				status: 200,
				result: JSON.parse(
					await call(`/api/account/device/${route}`, 200, { ...input, token }),
				),
			}),
			Date.now,
			{
				load: () => state,
				save: (data) => {
					state = data;
				},
			},
		);
		const { code } = await device.status("start");
		assert.match(code, /^[A-Z2-9]{12}$/);
		const { token } = JSON.parse(state.toString());
		const review = {
			action: "share",
			worked: "Synthetic tester feedback",
			next_use: "yes",
		};
		await call("/api/account/device/feedback", 403, { ...review, token });
		await page.goto(`${endpoint}/#desktop/link/${code}`);
		await page.locator("#lic-match").waitFor();
		assert.equal(
			(await page.locator("#lic-match").innerText()).replaceAll("-", ""),
			code,
		);
		await call("/api/account/device/refresh", 409, { token });
		await page.locator("#lic-approve").click();
		await page.getByRole("heading", { name: "Device linked" }).waitFor();
		const grant = await device.status("refresh");
		assert.equal(grant.plan, "pro");
		assert.equal(grant.source, "tester");
		assert.equal(grant.offline, false);
		assert.deepEqual(await device.share(review), { shared: true });
		const account = device.current().account;
		const exported = await page.evaluate(async (id) => {
			const res = await fetch("/api/account/export", {
				cache: "no-store",
				headers: { "x-firstcut-account": id },
			});
			return res.json();
		}, account);
		assert.equal(exported.account.email, email);
		assert.equal(exported.usage.tester, true);
		assert.equal(exported.usage.plan, "pro");
		assert.equal(exported.billing, undefined);
		assert.equal(exported.shared.feedback.worked, review.worked);
		assert.equal(exported.shared.feedback.next_use, review.next_use);
		assert.deepEqual(exported.shared.snapshots, []);
		await verifyFeedback(review.worked);
		for (const route of ["/api/account/owner", "/api/account/billing"]) {
			assert.equal(
				await page.evaluate(async (path) => (await fetch(path)).status, route),
				404,
			);
		}
		const update = "/api/account/device/update";
		for (const [platform, expected] of [
			["windows", windows],
			["mac", mac],
		]) {
			const job = { platform, token };
			const envelope = JSON.parse(await call(update, 200, job));
			const pinned = verifyManifest(
				envelope,
				publicKey.export({ type: "spki", format: "pem" }),
				platform,
			);
			assert.equal(pinned.bytes, expected.length);
			assert.equal(
				await call(update + "/download", 200, job),
				expected.toString(),
			);
			await call(update, 403, { ...job, token: "0".repeat(64) });
			await call(update, 403, job, null, "edge", {
				origin: "https://wrong.invalid",
			});
			await call(update + "/download", 403, { ...job, path: "/other" });
		}
		operator.endTest(email);
		await call(update, 403, { platform: "mac", token });
		await call(update + "/download", 403, { platform: "windows", token });
		console.log(
			"PASS signed update metadata and protected files for both platforms, invalid requests and revoked access.",
		);
		const ended = await device.status("refresh");
		assert.equal(ended.linked, true);
		assert.equal(ended.offline, false);
		assert.equal(ended.plan, "trial");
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
			"PASS invited signup, wrong address and replay refused, both fixture downloads, desktop tester Pro, linked feedback without usage, no billing or owner access, revocation and download denial.",
		);
	} finally {
		await context.close();
	}
}
