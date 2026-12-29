import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
	createHash,
	generateKeyPairSync,
	randomBytes,
	sign,
	X509Certificate,
} from "node:crypto";
import { once } from "node:events";
import {
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { request } from "node:https";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { verifyLicense } from "../desktop/license-client.mjs";
import { createAccounts } from "../server/accounts.ts";
import { testTls } from "../tests/test-tls.mjs";
import { startHosted, validateManifest, verifyRunningBeta } from "./hosted.ts";

process.umask(0o077);
const root = realpathSync(mkdtempSync(join(tmpdir(), "vl-web-test-")));
const caddy = resolve(process.env.CADDY_BINARY || ".tools/windows/caddy");
const domain = "app.vodloot.com";
const endpoint = `https://${domain}`;
const owner = "founder@example.invalid",
	tester = "tester@example.invalid",
	password = randomBytes(22).toString("hex");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const { cert, key } = testTls(root);
const leaf = join(root, "app.crt"),
	secret = join(root, "app.key");
const name = "VODLoot-0.2.0-x64.exe";
const bytes = Buffer.from("VODLoot synthetic licensed installer fixture");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ format: "pem", type: "spki" });
let proxy, web, op, port;
async function privateOwnerPairing(access) {
	// The release app uses the public device API. Only the private browser
	// session can approve its code for the designated owner.
	const token = randomBytes(32).toString("hex");
	const devices = "/api/account/devices";
	const refresh = "/api/account/device/refresh";
	const { code } = JSON.parse(
		await call("/api/account/device/start", 200, { token }),
	);
	const approve = { action: "approve", code };
	await call(devices, 401, approve, access);
	await call(refresh, 409, { token });
	const linked = JSON.parse(await call(devices, 200, approve, access, "admin"));
	assert.equal(linked.devices.length, 1);
	assert.equal(linked.devices[0].id, sha(token));
	const { license } = JSON.parse(await call(refresh, 200, { token }));
	const claims = verifyLicense(license, publicKey, token);
	assert.equal(claims?.source, "owner");
	assert.equal(claims.plan, "pro");
	assert.equal(claims.account, access["x-firstcut-account"]);
	await call("/api/account/owner", 404, null, access);
	await call("/api/account/owner", 404, null, access, "direct");
	await call("/api/account/owner", 200, null, access, "admin");
	const revoke = { action: "revoke", id: linked.devices[0].id };
	await call(devices, 401, revoke, access);
	const unlinked = JSON.parse(
		await call(devices, 200, revoke, access, "admin"),
	);
	assert.deepEqual(unlinked.devices, []);
	await call(refresh, 403, { token });
	console.log(
		"PASS public device request, private owner approval, signed owner Pro, dashboard isolation and revoked renewal.",
	);
}
async function privateChrome(invitation, paired) {
	const { chromium } = await import("playwright-core");
	// Resolve only this hostname to the temporary loopback gateway. Bind trust
	// to the one test certificate. No public DNS or certificate requests.
	const pin = createHash("sha256")
		.update(
			new X509Certificate(readFileSync(leaf)).publicKey.export({
				type: "spki",
				format: "der",
			}),
		)
		.digest("base64");
	const browser = await chromium.launch({
		...(process.env.CHROME_PATH
			? { executablePath: process.env.CHROME_PATH }
			: { channel: "chrome" }),
		args: [
			"--no-proxy-server",
			"--disable-background-networking",
			`--host-resolver-rules=MAP ${domain} 127.0.0.1:${port}, MAP * ~NOTFOUND`,
			`--ignore-certificate-errors-spki-list=${pin}`,
		],
	});
	try {
		if (paired) {
			const { testTesterJourney } = await import("./test-tester-journey.mjs");
			const { receiveInvitation } = await import("../tests/invite-journey.mjs");
			const applicant = await receiveInvitation({
				root,
				cert,
				owner,
				password,
				issuerPort: web.admin.address().port,
			});
			return await testTesterJourney({
				...applicant,
				browser,
				endpoint,
				operator: op,
				call,
				publicKey,
				...paired,
			});
		}
		const token = randomBytes(32).toString("hex");
		const { code } = JSON.parse(
			await call("/api/account/device/start", 200, { token }),
		);
		const link = `/#desktop/link/${code}`;
		for (const path of [
			"/",
			"/#desktop/register",
			`/#tester/${invitation}`,
			link,
		]) {
			// Fresh sessions each time. Seeing the login form alone does not
			// prove the button signs in on this particular route.
			const compact = path === "/" || path.startsWith("/#tester/");
			const context = await browser.newContext({
				serviceWorkers: "block",
				...(compact
					? {
							viewport: { width: 375, height: 812 },
							isMobile: true,
							hasTouch: true,
						}
					: {}),
			});
			const page = await context.newPage();
			const violations = [];
			const posts = [];
			let allowApproval = false;
			await context.route("**/*", (route) => {
				const r = route.request();
				const url = new URL(r.url());
				if (r.method() === "POST") posts.push(url.pathname);
				if (
					url.origin !== endpoint ||
					(r.method() !== "GET" &&
						!(
							r.method() === "POST" &&
							(url.pathname === "/api/account/login" ||
								(allowApproval && url.pathname === "/api/account/devices"))
						))
				) {
					violations.push(r.method());
					return route.abort();
				}
				return route.continue();
			});
			page.setDefaultTimeout(9000);
			const response = await page.goto(endpoint + path);
			assert.equal((await response.serverAddr()).ipAddress, "127.0.0.1");
			await page
				.getByRole("heading", { name: "Sign in", exact: true })
				.waitFor();
			assert.equal(
				await page.getByRole("button", { name: "Create account" }).count(),
				0,
			);
			assert.equal(
				await page.locator("a[download], a[href='#owner']").count(),
				0,
			);
			if (path === link) {
				await page.getByText(/check the code from the app/).waitFor();
				assert.equal(new URL(page.url()).hash, "#desktop");
			}
			if (path.startsWith("/#tester/"))
				assert(!page.url().includes(invitation));
			if (compact) {
				assert(
					await page.evaluate(
						() =>
							document.documentElement.scrollWidth <=
							document.documentElement.clientWidth,
					),
					"Hosted sign-in must fit a phone viewport.",
				);
			}
			await page.getByLabel("Email", { exact: true }).fill(tester);
			await page.getByLabel("Password", { exact: true }).fill(password);
			const submit = page.getByRole("button", { name: "Sign in", exact: true });
			if (compact) await submit.tap();
			else await submit.click();
			if (path === link) {
				await page.locator("#lic-match").waitFor();
				await page.getByRole("button", { name: "Cancel", exact: true }).click();
			}
			await page.getByLabel("Link code").waitFor();
			assert.deepEqual(posts, ["/api/account/login"]);
			assert.equal(
				await page
					.locator("a[download],a[href='#owner'],[data-billing]")
					.count(),
				0,
			);
			if (path === link) {
				await call("/api/account/device/refresh", 409, { token });
				await page.goto(endpoint + link);
				await page.locator("#lic-match").waitFor();
				assert.equal(
					(await page.locator("#lic-match").innerText()).replaceAll("-", ""),
					code,
				);
				assert.equal(new URL(page.url()).hash, "#desktop");
				allowApproval = true;
				await page.getByRole("button", { name: "Approve this device" }).click();
				await page.getByRole("heading", { name: "Device linked" }).waitFor();
				assert.deepEqual(posts, ["/api/account/login", "/api/account/devices"]);
				const { license } = JSON.parse(
					await call("/api/account/device/refresh", 200, { token }),
				);
				// This fixture's complimentary tester grant ended before the mode switch.
				assert.equal(verifyLicense(license, publicKey, token)?.plan, "trial");
			}
			assert.deepEqual(violations, []);
			await context.close();
		}
		console.log(
			"PASS private Chrome sign-in from root, closed registration, dormant invite and device link. Canceled pairing stayed pending, explicit approval issued a signed Trial license.",
		);
	} finally {
		await browser.close();
	}
}
async function call(
	path,
	status,
	body,
	auth,
	where = "edge",
	extras = {},
	method = body ? "POST" : "GET",
) {
	const admin = where === "admin";
	const authority = admin ? "localhost:44240" : domain;
	const res = await new Promise((yes, no) => {
		const r = request(
			{
				hostname: "127.0.0.1",
				port: admin
					? web.admin.address().port
					: where === "direct"
						? web.httpServer.address().port
						: port,
				servername: where === "edge" ? domain : "localhost",
				ca: readFileSync(where === "edge" ? leaf : cert),
				agent: false,
				signal: AbortSignal.timeout(12000),
				path,
				method,
				headers: {
					host: authority,
					origin: `https://${authority}`,
					"sec-fetch-site": "same-origin",
					"content-type": "application/json",
					...auth,
					...extras,
				},
			},
			yes,
		);
		r.on("error", no);
		r.end(body ? JSON.stringify(body) : undefined);
	});
	let data = "";
	for await (const c of res) data += c;
	assert.equal(res.statusCode, status, `${path} on ${where}`);
	if (where === "edge" && path === "/" && status === 200) {
		assert.equal(res.headers["strict-transport-security"], "max-age=86400");
		assert.equal(res.headers["cross-origin-opener-policy"], "same-origin");
		assert.equal(res.headers["cross-origin-resource-policy"], "same-origin");
		assert.match(res.headers["permissions-policy"], /microphone=\(\)/);
		assert.match(
			res.headers["content-security-policy"],
			/frame-ancestors 'none'/,
		);
		assert.equal(res.headers.server, undefined);
	}
	if (res.headers["set-cookie"] && status === 200) {
		const session = JSON.parse(data);
		return {
			cookie: res.headers["set-cookie"][0].split(";")[0],
			"x-firstcut-account": session.account.id,
		};
	}
	return data;
}
try {
	for (const field of Object.keys(process.env))
		if (/^(?:FIRSTCUT|VODLOOT)_/.test(field)) delete process.env[field];
	const manifest = {
		origin: endpoint,
		name,
		bytes: bytes.length,
		sha256: sha(bytes),
		keyHash: sha(pub),
	};
	validateManifest(manifest, pub);
	for (const change of [
		{ name: `../${name}` },
		{ bytes: -3 },
		{ origin: "http://app.vodloot.com" },
		{ keyHash: "0".repeat(64) },
		{ sha256: "invalid" },
	])
		assert.throws(() => validateManifest({ ...manifest, ...change }, pub));
	const signing = join(root, "signing.pem");
	writeFileSync(signing, privateKey.export({ type: "pkcs8", format: "pem" }));
	writeFileSync(join(root, name), bytes);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: join(root, "accounts"),
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_BILLING: "off",
		VODLOOT_LICENSE_KEY: signing,
		VODLOOT_PRIVATE_ORIGIN: endpoint,
		VODLOOT_WINDOWS_INSTALLER: join(root, name),
		VODLOOT_WINDOWS_SHA256: manifest.sha256,
	});
	const dmg = Buffer.from("VODLoot synthetic Mac disk image");
	const dm = {
		...manifest,
		name: "VODLoot-0.2.0-arm64.dmg",
		bytes: dmg.length,
		sha256: sha(dmg),
	};
	await assert.rejects(
		startHosted(0, 0, "serve-hosted"),
		/release and billing/,
	);
	assert.throws(() => validateManifest(dm, pub));
	assert.throws(() => validateManifest(manifest, pub, "mac"));
	writeFileSync(join(root, dm.name), dmg);
	for (const [info, platform, arch] of [
		[manifest, "windows", "x64"],
		[dm, "mac", "arm64"],
	]) {
		const { name, bytes, sha256 } = info;
		const payload = Buffer.from(
			JSON.stringify({
				aud: "vodloot-desktop-update-v1",
				channel: "beta",
				platform,
				arch,
				version: "0.2.0",
				name,
				bytes,
				sha256,
			}),
		).toString("base64url");
		const signature = sign(null, Buffer.from(payload), privateKey).toString(
			"base64url",
		);
		writeFileSync(
			join(root, name + ".update.json"),
			JSON.stringify({ payload, signature }),
			{ mode: 0o600 },
		);
	}
	process.env.VODLOOT_MAC_INSTALLER = join(root, dm.name);
	process.env.VODLOOT_MAC_SHA256 = dm.sha256;
	await assert.rejects(startHosted(0, 0), /release and billing/);
	web = await startHosted(0, 0, "serve-hosted");
	const current = {
		installer: validateManifest(manifest, pub),
		macInstaller: validateManifest(dm, pub, "mac"),
	};
	const internalPort = web.httpServer.address().port;
	await verifyRunningBeta(current, readFileSync(cert), internalPort);
	await assert.rejects(
		verifyRunningBeta(
			{ ...current, macInstaller: { ...current.macInstaller, bytes: 8 } },
			readFileSync(cert),
			internalPort,
		),
		/approved beta/,
	);
	await assert.rejects(
		verifyRunningBeta(current, readFileSync(cert), web.admin.address().port),
	);
	op = createAccounts(process.env.FIRSTCUT_ACCOUNT_DIR);
	const temp = createServer();
	temp.listen(0, "127.0.0.1");
	await once(temp, "listening");
	port = temp.address().port;
	await new Promise((done) => temp.close(done));
	// Explicit loopback + short-lived fixture certificate. Never invoke ACME.
	writeFileSync(
		join(root, "openssl.cnf"),
		"[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=app.vodloot.com\n[ext]\nsubjectAltName=DNS:app.vodloot.com\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n",
	);
	execFileSync(
		"/usr/bin/openssl",
		[
			"req",
			"-x509",
			"-newkey",
			"rsa:2048",
			"-nodes",
			"-days",
			"1",
			"-sha256",
			"-config",
			join(root, "openssl.cnf"),
			"-keyout",
			secret,
			"-out",
			leaf,
		],
		{ stdio: "ignore" },
	);
	const conf = readFileSync("deploy/Caddyfile", "utf8")
		.replace("admin off", "admin off\n auto_https off")
		.replace(
			"app.vodloot.com {",
			`https://app.vodloot.com:${port} {\n bind 127.0.0.1\n tls "${leaf}" "${secret}"`,
		)
		.replace("127.0.0.1:44241", `127.0.0.1:${web.httpServer.address().port}`)
		.replace("/etc/vodloot/issuer-cert.pem", `"${cert}"`);
	assert(
		conf.includes("bind 127.0.0.1") &&
			conf.includes("auto_https off") &&
			!conf.includes(":44241"),
	);
	writeFileSync(join(root, "Caddyfile"), conf);
	proxy = spawn(caddy, ["run", "--config", join(root, "Caddyfile")], {
		cwd: root,
		env: { HOME: root, PATH: "/usr/bin:/bin" },
		stdio: ["ignore", "ignore", "pipe"],
	});
	let diagnostics = "";
	proxy.stderr.on("data", (data) => {
		diagnostics += data;
	});
	for (let i = 0; ; i++) {
		try {
			await call("/", 200);
			break;
		} catch (err) {
			if (i > 40 || proxy.exitCode !== null || err.code !== "ECONNREFUSED") {
				console.error(diagnostics.slice(-1500));
				throw err;
			}
			await sleep(100);
		}
	}
	const account = "/api/account/";
	await call("/", 405, null, null, "edge", {}, "DELETE");
	const mode = JSON.parse(await call("/api/workspace-mode", 200));
	assert.deepEqual(mode, {
		privateAccounts: true,
		licensing: true,
		installer: { name, bytes: bytes.length, sha256: manifest.sha256 },
		macInstaller: current.macInstaller,
	});
	assert.deepEqual(
		JSON.parse(await call("/api/workspace-mode", 200, null, null, "admin")),
		{ privateAccounts: true, licensing: true },
	);
	await call("/", 403, null, null, "direct", { host: "localhost:44240" });
	await call("/", 403, null, null, "admin", { host: domain });
	await call(`${account}owner`, 404);
	await call("/api/transcribe/queue", 404);
	await call(`${account}projects`, 404);
	await call(`${account}installer`, 403);
	await call(`${account}installer/mac`, 403);
	await call(`${account}login`, 413, { a: "a".repeat(50000) });
	const code = op.issueCode("invite", owner);
	await call(`${account}register`, 403, { email: owner, password, code });
	await call(
		`${account}register`,
		200,
		{ email: owner, password, code },
		null,
		"admin",
	);
	op.designateOwner(owner);
	await call(`${account}login`, 401, { email: owner, password });
	const access = await call(
		`${account}login`,
		200,
		{ email: owner, password },
		null,
		"admin",
	);
	await call(`${account}owner`, 200, null, access, "admin");
	await call(`${account}owner`, 404, null, access);
	await call(`${account}devices`, 401, null, access);
	const grant = await call(`${account}register`, 200, {
		email: tester,
		password,
		code: op.issueCode("tester", tester),
	});
	assert.equal(
		JSON.parse(await call(`${account}devices`, 200, null, grant)).source,
		"tester",
	);
	assert.equal(
		await call(`${account}installer`, 200, null, grant),
		bytes.toString(),
	);
	assert.equal(
		await call(`${account}installer/mac`, 200, null, grant),
		dmg.toString(),
	);
	await call(`${account}installer/mac`, 403, null, grant, "edge", {
		origin: "https://invalid.example",
	});
	await call(`${account}installer`, 403, null, grant, "edge", {
		origin: "https://invalid.example",
	});
	await call(`${account}owner`, 404, null, grant);
	const token = randomBytes(32).toString("hex");
	const { code: device } = JSON.parse(
		await call(`${account}device/start`, 200, { token }),
	);
	await call(
		`${account}devices`,
		200,
		{ action: "approve", code: device },
		grant,
	);
	async function renewedPlan() {
		const { license } = JSON.parse(
			await call(`${account}device/refresh`, 200, { token }),
		);
		return verifyLicense(license, publicKey, token)?.plan;
	}
	assert.equal(await renewedPlan(), "pro");
	for (let i = 1; i <= 10; i++) {
		await call(
			`${account}device/start`,
			i === 10 ? 429 : 200,
			{ token: randomBytes(32).toString("hex") },
			null,
			"edge",
			{ "x-vodloot-peer": `192.0.2.${i}` },
		);
	}
	op.endTest(tester);
	assert.equal(await renewedPlan(), "trial");
	const { devices } = JSON.parse(
		await call(`${account}devices`, 200, null, grant),
	);
	await call(
		`${account}devices`,
		200,
		{ action: "revoke", id: devices[0].id },
		grant,
	);
	console.log(
		"PASS rate-limited pairing, signed Pro and Trial after access ends.",
	);
	await call(`${account}installer`, 403, null, grant);
	await call(`${account}installer/mac`, 403, null, grant);
	console.log(
		"PASS both private installer routes, platform-specific metadata and revocation.",
	);
	// Switch the same disposable origin to pre-release mode. Even a valid
	// outstanding invitation and previously authenticated sessions cannot
	// cause the server to expose installers or approve a new registration.
	const next = "next@example.invalid";
	const waiting = { email: next, password, code: op.issueCode("tester", next) };
	await web.close();
	web = undefined;
	for (const platform of ["WINDOWS", "MAC"]) {
		delete process.env[`VODLOOT_${platform}_INSTALLER`];
		delete process.env[`VODLOOT_${platform}_SHA256`];
	}
	await assert.rejects(
		startHosted(0, 0, "serve-hosted"),
		/release and billing/,
	);
	web = await startHosted(internalPort, 0, "serve-accounts");
	await call("/", 200);
	assert.deepEqual(JSON.parse(await call("/api/workspace-mode", 200)), {
		privateAccounts: true,
		licensing: true,
	});
	await assert.rejects(
		verifyRunningBeta(current, readFileSync(cert), internalPort),
		/approved beta/,
	);
	await assert.rejects(
		verifyRunningBeta({}, readFileSync(cert), internalPort),
		/Both approved/,
	);
	for (const path of [
		"installer",
		"installer/mac",
		"owner",
		"projects",
		"billing",
	]) {
		await call(account + path, 404, null, access);
	}
	await call("/api/transcribe/queue", 404);
	await call("/api/billing/webhook", 404);
	await call(`${account}register`, 403, waiting);
	await call(`${account}register?v=1`, 403, waiting, null, "direct");
	await call(`${account}devices`, 401, null, access);
	await call(`${account}owner`, 404, null, access, "direct");
	await call(`${account}owner`, 200, null, access, "admin");
	await call(`${account}login`, 401, { email: owner, password });
	await call(`${account}login`, 200, { email: tester, password });
	console.log(
		"PASS account-only HTTPS, dormant invitations, no billing, media or downloads, isolated private owner.",
	);
	await privateOwnerPairing(access);
	// The sealed Linux runner has no browser or Internet access. Only its
	// build defines this constant. The ordinary suite always exercises Chrome.
	if (typeof VODLOOT_LINUX_FIXTURE === "undefined")
		await privateChrome(waiting.code);
	// Three public owner requests failed above. Fill the remaining address
	// budget, then the public global budget, without using real reset codes.
	const deniedReset = (email, status) =>
		call(`${account}recover`, status, { email, password, code: "invalid" });
	const privateLogin = () =>
		call(`${account}login`, 200, { email: owner, password }, null, "admin");
	for (let i = 0; i < 5; i++) await deniedReset(owner, 403);
	await deniedReset(owner, 429);
	await privateLogin();
	await deniedReset(owner, 429);
	for (let i = 0; i < 32; i++)
		await deniedReset(`fixture-${i}@example.invalid`, 403);
	await deniedReset("extra@example.invalid", 429);
	await call(`${account}owner`, 200, null, await privateLogin(), "admin");
	await deniedReset("extra@example.invalid", 429);
	console.log("PASS independent public and private sign-in attempt limits.");
	if (typeof VODLOOT_LINUX_FIXTURE === "undefined") {
		// Throttles intentionally survive process restarts. Use a new
		// disposable account store for the independent browser journey.
		await web.close();
		web = undefined;
		op.close();
		op = undefined;
		Object.assign(process.env, {
			FIRSTCUT_ACCOUNT_DIR: join(root, "browser-accounts"),
			VODLOOT_WINDOWS_INSTALLER: join(root, name),
			VODLOOT_WINDOWS_SHA256: manifest.sha256,
			VODLOOT_MAC_INSTALLER: join(root, dm.name),
			VODLOOT_MAC_SHA256: dm.sha256,
		});
		web = await startHosted(internalPort, 0, "serve-hosted");
		op = createAccounts(process.env.FIRSTCUT_ACCOUNT_DIR);
		await call(
			`${account}register`,
			200,
			{ email: owner, password, code: op.issueCode("invite", owner) },
			null,
			"admin",
		);
		op.designateOwner(owner);
		await privateChrome(undefined, { windows: bytes, mac: dmg });
	}
	console.log(
		"PASS local Caddy HTTPS, fixed upstream TLS, isolated owner port and sessions, account-only service, body limit, invitation, free Pro, protected download, revocation.",
	);
} finally {
	if (proxy && proxy.exitCode === null && proxy.pid) {
		const exited = once(proxy, "exit");
		proxy.kill("SIGTERM");
		await exited;
	}
	op?.close();
	await web?.close();
	rmSync(root, { recursive: true, force: true });
}
