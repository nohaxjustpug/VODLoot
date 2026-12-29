// Only ephemeral loopback listeners and a disposable owner. No live account,
// operator bridge, user installer, external form or browser is involved.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import {
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privateOwner } from "../deploy/admin-gateway.ts";
import { startHosted } from "../deploy/hosted.ts";
import { startOwnerHost } from "../deploy/owner-host.ts";
import { createAccounts } from "../server/accounts.ts";
import { testTls } from "./test-tls.mjs";

process.umask(0o077);
for (const name of Object.keys(process.env))
	if (/^(?:FIRSTCUT|VODLOOT)_/.test(name)) delete process.env[name];

const root = realpathSync(mkdtempSync(join(tmpdir(), "vl-admin-private-")));
const directory = join(root, "accounts");
const email = "owner@example.invalid";
const password = randomBytes(24).toString("hex");
const json = (value) => Buffer.from(JSON.stringify(value));
const empty = Buffer.alloc(0);
const session = "/api/account/session";
const owner = "/api/account/owner";
const roster = `${owner}/testers`;
const cookieShape = /^vodloot_license_session=[a-f0-9]{64}$/;
let hosted, panel;

try {
	const { cert, key } = testTls(root);
	const ca = readFileSync(cert);
	const signing = join(root, "fixture.pem");
	writeFileSync(
		signing,
		generateKeyPairSync("ed25519").privateKey.export({
			type: "pkcs8",
			format: "pem",
		}),
	);
	Object.assign(process.env, {
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_KEY: key,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_BILLING: "off",
		VODLOOT_LICENSE_KEY: signing,
		VODLOOT_PRIVATE_ORIGIN: "https://app.vodloot.com",
	});
	// Both files are required to permit the local fixture's initial registration.
	for (const [platform, file] of [
		["WINDOWS", "x64.exe"],
		["MAC", "arm64.dmg"],
	]) {
		const path = join(root, `VODLoot-0.2.6-${file}`);
		const bytes = Buffer.from(`Synthetic ${platform} fixture`);
		writeFileSync(path, bytes);
		process.env[`VODLOOT_${platform}_INSTALLER`] = path;
		process.env[`VODLOOT_${platform}_SHA256`] = createHash("sha256")
			.update(bytes)
			.digest("hex");
	}
	hosted = await startHosted(0, 0, "serve-hosted");
	for (const name of Object.keys(process.env))
		if (/^VODLOOT_(WINDOWS|MAC)_/.test(name)) delete process.env[name];

	const issuerPort = hosted.admin.address().port;
	const operator = createAccounts(directory);
	try {
		const setup = privateOwner(ca, issuerPort);
		const code = operator.issueCode("invite", email);
		const created = await setup(
			"/api/account/register",
			"POST",
			json({ email, password, code }),
			"",
			"",
		);
		assert.equal(created.status, 200);
		operator.designateOwner(email);
	} finally {
		operator.close();
	}

	panel = await startOwnerHost(0, async () => true, issuerPort);
	const port = panel.httpServer.address().port;
	const call = privateOwner(ca, port);
	await assert.rejects(
		privateOwner(empty, port)(session, "GET", empty, "", ""),
	);
	assert.equal((await call(session, "GET", empty, "", "")).data.account, null);
	assert.equal((await call(roster, "GET", empty, "", "")).status, 404);
	const result = await call(
		"/api/account/login",
		"POST",
		json({ email, password }),
		"",
		"",
	);
	assert.equal(result.status, 200);
	assert.equal(result.data.account.owner, true);
	assert.equal(result.data.account.email, email);
	const { id } = result.data.account;
	assert.match(
		id,
		/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
	);
	assert.ok(cookieShape.test(result.cookie));
	const get = (path, cookie, identity = id) =>
		call(path, "GET", empty, cookie, identity);
	assert.equal((await get(session, result.cookie)).data.account.id, id);
	assert.equal((await get(roster, result.cookie, "other")).status, 404);
	const report = await get(owner, result.cookie);
	assert.equal(report.status, 200);
	assert.equal(report.data.testerManagement, true);
	const verified = await call(
		`${owner}/verify`,
		"POST",
		json({ password }),
		result.cookie,
		id,
	);
	assert.equal(verified.status, 200);
	assert.ok(
		cookieShape.test(verified.cookie) && verified.cookie !== result.cookie,
	);
	assert.equal((await get(roster, result.cookie)).status, 404);
	const list = await get(roster, verified.cookie);
	assert.equal(list.status, 200);
	assert.deepEqual(list.data, { ready: true, testers: [] });
	const logout = await call(
		"/api/account/logout",
		"POST",
		json({}),
		verified.cookie,
		id,
	);
	assert.equal(logout.status, 200);
	assert.equal((await get(session, verified.cookie)).data.account, null);
	assert.equal((await get(roster, verified.cookie)).status, 404);
	console.log(
		"PASS local private owner HTTPS, certificate check, login, owner report, password recheck, session rotation, tester roster and logout.",
	);
} finally {
	await panel?.close();
	await hosted?.close();
	rmSync(root, { recursive: true, force: true });
}
