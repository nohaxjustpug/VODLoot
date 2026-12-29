// Synthetic, disposable HTTPS rehearsal. No DNS, client keys, VPS or network
// traffic beyond loopback. Requires the production assets and encrypted storage.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, verify } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	readdirSync,
	rmSync,
	readFileSync,
	writeFileSync,
	existsSync,
} from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { testTls } from "../tests/test-tls.mjs";
import { testerInvitation } from "./issuer-admission.ts";
import {
	backupDrill,
	createRecoveryKeys,
	issuerStatus,
	restoreIssuer,
} from "./issuer-recovery.ts";

process.umask(0o077);
const base = realpathSync(mkdtempSync(join(tmpdir(), "vodloot-drill-")));
const root = process.cwd(),
	data = join(base, "accounts"),
	work = join(base, "recovery"),
	identity = join(base, "identity"),
	pin = join(identity, "public.pem"),
	recovered = join(base, "offline-restore");
const owner = "owner@example.invalid",
	tester = "tester@example.invalid";
const password = randomBytes(24).toString("hex");
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
let host, api, ca;
// Owner lifecycle exercises the private operator address. Public enrollment
// and private operator separation are exercised through Caddy in test-hosted.
const hostHeader = "localhost:44240";
const output = (...messages) => console.log("PASS", ...messages);

