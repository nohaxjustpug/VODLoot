// No interaction with Stripe's protected form. Intercept at the navigation
// boundary, even in the optional connected run. Always expire our own session.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { sandboxProvider } from "../server/stripe-test.ts";
import { sandboxClient } from "../scripts/stripe-cli.ts";
import { testTls } from "./test-tls.mjs";

const connected = process.env.FIRSTCUT_TEST_STRIPE === "1";
const root = await mkdtemp(join(tmpdir(), "firstcut-plans-"));
const directory = join(root, "private");
const id = "cs_test_browser";
const url = `https://checkout.stripe.com/g/pay/${id}#example`;
let state = "pending",
	creations = 0;
const fake = {
	async checkout(_owner, _attempt, _origin, tier = "starter") {
		creations++;
		const session = tier === "pro" ? `${id}Pro` : id;
		return { id: session, url: url.replace(id, session) };
	},
	async read(session, _owner, _attempt, tier = "starter") {
		assert.equal(session, tier === "pro" ? `${id}Pro` : id);
		return state === "pending"
			? {
					status: state,
					customer: null,
					subscription: null,
					endsAt: null,
					url: url.replace(id, session),
				}
			: {
					status: state,
					customer: `cus_${tier}`,
					subscription: `sub_${tier}`,
					endsAt: Date.now() + 86400000,
				};
	},
	async expireCheckout(session) {
		assert.equal(session, id);
		assert.equal(state, "pending");
		state = "expired";
	},
	event() {
		throw Error("Unexpected event");
	},
	setCancellation() {
		throw Error("Unexpected cancel");
	},
};
let server, browser, operator, client, ownedSession;
try {
	const { cert, key, pin } = testTls(root);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_PRIMARY_PREVIEW: "1",
		FIRSTCUT_BILLING: "stripe-test",
	});
	client = connected ? await sandboxClient("probe") : undefined;
	const provider = client
		? sandboxProvider(
				client.stripe,
				client.price,
				`whsec_${randomBytes(24).toString("hex")}`,
				client.proPrice,
			)
		: fake;
	const tracked = {
		...provider,
		async checkout(...args) {
			const result = await provider.checkout(...args);
			if (client)
				ownedSession = { id: result.id, owner: args[0], attempt: args[1] };
			return result;
		},
	};
	server = await startHost(0, tracked, "native");
	operator = createAccounts(directory, Date.now, tracked);
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [`--ignore-certificate-errors-spki-list=${pin}`],
	});
	const ctx = await browser.newContext({
		viewport: { width: 1280, height: 900 },
		serviceWorkers: "block",
	});
	await ctx.addInitScript({
		path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
	});
	const page = await ctx.newPage();
	page.setDefaultTimeout(30000);
	const errors = [],
		navigations = [];
	let posts = 0;
	page.on("pageerror", (e) => errors.push(e.message));
	await ctx.route("**/*", (route) => {
		const req = route.request(),
			target = new URL(req.url());
		if (target.origin === base) {
			if (
				target.pathname === "/api/account/billing" &&
				req.method() === "POST" &&
				req.postDataJSON().action === "checkout"
			)
				posts++;
			return route.continue();
		}
		if (
			target.origin === "https://checkout.stripe.com" &&
			req.isNavigationRequest() &&
			/^\/[cg]\/pay\/cs_test_[A-Za-z0-9]+$/.test(target.pathname)
		) {
			navigations.push(target.pathname);
			return route.fulfill({
				contentType: "text/html",
				body: "<p>Navigation intercepted</p>",
			});
		}
		errors.push(target.origin);
		return route.abort();
	});
	const link = (name) => page.getByRole("link", { name, exact: true });
	const button = (name) => page.getByRole("button", { name, exact: true });
	async function inspect(width) {
		await page.setViewportSize({ width, height: 850 });
		const checks = await page.evaluate(async () => ({
			overflow: document.documentElement.scrollWidth > window.innerWidth,
			findings: (
				await window.axe.run(document, {
					runOnly: {
						type: "tag",
						values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
					},
				})
			).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
		}));
		assert.deepEqual(checks, { overflow: false, findings: [] });
		if (process.env.FIRSTCUT_SCREENSHOTS === "1")
			await page.screenshot({
				path: `.tools/plans-${width}.png`,
				fullPage: true,
			});
	}
	await page.goto(base);
	await link("View plans").waitFor();
	const summary = page.getByRole("region", { name: "Memberships" });
	assert.equal(await summary.locator("article").count(), 3);
	assert.equal(await summary.locator("button").count(), 0);
	assert.equal(await summary.locator("a").getAttribute("href"), "#plans");
	for (const width of [320, 390, 1280]) await inspect(width);
	assert.equal(posts, 0);
	if (process.env.FIRSTCUT_SCREENSHOTS === "1")
		await page.screenshot({
			path: "evidence/visitor-home.png",
			fullPage: true,
		});
	await link("View plans").click();
	await link("Choose Starter").waitFor();
	await link("Choose Pro").waitFor();
	const crown = page.locator(".pro-plan .pro-crown img");
	assert.equal(await crown.getAttribute("src"), "/vodloot.svg");
	await crown.evaluate((img) => img.decode());
	assert.ok(await crown.isVisible());
	assert.match(await page.locator(".pro-plan").innerText(), /Intel Lite/);
	await inspect(390);
	assert.equal(
		await page.locator(".plan-comparison h2").first().innerText(),
		"Pro",
	);
	assert.ok((await crown.boundingBox()).y < page.viewportSize().height);
	await link("Choose Starter").click();
	const email = "plans@example.invalid",
		password = "New plans fixture password!";
	async function auth(register) {
		await page.getByLabel("Email", { exact: true }).fill(email);
		await page.getByLabel("Password", { exact: true }).fill(password);
		if (register)
			await page
				.getByLabel("Invitation code")
				.fill(operator.issueCode("invite", email));
		await button(register ? "Create account" : "Sign in").click();
		await button("Continue to Stripe").waitFor();
		assert.equal(new URL(page.url()).hash, "#plans");
		assert.equal(posts, 0);
	}
	await auth(true);
	await page.getByText("Which card can I use for testing?").click();
	await page.getByText("4242 4242 4242 4242").waitFor();
	await inspect(320);
	await inspect(1280);
	await link("Back to Radar").click();
	await button("Import recording").click();
	const file = page.locator("#recording-file");
	await file.setInputFiles({
		name: "selection.wav",
		mimeType: "audio/wav",
		buffer: Buffer.from("fixture"),
	});
	const [extra] = await Promise.all([
		ctx.waitForEvent("page"),
		button("Upgrade for 90-minute recordings").click(),
	]);
	await extra.getByRole("button", { name: "Continue to Stripe" }).waitFor();
	await extra.close();
	assert.equal(await file.evaluate((el) => el.files[0].name), "selection.wav");
	await file.setInputFiles([]);
	await button("Upgrade for 90-minute recordings").click();
	await button("Continue to Stripe").waitFor();
	assert.equal(await page.locator("dialog[open]").count(), 0);
	await link("Settings").click();
	await link("Compare plans").click();
	await button("Continue to Stripe").waitFor();
	await link("Settings").click();
	await button("Sign out").click();
	await link("View plans").click();
	await link("Sign in to choose a plan").click();
	await auth(false);
	await page.goto(`${base}/#plans/return`);
	await button("Continue to Stripe").waitFor();
	assert.equal(await link("Manage subscription").count(), 0);
	assert.equal(posts, 0);
	await button("Continue to Stripe").press("Enter");
	await page.getByText("Navigation intercepted").waitFor();
	assert.equal(navigations.length, 1);
	assert.equal(posts, 1);
	await page.goto(`${base}/#plans/cancel`);
	await page.getByText(/Checkout closed/).waitFor();
	await button("Resume Stripe checkout").click();
	await page.getByText("Navigation intercepted").waitFor();
	assert.equal(navigations.length, 2);
	assert.ok(navigations[0] === navigations[1]);
	assert.equal(posts, 2);
	if (!client) {
		assert.equal(creations, 1);
		await page.goto(`${base}/#plans/cancel`);
		await button("Change plan").click();
		await button("Back").click();
		assert.equal(state, "pending");
		await button("Change plan").press("Enter");
		await button("Close checkout").press("Enter");
		await button("Get Pro with Stripe").waitFor();
		assert.equal(state, "expired");
		state = "pending";
		await button("Continue to Stripe").click();
		await page.getByText("Navigation intercepted").waitFor();
		assert.equal(creations, 2);
		console.log(
			"PASS closed pending Starter checkout after confirmation and restored both choices",
		);
		state = "active";
		await page.goto(`${base}/#plans/return`);
		await page.getByText(/Starter is active/).waitFor();
		await link("Manage subscription").waitFor();
		await link("Manage subscription").click();
		await button("Cancel subscription").waitFor();
		await link("My plan").waitFor();
		console.log(
			"PASS simulated confirmed return, Starter controls and duplicate checkout prevention",
		);
		await button("Sign out").click();
		await link("View plans").click();
		await link("Choose Pro").click();
		const proEmail = "plans-pro@example.invalid";
		await page.getByLabel("Email", { exact: true }).fill(proEmail);
		await page.getByLabel("Password", { exact: true }).fill(password);
		await page
			.getByLabel("Invitation code")
			.fill(operator.issueCode("invite", proEmail));
		await button("Create account").click();
		await button("Get Pro with Stripe").waitFor();
		assert.equal(new URL(page.url()).hash, "#plans/pro");
		assert.equal(posts, 3);
		await inspect(320);
		await inspect(1280);
		state = "pending";
		await button("Get Pro with Stripe").press("Enter");
		await page.getByText("Navigation intercepted").waitFor();
		assert.ok(navigations.at(-1).endsWith(`${id}Pro`));
		await page.goto(`${base}/#plans/cancel`);
		await page.getByText(/Checkout closed/).waitFor();
		assert.equal(await button("Continue to Stripe").count(), 0);
		await button("Resume Stripe checkout").click();
		await page.getByText("Navigation intercepted").waitFor();
		assert.equal(navigations.length, 5);
		assert.equal(navigations[3], navigations[4]);
		assert.equal(creations, 3);
		state = "active";
		await page.goto(`${base}/#plans/return`);
		await page.getByText(/Pro is active/).waitFor();
		await link("Manage subscription").click();
		await button("Cancel subscription").waitFor();
		await page
			.locator("#billing-content")
			.getByText(/1200 transcription minutes.*Intel Lite/)
			.waitFor();
		console.log(
			"PASS Pro intent after sign-up, correct pending and active tier, checkout resume and plan management",
		);
	}
	assert.deepEqual(errors, []);
	console.log(
		"PASS signup and login return to plans, keyboard checkout, cancel and resume, 320/390/1280 px accessibility. Stripe destination intercepted.",
		client ? "Connected test session." : "Fixture provider.",
	);
} finally {
	try {
		if (client && ownedSession) {
			const checkout = client.stripe.checkout.sessions;
			const item = await checkout.retrieve(ownedSession.id);
			assert.ok(
				item.livemode === false &&
					item.id === ownedSession.id &&
					item.status === "open" &&
					item.client_reference_id === ownedSession.owner &&
					item.metadata?.attempt === ownedSession.attempt,
			);
			assert.equal((await checkout.expire(item.id)).status, "expired");
			console.log("PASS owned unpaid Stripe test checkout expired");
		}
	} finally {
		await browser?.close();
		operator?.close();
		await server?.close();
		await rm(root, { recursive: true, force: true });
	}
}
