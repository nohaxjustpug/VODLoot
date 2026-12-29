import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { chromium } from "playwright-core";

// The account client and all network responses are local fixtures.
const output = await build({
	write: false,
	outdir: "memory",
	bundle: true,
	format: "iife",
	loader: { ".svg": "dataurl" },
	external: ["/vodloot.svg"],
	stdin: {
		contents: `
			import "./style.css";
			import "./src/controls.css";
			import "./src/owner-panel.css";
			import { mountInbox } from "./src/owner-inbox.ts";
			window.mount = () => {
				const wipe = kind => {
					window.action = kind;
					window.inbox.destroy();
				};
				window.inbox = mountInbox(
					document.querySelector("hr"),
					() => wipe("lock"),
					() => wipe("denied"),
					address => window.invite = address,
				);
			};
			window.mount();`,
		resolveDir: process.cwd(),
	},
	plugins: [
		{
			name: "private-test",
			setup(b) {
				b.onLoad({ filter: /account-client\.ts$/ }, () => ({
					contents: `
						export const account = { owner: true, id: "synthetic-owner" };
						export const accountHeaders = () => ({"x-firstcut-account":account.id});
						export const checkAccountResponse = () => {};`,
				}));
			},
		},
	],
});
const js = output.outputFiles.find((item) => item.path.endsWith(".js")).text;
const css = output.outputFiles.find((item) => item.path.endsWith(".css")).text;
const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
try {
	const page = await browser.newPage({
		viewport: { width: 320, height: 760 },
		reducedMotion: "reduce",
		timezoneId: "America/New_York",
		locale: "en-US",
	});
	page.setDefaultTimeout(6000);
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const now = Date.now();
	const long = `${"creator".repeat(8)}@${"video".repeat(10)}.example.invalid`;
	const data = {
		emailEnabled: false,
		requests: Array.from({ length: 10 }, (_, i) => ({
			id: String(i),
			version: 1,
			createdAt: now - i * 86400000,
			focus: "Podcasts & interviews",
			platform: "mac",
			system: "apple-silicon",
			sentAt: null,
			followedUp: false,
			notes: "",
			email: i === 0 ? long : `tester${i}@example.invalid`,
			review: "new",
			program: "testers",
			consent: true,
		})),
		lastReceived: now,
	};
	Object.assign(data.requests[1], {
		review: "approved",
		program: "affiliates",
		focus: "TikTok",
	});
	Object.assign(data.requests[2], { consent: false });
	Object.assign(data.requests[3], {
		platform: "windows",
		system: "11-x64",
		review: "do-not-contact",
		sentAt: now,
	});
	const posts = [];
	let nextStatus = 0;
	let outcome = "sent";
	let waitForSend;
	await page.route("**/*", async (route) => {
		const req = route.request(),
			url = new URL(req.url());
		if (url.hostname !== "owner.example.invalid") return route.abort();
		if (req.resourceType() === "document")
			return route.fulfill({
				contentType: "text/html",
				body:
					'<!doctype html><html lang="en"><head><title>Owner</title><style>' +
					css +
					'</style></head><body><main id="owner-panel" style="margin: 12px"><h1>Owner</h1><hr></main><script>' +
					js +
					"</script></body></html>",
			});
		if (url.pathname !== "/api/account/owner/requests") return route.abort();
		assert.equal(req.headers()["x-firstcut-account"], "synthetic-owner");
		if (nextStatus) {
			const status = nextStatus;
			nextStatus = 0;
			return route.fulfill({ status, json: {} });
		}
		if (req.method() === "POST") {
			const body = req.postDataJSON();
			posts.push(body);
			const index = data.requests.findIndex((d) => d.id === body.id);
			assert.equal(body.version, data.requests[index].version);
			if (body.remove) data.requests.splice(index, 1);
			else {
				const { invite, ...edits } = body;
				Object.assign(data.requests[index], edits, {
					version: body.version + 1,
				});
				if (invite) {
					assert.equal(data.emailEnabled, true);
					assert.equal(data.requests[index].consent, true);
					assert.equal(body.review, "approved");
					assert.equal(body.sentAt, null);
					assert.equal("email" in body, false);
					if (waitForSend) await waitForSend;
					Object.assign(data.requests[index], {
						delivery: outcome,
						sentAt: outcome === "sent" ? Date.now() : null,
						access: outcome === "sent" ? "pending" : null,
					});
				}
			}
		}
		return route.fulfill({ json: data });
	});
	await page.goto("https://owner.example.invalid/#owner");
	const row = page.locator(".oi-row");
	const byName = (name) => page.getByRole("button", { name, exact: true });
	const action = async (name) => await byName(name).click();
	const review = page.getByRole("combobox", { name: "Review", exact: true });
	const notes = page.getByLabel("Private notes");
	const checkLayout = async (width) => {
		await page.setViewportSize({ width, height: 940 });
		assert.equal(
			await page.evaluate(() => document.documentElement.scrollWidth),
			width,
		);
		const clipped = await page
			.locator(".owner-inbox :is(button,select,textarea,input):visible")
			.evaluateAll((nodes) =>
				nodes
					.filter(
						(el) =>
							el.scrollWidth > el.clientWidth + 1 && el.tagName !== "TEXTAREA",
					)
					.map(
						(el) =>
							el.tagName +
							"/" +
							(el.className || el.type) +
							" " +
							el.scrollWidth +
							"/" +
							el.clientWidth,
					),
			);
		assert.deepEqual(clipped, []);
	};
	await row.first().waitFor();
	assert.equal(await row.count(), 8);
	await action("Next");
	assert.equal(await row.count(), 2);
	await action("Previous");
	await row.first().focus();
	await page.keyboard.press("Enter");
	await review.selectOption("approved");
	await notes.fill('<img src=x onerror="throw Error()">');
	assert.equal(await byName("Open tester access").isVisible(), false);
	assert.equal(await byName("Refresh").isDisabled(), true);
	await page.getByLabel("Link sent").check();
	await page.getByLabel("Followed up").check();
	assert.ok(await page.getByLabel("Date sent").inputValue());
	for (const width of [320, 390, 461, 470, 545, 675, 768, 860, 1120])
		await checkLayout(width);
	await action("Save changes");
	await byName("Open tester access").waitFor();
	assert.equal(posts.length, 1);
	assert.equal(posts[0].review, "approved");
	assert.ok(posts[0].sentAt <= Date.now());
	assert.equal(posts[0].followedUp, true);
	assert.equal("invite" in posts[0], false);
	assert.equal(await page.locator("img").count(), 0);
	await action("Open tester access");
	assert.equal(await page.evaluate(() => window.invite), long);
	await page.addScriptTag({
		path: createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
	});
	const violations = await page.evaluate(async () =>
		(await axe.run(document.querySelector(".owner-inbox"))).violations.map(
			(v) => [v.id, v.nodes.map((n) => n.target)],
		),
	);
	assert.deepEqual(violations, []);

	await page.getByLabel("Date sent").fill("2025-08-27");
	await notes.fill("draft retained");
	nextStatus = 409;
	await action("Save changes");
	await page.getByText(/changed elsewhere/).waitFor();
	assert.equal(await notes.inputValue(), "draft retained");
	await action("Discard changes");
	assert.notEqual(await notes.inputValue(), "draft retained");
	await page.getByLabel("Program").selectOption("affiliates");
	assert.equal(await row.count(), 1);
	await row.first().click();
	assert.equal(await byName("Open tester access").isVisible(), false);
	await page.getByLabel("Program").selectOption("testers");
	await page.getByLabel("Review status").selectOption("new");
	await page.getByRole("searchbox").fill("TESTER2");
	assert.equal(await row.count(), 1);
	await row.first().click();
	assert.equal(await page.getByLabel("Link sent").isDisabled(), true);
	assert.equal(
		await review
			.locator("option[value=approved]")
			.evaluate((option) => option.disabled),
		true,
	);
	await action("Remove request");
	await action("Cancel");
	await action("Remove request");
	await action("Confirm removal");
	await page.getByText("Request removed.").waitFor();
	assert.deepEqual(posts[1], { id: "2", version: 1, remove: true });
	await page.getByRole("searchbox").clear();
	await page.getByLabel("Review status").selectOption("do-not-contact");
	await row.first().click();
	assert.equal(await page.getByLabel("Link sent").isDisabled(), true);
	nextStatus = 428;
	await action("Refresh");
	await page.waitForFunction(() => window.action === "lock");
	assert.equal(await page.locator(".owner-inbox").count(), 0);
	nextStatus = 404;
	await page.evaluate(() => window.mount());
	await page.waitForFunction(() => window.action === "denied");
	assert.equal(await page.locator(".owner-inbox").count(), 0);
	nextStatus = 429;
	await page.evaluate(() => window.mount());
	await page.getByText(/Too many requests/).waitFor();
	await action("Refresh");
	await row.first().waitFor();
	// A configured sender turns the deliberate approval into a single send.
	data.emailEnabled = true;
	const testerRow = (id) =>
		row.filter({ hasText: `tester${id}@example.invalid` });
	const find = (id) => data.requests.find((d) => d.id === String(id));
	const refresh = async () => {
		await action("Refresh");
		await page.locator(".oi-list:not([inert])").waitFor();
	};
	const approve = "Approve & email invite";
	const email = "Email invite";
	Object.assign(find(0), {
		review: "waitlist",
		sentAt: null,
		followedUp: false,
	});
	Object.assign(find(4), { review: "approved" });
	await refresh();
	await row.first().click();
	await review.selectOption("approved");
	await notes.fill("Use the assigned email only");
	assert.ok(await byName(approve).isEnabled());
	assert.ok(await byName("Save changes").isHidden());
	assert.ok(await page.getByLabel("Link sent").isDisabled());
	assert.ok(await page.getByLabel("Followed up").isDisabled());
	const guide = page.locator("#oi-invite-guide");
	assert.ok((await guide.innerText()).includes(long));
	assert.match(await guide.innerText(), /24 hours/);
	await page.locator(".oi-editor").evaluate((form) => form.requestSubmit());
	assert.equal(posts.length, 2);
	for (const width of [320, 390, 768, 1120]) await checkLayout(width);
	let release;
	waitForSend = new Promise((resolve) => {
		release = resolve;
	});
	await byName(approve).evaluate((button) => {
		button.click();
		button.click();
	});
	await page.getByText("Sending invitation…").waitFor();
	assert.ok(
		await page
			.locator(".oi-list[inert]")
			.getByText("Sending…", { exact: true })
			.isDisabled(),
	);
	release();
	waitForSend = undefined;
	await page.getByText(/Invite accepted for sending/).waitFor();
	assert.equal(posts.length, 3);
	assert.deepEqual(posts[2], {
		id: "0",
		version: 2,
		review: "approved",
		invite: true,
		sentAt: null,
		followedUp: false,
		notes: "Use the assigned email only",
	});
	assert.ok(await page.getByLabel("Link sent").isChecked());
	assert.ok(await page.getByLabel("Link sent").isDisabled());
	assert.ok(await page.getByLabel("Date sent").inputValue());
	assert.ok(await byName(email).isHidden());
	await notes.fill("A note after sending");
	await action("Save changes");
	await page.getByText("Changes saved.").waitFor();
	assert.ok(!("invite" in posts.at(-1)));
	await testerRow(4).click();
	assert.ok(await byName(email).isVisible());
	await notes.fill("Already approved");
	assert.ok(await byName(email).isHidden());
	await action("Save changes");
	await byName(email).waitFor();
	assert.ok(!("invite" in posts.at(-1)));
	outcome = "failed";
	await action(email);
	await page.getByText(/Invitation email failed/).waitFor();
	assert.equal(await page.getByLabel("Link sent").isChecked(), false);
	assert.ok(await byName(email).isEnabled());
	outcome = "unknown";
	await action(email);
	await page
		.getByText(/Email status unknown/)
		.first()
		.waitFor();
	assert.ok(await byName(email).isHidden());
	assert.ok(await byName("Open tester access").isHidden());
	assert.ok(await page.getByLabel("Link sent").isDisabled());
	for (const [i, access] of ["active", "pending", "expired"].entries()) {
		Object.assign(find(i + 5), { access, review: "approved" });
	}
	Object.assign(find(8), { review: "approved", delivery: "sending" });
	await refresh();
	for (const id of [1, 3, 4, 5, 6, 7, 8]) {
		await testerRow(id).click();
		assert.ok(await byName(approve).isHidden());
		assert.ok(await byName(email).isHidden());
	}
	assert.ok(await review.isDisabled());
	await action("Next");
	await testerRow(9).click();
	await review.selectOption("approved");
	nextStatus = 409;
	await action(approve);
	await page.getByText(/changed elsewhere/).waitFor();
	assert.ok(await byName("Refresh required").isDisabled());
	await action("Discard changes");
	await refresh();
	await testerRow(9).click();
	await review.selectOption("approved");
	nextStatus = 503;
	await action(approve);
	await page.getByText(/Couldn’t confirm the invitation/).waitFor();
	assert.ok(await byName("Refresh required").isDisabled());
	await action("Discard changes");
	data.emailReady = false;
	await refresh();
	await testerRow(9).click();
	await review.selectOption("approved");
	assert.ok(await byName(approve).isDisabled());
	assert.match(await guide.innerText(), /Invitations are paused/);
	await page.locator(".oi-editor").evaluate((form) => form.requestSubmit());
	assert.equal(posts.filter((body) => body.invite).length, 3);
	await page.evaluate(() => window.inbox.destroy());
	assert.deepEqual(errors, []);
	console.log(
		"PASS manual links, filters, consent, dates, stale review, removal, 428 and 404 teardown, keyboard, axe, nine widths, email approval, accepted send, rejected send, uncertain delivery, double clicks and retry limits",
	);
} finally {
	await browser.close();
}