async function call(path, body, auth, status = 200) {
	const reply = await new Promise((resolve, reject) => {
		const req = request(
			{
				hostname: "127.0.0.1",
				port: host.httpServer.address().port,
				servername: "localhost",
				ca,
				agent: false,
				signal: AbortSignal.timeout(10000),
				method: body ? "POST" : "GET",
				path: `/api/account/${path}`,
				headers: {
					host: hostHeader,
					origin: `https://${hostHeader}`,
					"content-type": "application/json",
					"sec-fetch-site": "same-origin",
					...auth,
				},
			},
			resolve,
		).on("error", reject);
		req.end(body ? JSON.stringify(body) : undefined);
	});
	assert.equal(reply.statusCode, status, path);
	let result = "";
	for await (const chunk of reply) result += chunk;
	const content = JSON.parse(result);
	if (reply.headers["set-cookie"] && content.account)
		content.auth = {
			cookie: reply.headers["set-cookie"][0].split(";")[0],
			"x-firstcut-account": content.account.id,
		};
	return content;
}
async function open(accounts, key) {
	process.env.VODLOOT_LICENSE_KEY = key;
	process.env.FIRSTCUT_ACCOUNT_DIR = accounts;
	host = await startHost(0, undefined, "native");
	api = createAccounts(accounts);
}
async function close() {
	api?.close();
	api = undefined;
	await host?.close();
	host = undefined;
}
async function start() {
	const token = randomBytes(32).toString("hex");
	const { code } = await call("device/start", { token });
	return { token, code };
}
async function link(auth) {
	const { code, token } = await start();
	const { devices } = await call("devices", { action: "approve", code }, auth);
	return { token, id: devices[0].id };
}
async function expectLease(token, plan, source) {
	const { license } = await call("device/refresh", { token });
	const [payload, sig] = license.split(".");
	assert(
		verify(
			null,
			Buffer.from(payload),
			publicKey,
			Buffer.from(sig, "base64url"),
		),
	);
	const claims = JSON.parse(Buffer.from(payload, "base64url"));
	assert.equal(claims.plan, plan);
	assert.equal(claims.source, source);
	assert(
		claims.expiresAt > claims.issuedAt &&
			claims.expiresAt - claims.issuedAt <= 86400000,
	);
}
function invite(email) {
	const name = "VODLOOT_WINDOWS_INSTALLER",
		checksum = "VODLOOT_WINDOWS_SHA256";
	process.env[name] = join(base, "VODLoot-0.2.0-x64.exe");
	process.env[checksum] = "a".repeat(64);
	process.env.VODLOOT_PRIVATE_ORIGIN = "https://app.vodloot.com";
	try {
		assert.throws(() => testerInvitation(api, base, email), /closed/);
		process.env.VODLOOT_MAC_INSTALLER = join(base, "VODLoot-0.2.0-arm64.dmg");
		process.env.VODLOOT_MAC_SHA256 = "b".repeat(64);
		const url = testerInvitation(api, base, email);
		assert.match(url, /^https:\/\/app\.vodloot\.com\/#tester\/[\w-]{43}$/);
		return url.split("/").at(-1);
	} finally {
		delete process.env[name];
		delete process.env[checksum];
		delete process.env.VODLOOT_PRIVATE_ORIGIN;
		delete process.env.VODLOOT_MAC_INSTALLER;
		delete process.env.VODLOOT_MAC_SHA256;
	}
}
try {
	const { cert, key } = testTls(base);
	ca = readFileSync(cert);
	mkdirSync(work);
	mkdirSync(identity);
	const secret = join(identity, "issuer.pem");
	writeFileSync(secret, privateKey.export({ type: "pkcs8", format: "pem" }));
	writeFileSync(pin, publicKey.export({ type: "spki", format: "pem" }));
	for (const name of ["MAC", "WINDOWS"]) {
		delete process.env[`VODLOOT_${name}_INSTALLER`];
		delete process.env[`VODLOOT_${name}_SHA256`];
	}
	Object.assign(process.env, {
		FIRSTCUT_BILLING: "off",
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
	});
	delete process.env.VODLOOT_PRIVATE_ORIGIN;
	await open(data, secret);
	assert.throws(() => testerInvitation(api, base, tester), /closed/);
	assert.throws(() => invite(tester), /Review/);
	const registered = await call("register", {
		email: owner,
		password,
		code: api.issueCode("invite", owner),
	});
	api.designateOwner(owner);
	await call("devices", undefined, registered.auth, 401);
	const signedIn = await call("login", { email: owner, password });
	const ownerDevice = await link(signedIn.auth);
	await expectLease(ownerDevice.token, "pro", "owner");
	assert.throws(() => invite(tester), /Review/);
	createRecoveryKeys(root, base);
	assert.throws(() => createRecoveryKeys(root, base));
	await backupDrill(root, base);
	assert(issuerStatus(base).recentRestore);
	assert(!issuerStatus(base, Date.now() + 86400001).recentRestore);
	output(
		"owner binding, private admission guard, fresh and stale recovery checks",
	);
	const code = invite(tester);
	await call(
		"register",
		{ email: "different@example.invalid", code, password },
		null,
		403,
	);
	const invited = await call("register", { email: tester, password, code });
	await call("register", { email: tester, password, code }, null, 403);
	await call("owner", undefined, invited.auth, 404);
	const revoked = await link(invited.auth);
	await call("devices", { action: "revoke", id: revoked.id }, invited.auth);
	await call("device/refresh", { token: revoked.token }, null, 403);
	const linked = await link(invited.auth);
	await expectLease(linked.token, "pro", "tester");
	const wait = await start();
	const pending = "pending@example.invalid";
	const outstanding = invite(pending);
	const inactive = "ended@example.invalid";
	assert(api.endTest(pending));
	await call(
		"register",
		{ email: pending, code: outstanding, password },
		null,
		403,
	);
	const unused = invite(pending);
	await call("register", { email: inactive, code: invite(inactive), password });
	assert(api.endTest(inactive));
	const unusedReset = api.recoverOwner(owner);
	await call("device/feedback", {
		token: linked.token,
		action: "share",
		worked: "Synthetic recovery feedback",
		includeUsage: true,
		month: new Date().toISOString().slice(0, 7),
		seconds: 30,
		projects: 1,
	});
	output(
		"email-bound tester registration, Pro without billing, revoke and replace, role isolation",
	);
	const saved = await backupDrill(root, base);
	assert.equal(saved.accounts, 3);
	assert.equal(saved.testers, 1);
	const bundle = join(work, "archives", saved.bundle),
		keys = join(work, "keys");
	assert.deepEqual(readdirSync(bundle).sort(), ["accounts.fcb", "issuer.fcb"]);
	assert(
		!readFileSync(join(bundle, "accounts.fcb")).includes(Buffer.from(tester)),
	);
	assert(
		!readFileSync(join(bundle, "issuer.fcb")).includes(readFileSync(secret)),
	);
	assert(!readdirSync(work).some((n) => n.startsWith(".drill-")));
	await expectLease(linked.token, "pro", "tester");
	assert.equal(
		(await call("devices", undefined, invited.auth)).devices.length,
		1,
	);
	await close();
	const wrongPin = join(base, "different.pem");
	writeFileSync(
		wrongPin,
		generateKeyPairSync("ed25519").publicKey.export({
			type: "spki",
			format: "pem",
		}),
	);
	await assert.rejects(
		restoreIssuer(root, bundle, keys, wrongPin, recovered),
		/independently/,
	);
	for (const file of ["accounts.fcb", "issuer.fcb"]) {
		const path = join(bundle, file),
			bytes = readFileSync(path);
		const damaged = Buffer.from(bytes);
		damaged[damaged.length - 1] ^= 1;
		writeFileSync(path, damaged);
		await assert.rejects(restoreIssuer(root, bundle, keys, pin, recovered));
		assert(!existsSync(recovered));
		writeFileSync(path, bytes);
	}
	output(
		"encrypted database and signing key archived separately, wrong issuer pin and corrupt archives rejected",
	);
	const tools = join(base, "tools");
	mkdirSync(tools);
	const offline = join(tools, "recover.mjs");
	execFileSync(
		process.execPath,
		["deploy/bundle-issuer.mjs", "--recovery", offline],
		{ stdio: "pipe" },
	);
	execFileSync(process.execPath, [offline, bundle, keys, pin, recovered], {
		env: { PATH: process.env.PATH },
		stdio: "pipe",
	});
	await assert.rejects(
		restoreIssuer(root, bundle, keys, pin, recovered),
		/fresh/,
	);
	await open(join(recovered, "accounts"), join(recovered, "issuer.pem"));
	assert(!api.hasOwner());
	for (const auth of [invited.auth, signedIn.auth])
		await call("devices", undefined, auth, 401);
	for (const { token } of [ownerDevice, linked, revoked, wait])
		await call("device/refresh", { token }, null, 403);
	await call("register", { email: pending, code: unused, password }, null, 403);
	await call(
		"recover",
		{ email: owner, code: unusedReset, password },
		null,
		403,
	);
	const returned = await call("login", { email: tester, password });
	await call(
		"devices",
		{ action: "approve", code: wait.code },
		returned.auth,
		400,
	);
	const exportData = await call("export", undefined, returned.auth);
	assert.equal(
		exportData.shared.feedback.worked,
		"Synthetic recovery feedback",
	);
	assert.equal(exportData.shared.snapshots[0].seconds, 30);
	const active = await link(returned.auth);
	await expectLease(active.token, "pro", "tester");
	assert(api.endTest(tester));
	await expectLease(active.token, "trial", "trial");
	const previous = await call("login", { email: inactive, password });
	await expectLease((await link(previous.auth)).token, "trial", "trial");
	output(
		"fresh process restore, stale sessions and codes removed, no linked devices, prior revocations preserved, feedback recovered",
	);
	const ordinary = await call("login", { email: owner, password });
	await call("owner", undefined, ordinary.auth, 404);
	api.designateOwner(owner);
	const reset = api.recoverOwner(owner),
		newPassword = randomBytes(20).toString("hex");
	await call("recover", { email: owner, code: reset, password: newPassword });
	await call("login", { email: owner, password }, null, 401);
	const replacement = await call("login", {
		email: owner,
		password: newPassword,
	});
	await expectLease((await link(replacement.auth)).token, "pro", "owner");
	output(
		"explicit owner redesignation and recovery, renewed licenses verified against original public key",
	);
} finally {
	await close();
	rmSync(base, { recursive: true, force: true });
}
