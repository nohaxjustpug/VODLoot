// Called by the disposable hosted suite. A local Netlify stand-in signs the
// actual marketing form post. Only the final outbound email transport is faked.
import assert from "node:assert/strict";
import { createHmac, createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { createAdmin, privateOwner } from "../deploy/admin-gateway.ts";
import { openForms } from "../deploy/admin-forms.ts";
import { openPasskeys } from "../deploy/admin-passkeys.ts";
import { invitationMessage } from "../deploy/invite-message.ts";
import { startOwnerHost } from "../deploy/owner-host.ts";
import { programPage } from "../marketing/programs.ts";
import { testTls } from "./test-tls.mjs";

const domain = "admin.vodloot.com";
const email = "hosted-journey@example.invalid";
const hex = () => randomBytes(32).toString("hex");

async function apply(browser) {
	const context = await browser.newContext({ serviceWorkers: "block" });
	try {
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		const { body } = programPage("testers", "support@example.invalid");
		// As in a static deploy, the provider inserts one hidden identifier.
		const markup = body.replace(
			/(<form\b[^>]*>)/,
			'$1<input type="hidden" name="form-name" value="testers">',
		);
		const script = readFileSync("marketing/interest.js", "utf8");
		const origin = "https://forms.example.invalid";
		let data;
		await context.route("**/*", (route) => {
			const req = route.request();
			if (req.url() === `${origin}/testers` && req.method() === "GET")
				return route.fulfill({
					contentType: "text/html; charset=utf-8",
					body: `${markup}<script src="/interest.js"></script>`,
				});
			if (req.url() === `${origin}/interest.js` && req.method() === "GET")
				return route.fulfill({
					contentType: "text/javascript; charset=utf-8",
					body: script,
				});
			if (req.url() === `${origin}/` && req.method() === "POST" && !data) {
				data = Object.fromEntries(new URLSearchParams(req.postData()));
				return route.fulfill({ status: 200, body: "OK" });
			}
			return route.abort();
		});
		await page.goto(`${origin}/testers#windows`);
		await page.locator("#email").fill(email);
		await page.locator("#focus").selectOption({ label: "Gaming & streams" });
		await page.locator("[name=windows]").check();
		await page.locator("[name=consent]").check();
		await page.getByRole("button", { name: "Request an invite" }).click();
		await page
			.getByRole("status")
			.filter({ hasText: "Request sent" })
			.waitFor();
		assert.equal(data["form-name"], "testers");
		assert.equal(data.email, email);
		assert.equal(data.platform, "windows");
		return JSON.stringify({
			form_id: "6b31d7d1d8797993a89a9e03",
			form_name: data["form-name"],
			id: "hosted-journey",
			created_at: new Date().toISOString(),
			site_url: "https://vodloot.com",
			data,
		});
	} finally {
		await context.close();
	}
}

async function notify(body, secret, ca, port) {
	const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
	const jwt =
		encode({ alg: "HS256", typ: "JWT" }) +
		"." +
		encode({
			iss: "netlify",
			sha256: createHash("sha256").update(body).digest("hex"),
		});
	const proof = createHmac("sha256", secret).update(jwt).digest("base64url");
	const call = request({
		hostname: "127.0.0.1",
		port,
		servername: "localhost",
		ca,
		agent: false,
		method: "POST",
		path: "/hooks/netlify",
		signal: AbortSignal.timeout(5000),
		headers: {
			host: domain,
			"content-type": "application/json",
			"x-webhook-signature": `${jwt}.${proof}`,
		},
	});
	const result = once(call, "response");
	call.end(body);
	const [reply] = await result;
	reply.resume();
	assert.equal(reply.statusCode, 200);
}

export async function receiveInvitation({
	root,
	cert,
	owner,
	password,
	issuerPort,
}) {
	// Reject any attempt to point the rehearsal at an existing workspace.
	assert.equal(
		process.env.FIRSTCUT_ACCOUNT_DIR,
		join(root, "browser-accounts"),
	);
	assert.equal(owner, "founder@example.invalid");
	const ca = readFileSync(cert);
	const tls = testTls(root);
	const bootstrap = { secret: hex(), expiresAt: Date.now() + 300000 };
	const secret = hex();
	const mail = [];
	let panel, keys, forms, server, browser;
	try {
		panel = await startOwnerHost(0, async () => true, issuerPort);
		keys = openPasskeys(join(root, "passkeys.db"), bootstrap);
		forms = openForms(join(root, "requests.db"), secret);
		const handler = createAdmin({
			forms,
			keys,
			assets: resolve(".tools/admin-dist"),
			call: privateOwner(ca, panel.httpServer.address().port),
			async sendInvite({ email, link, expiresAt }) {
				mail.push({ email, expiresAt, ...invitationMessage(link, expiresAt) });
				return "sent";
			},
		});
		server = createServer(
			{ cert: ca, key: readFileSync(tls.key) },
			(req, res) => {
				req.headers["x-vodloot-peer"] = "127.0.0.1";
				handler(req, res);
			},
		);
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const { port } = server.address();
		browser = await chromium.launch({
			...(process.env.CHROME_PATH
				? { executablePath: process.env.CHROME_PATH }
				: { channel: "chrome" }),
			args: [
				"--no-proxy-server",
				"--disable-background-networking",
				`--host-resolver-rules=MAP ${domain} 127.0.0.1:${port}, MAP * ~NOTFOUND`,
				`--ignore-certificate-errors-spki-list=${tls.pin}`,
			],
		});
		const submission = await apply(browser);
		await notify(submission, secret, ca, port);
		const first = forms.list().requests[0];
		assert.equal(first.review, "new");
		assert.equal(first.system, "11-x64");
		assert.equal(first.consent, true);
		assert.equal(first.sentAt, null);
		assert.equal(mail.length, 0);
		const page = await browser.newPage({
			viewport: { width: 390, height: 844 },
		});
		page.setDefaultTimeout(12000);
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("WebAuthn.enable");
		await cdp.send("WebAuthn.addVirtualAuthenticator", {
			options: {
				protocol: "ctap2",
				transport: "internal",
				hasResidentKey: true,
				hasUserVerification: true,
				isUserVerified: true,
				automaticPresenceSimulation: true,
			},
		});
		const visit = await page.goto(`https://${domain}/`);
		assert.equal((await visit.serverAddr()).ipAddress, "127.0.0.1");
		await page.getByText("First time here?", { exact: true }).click();
		await page.locator("#code").fill(bootstrap.secret);
		await page.locator("#enroll").click();
		await page.locator("#passkey").click();
		await page.locator("#email").fill(owner);
		await page.locator("#password").fill(password);
		await page.locator("#login").click();
		const inbox = page.locator(".owner-inbox");
		await inbox.locator(".oi-row").filter({ hasText: email }).click();
		await inbox
			.getByRole("combobox", { name: "Review", exact: true })
			.selectOption("approved");
		assert.equal(mail.length, 0);
		const started = Date.now();
		const [response] = await Promise.all([
			page.waitForResponse(
				(r) =>
					r.url() === `https://${domain}/api/account/owner/requests` &&
					r.request().method() === "POST",
			),
			inbox
				.getByRole("button", { name: "Approve & email invite", exact: true })
				.click(),
		]);
		assert.equal(response.status(), 200);
		const raw = await response.text();
		const {
			requests: [row],
		} = JSON.parse(raw);
		assert.equal(row.review, "approved");
		assert.equal(row.delivery, "sent");
		assert.ok(row.sentAt >= started && row.sentAt <= Date.now());
		assert.equal(mail.length, 1);
		const message = mail[0];
		assert.equal(message.email, email);
		const day = 24 * 60 * 60 * 1000;
		assert.ok(
			message.expiresAt >= started + day &&
				message.expiresAt <= Date.now() + day,
		);
		assert.ok(message.text.includes("24 hours"));
		// Extract exactly what a recipient receives. Never read a token from the
		// issuer database, owner response, browser storage or a diagnostic log.
		const invitation = message.html.match(
			/href="https:\/\/app\.vodloot\.com\/#tester\/([a-zA-Z0-9_-]{43})"/,
		)?.[1];
		assert.ok(
			invitation &&
				message.text.includes(`https://app.vodloot.com/#tester/${invitation}`),
		);
		assert.ok(!raw.includes(invitation));
		await inbox.locator(".oi-row").filter({ hasText: "Sent " }).waitFor();
		assert.ok(await inbox.getByLabel("Link sent").isChecked());
		assert.ok(!(await page.content()).includes(invitation));
		const saved = forms.list().requests;
		await notify(submission, secret, ca, port);
		assert.deepEqual(forms.list().requests, saved);
		assert.equal(mail.length, 1);
		await page.locator("#logout").click();
		await page.locator("#passkey").waitFor();
		console.log(
			"PASS local tester form, simulated signed notification, owner passkey and approval, one captured 24-hour email, sent date and duplicate preservation.",
		);
		// The recipient's successful upload should also reach the owner's report.
		async function verifyFeedback(worked) {
			const call = privateOwner(ca, issuerPort);
			const auth = await call(
				"/api/account/login",
				"POST",
				Buffer.from(JSON.stringify({ email: owner, password })),
				"",
				"",
			);
			assert.equal(auth.status, 200);
			assert.ok(auth.cookie && auth.data.account?.owner);
			const { id } = auth.data.account;
			try {
				const response = await call(
					"/api/account/owner",
					"GET",
					Buffer.alloc(0),
					auth.cookie,
					id,
				);
				assert.equal(response.status, 200);
				const { feedback } = response.data.report.analytics;
				assert.equal(feedback.total, 1);
				assert.equal(feedback.yes, 1);
				assert.ok(
					feedback.recent.some(
						(item) => item.tester === true && item.worked === worked,
					),
				);
				console.log(
					"PASS the private owner report shows the linked tester’s submitted review.",
				);
			} finally {
				const logout = await call(
					"/api/account/logout",
					"POST",
					Buffer.from("{}"),
					auth.cookie,
					id,
				);
				assert.equal(logout.status, 200);
			}
		}
		return { email, invitation, verifyFeedback };
	} finally {
		await browser?.close();
		if (server?.listening) {
			server.closeAllConnections();
			await new Promise((done) => server.close(done));
		}
		forms?.close();
		keys?.close();
		await panel?.close();
	}
}
