// All accounts, keys, snapshots and HTTPS responses are disposable fixtures.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, X509Certificate } from "node:crypto";
import { once } from "node:events";
import {
	appendFileSync,
	chmodSync,
	existsSync,
	linkSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAccounts } from "../server/accounts.ts";
import { testTls } from "../tests/test-tls.mjs";
import {
	healthProfile,
	listenerLayout,
	serviceRoles,
	verifyHostedHealth,
} from "./health-profile.ts";
import {
	createRecoveryKeys,
	issuerStatus,
	restoreIssuer,
} from "./issuer-recovery.ts";
import {
	backupFresh,
	hostedRecoveryFresh,
	prune,
	scheduledBackup,
	verifyHealth,
	warnings,
} from "./scheduled.ts";

process.umask(0o077);
for (const name of Object.keys(process.env))
	if (/^(FIRSTCUT|VODLOOT)_/.test(name)) delete process.env[name];
process.env.FIRSTCUT_BILLING = "off";
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "vl-watch-test-")));
const day = 86400000;
const root = process.cwd();
function folder(parent, name) {
	const path = join(parent, name);
	mkdirSync(path, { mode: 0o700 });
	return path;
}
const sealed = ["accounts.fcb", "issuer.fcb"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function testBackup() {
	const base = folder(scratch, "issuer");
	const out = folder(scratch, "watch");
	const identity = folder(base, "identity");
	const work = folder(base, "recovery");
	const data = join(base, "accounts");
	const keys = join(work, "keys");
	const record = join(out, "latest.json");
	const email = "synthetic-owner@example.invalid";
	const pair = generateKeyPairSync("ed25519");
	const secret = pair.privateKey.export({ type: "pkcs8", format: "pem" });
	const publicKey = pair.publicKey.export({ type: "spki", format: "pem" });
	writeFileSync(join(identity, "issuer.pem"), secret);
	writeFileSync(join(identity, "public.pem"), publicKey);
	createAccounts(data).close();
	const db = new DatabaseSync(join(data, "accounts.sqlite"));
	db.prepare(
		"INSERT INTO users VALUES ('test-user', ?, 'synthetic', 'synthetic')",
	).run(email);
	db.close();
	const api = createAccounts(data);
	api.designateOwner(email);
	api.close();
	createRecoveryKeys(root, base);
	assert(!backupFresh(out));
	const first = await scheduledBackup(root, base, out);
	assert(backupFresh(out, first.when + 14 * 3600000 - 1));
	assert(await hostedRecoveryFresh(out));
	assert(!(await hostedRecoveryFresh(out, first.when + 14 * 3600000)));
	const item = join(out, "accounts.fcb");
	const contents = readFileSync(item);
	const sameLength = Buffer.from(contents);
	sameLength[0] ^= 1;
	writeFileSync(item, sameLength);
	assert(!(await hostedRecoveryFresh(out)));
	writeFileSync(item, contents);
	assert(await hostedRecoveryFresh(out));
	assert(!backupFresh(out, first.when + 14 * 3600000));
	assert(!backupFresh(out, first.when - 1));
	const duplicate = join(out, "duplicate");
	linkSync(join(out, "accounts.fcb"), duplicate);
	assert(!backupFresh(out));
	unlinkSync(duplicate);
	assert(backupFresh(out));
	assert(issuerStatus(base).recentRestore);
	assert(!issuerStatus(base, first.when + day + 1).recentRestore);
	const key = join(keys, "identity.key");
	const another = join(keys, "other.key");
	chmodSync(key, 0o640);
	await assert.rejects(scheduledBackup(root, base, out));
	chmodSync(key, 0o600);
	linkSync(key, another);
	await assert.rejects(scheduledBackup(root, base, out));
	unlinkSync(another);
	assert.deepEqual(JSON.parse(readFileSync(record, "utf8")), first);
	for (const name of sealed)
		assert.equal(
			digest(readFileSync(join(out, name))),
			first.files[name].sha256,
		);
	const latest = await scheduledBackup(root, base, out);
	assert.notEqual(first.bundle, latest.bundle);
	assert.deepEqual(JSON.parse(readFileSync(record, "utf8")), latest);
	assert.deepEqual(readdirSync(out).sort(), [...sealed, "latest.json"]);
	for (const file of readdirSync(out)) {
		const info = lstatSync(join(out, file));
		assert(info.isFile() && info.nlink === 1);
		assert.equal(info.mode & 0o777, 0o640);
		assert.equal(info.gid, lstatSync(out).gid);
	}
	// Model the separate encrypted operator machine with private files. The
	// delivery directory itself must never contain a key or plaintext record.
	const offline = folder(scratch, "offline");
	const archive = folder(offline, "archive");
	const savedKeys = folder(offline, "keys");
	const pin = join(offline, "pin.pem");
	writeFileSync(pin, publicKey);
	for (const name of ["accounts.key", "identity.key"]) {
		writeFileSync(join(savedKeys, name), readFileSync(join(keys, name)), {
			mode: 0o600,
		});
	}
	for (const name of sealed) {
		const bytes = readFileSync(join(out, name));
		assert(!bytes.includes(secret) && !bytes.includes(email));
		assert.deepEqual(latest.files[name], {
			bytes: bytes.length,
			sha256: digest(bytes),
		});
		writeFileSync(join(archive, name), bytes, { mode: 0o600 });
	}
	const restored = join(offline, "restored");
	const counts = await restoreIssuer(root, archive, savedKeys, pin, restored);
	assert.equal(counts.accounts, 1);
	assert.equal(counts.ownerBound, false);
	assert.equal(readFileSync(join(restored, "issuer.pem"), "utf8"), secret);
	assert(issuerStatus(base).ownerBound);
	const bad = join(offline, "bad");
	appendFileSync(join(archive, "issuer.fcb"), "x");
	await assert.rejects(restoreIssuer(root, archive, savedKeys, pin, bad));
	assert(!existsSync(bad));
	appendFileSync(join(out, "accounts.fcb"), "x");
	assert(!backupFresh(out));
	unlinkSync(record);
	symlinkSync(join(out, "issuer.fcb"), record);
	assert(!backupFresh(out));
	console.log(
		"PASS scheduled encrypted copies, stale evidence, protected keys, independent restore and corrupt copy rejection.",
	);
}

function testRetention() {
	const archives = folder(scratch, "archives");
	const now = Date.now();
	const policy = "vodloot-scheduled-v1";
	function snapshot(age, marker = policy) {
		const name = `issuer-${now - age}-abc123`;
		const path = folder(archives, name);
		for (const file of sealed) writeFileSync(join(path, file), "synthetic");
		if (marker)
			writeFileSync(
				join(path, "automatic.json"),
				JSON.stringify({ bundle: name, policy: marker }),
			);
		return path;
	}
	const newest = Array.from({ length: 14 }, (_, i) =>
		snapshot((i + 1) * 3600000),
	);
	const boundary = snapshot(7 * day);
	const older = snapshot(7 * day + 1);
	const manual = snapshot(8 * day, null);
	const unknown = snapshot(9 * day, "unrecognized");
	const extra = snapshot(10 * day);
	writeFileSync(join(extra, "notes"), "preserve");
	const linked = join(archives, `issuer-${now - 11 * day}-abc123`);
	symlinkSync(older, linked);
	assert.throws(() => prune(archives, now));
	assert(existsSync(older));
	unlinkSync(linked);
	prune(archives, now);
	assert(!existsSync(older));
	assert(existsSync(boundary));
	prune(archives, now + 30 * day);
	assert(!existsSync(boundary));
	for (const path of [...newest, manual, unknown, extra]) {
		for (const file of sealed) assert(existsSync(join(path, file)));
	}
	console.log(
		"PASS seven-day and fourteen-copy retention, manual and unknown archives preserved, linked folders rejected.",
	);
}

async function testHealth() {
	const { cert, key } = testTls(scratch);
	const ca = readFileSync(cert);
	const other = readFileSync(testTls(folder(scratch, "other")).cert);
	const mode = { privateAccounts: true, licensing: true };
	let result = JSON.stringify(mode);
	const server = createServer(
		{ cert: ca, key: readFileSync(key) },
		(req, res) => {
			if (
				req.method !== "GET" ||
				req.url !== "/api/workspace-mode" ||
				req.headers.host !== "localhost:44240"
			)
				return res.writeHead(403).end();
			res.end(result);
		},
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	try {
		const { port } = server.address();
		await verifyHealth(ca, port);
		await assert.rejects(verifyHealth(ca, port, "app.vodloot.com"));
		await assert.rejects(verifyHealth(other, port));
		const clock = Date.now;
		const expiry = Date.parse(new X509Certificate(ca).validTo);
		try {
			Date.now = () => expiry - 14 * day;
			await assert.rejects(verifyHealth(ca, port), { code: "ERR_ASSERTION" });
		} finally {
			Date.now = clock;
		}
		for (const reply of [
			{ ...mode, billing: true },
			{ ...mode, installer: {} },
			{ ...mode, licensing: false },
			{ privateAccounts: false },
		]) {
			result = JSON.stringify(reply);
			await assert.rejects(verifyHealth(ca, port));
		}
		result = " ".repeat(1024) + JSON.stringify(mode);
		await assert.rejects(verifyHealth(ca, port));
		assert.deepEqual(warnings({ tls: true, backup: false, service: false }), [
			"backup",
			"service",
		]);
		console.log(
			"PASS loopback TLS identity, certificate renewal threshold, host and service mode, oversized replies and warning labels.",
		);
	} finally {
		const closed = once(server, "close");
		server.close();
		await closed;
	}
}

function testServiceRoles() {
	assert.equal(healthProfile(), "private");
	assert.equal(healthProfile("paired"), "paired");
	assert.equal(healthProfile("accounts"), "accounts");
	for (const bad of ["", "public", "online", "accounts "])
		assert.throws(() => healthProfile(bad));
	const original = "vodloot-issuer.service",
		beta = "vodloot-beta.service",
		edge = "vodloot-edge.service";
	const valid = (p, units, failed) =>
		serviceRoles(
			p,
			(unit) => (units.includes(unit) ? "active" : "inactive"),
			(unit) => (unit === failed ? "1" : "0"),
		);
	assert(valid("private", [original]));
	assert(!valid("private", [beta, edge]));
	const row = (addr) => `tcp LISTEN 0 4096 ${addr} 0.0.0.0:*`;
	const owner = row("127.0.0.1:44238");
	const endpoints = [
		owner,
		row("127.0.0.1:44241"),
		row("*:80"),
		row("[::]:443"),
	];
	const listeners = endpoints.join("\n");
	assert(listenerLayout("private", owner));
	assert(!listenerLayout("private", listeners));
	const now = Date.now();
	const expiry = now + day;
	const name = `download-192.0.2.1-${expiry}`;
	const download = healthProfile(name, now);
	assert.deepEqual(download, {
		mode: "download",
		ip: "192.0.2.1",
		expires: expiry,
	});
	for (const bad of [
		"download",
		`${name} `,
		`download-192.0.2.1-${expiry + 1}`,
		`download-192.0.2.1-${now}`,
		`download-192.0.2.1-${now - 1}`,
		...[
			"0.0.0.0",
			"127.0.0.1",
			"192.0.2.999",
			"192.0.2.01",
			"224.0.0.1",
			"::",
			"example.com",
		].map((ip) => `download-${ip}-${expiry}`),
	])
		assert.throws(() => healthProfile(bad, now));
	const units = [
		original,
		"vodloot-download.service",
		"vodloot-delivery.service",
	];
	assert(valid(download, units));
	for (const unit of units) {
		assert(
			!valid(
				download,
				units.filter((name) => name !== unit),
			),
		);
		assert(!valid(download, units, unit));
	}
	const https = row("192.0.2.1:443");
	const trial = `${owner}\n${https}`;
	assert(listenerLayout(download, trial));
	assert(!listenerLayout("private", trial));
	assert(!listenerLayout(download, owner));
	assert(!listenerLayout(download, https));
	assert(!listenerLayout(download, listeners));
	for (const invalid of [
		https.replace("tcp LISTEN", "udp UNCONN"),
		https.replace("LISTEN", "CLOSED"),
		...[
			"*:443",
			"0.0.0.0:443",
			"[::]:443",
			"192.0.2.2:443",
			"192.0.2.1:80",
			"127.0.0.1:44241",
		].map(row),
	]) {
		assert(!listenerLayout(download, `${owner}\n${invalid}`));
		assert(!listenerLayout(download, `${trial}\n${invalid}`));
	}
	assert(!listenerLayout(download, `${trial}\n${https}`));
	const expired = { ...download, expires: now };
	assert(!listenerLayout(expired, trial));
	assert(!valid(expired, units));
	console.log(
		"PASS time-limited installer monitoring, strict IPv4 binding, service isolation and expiry.",
	);
	for (const p of ["accounts", "paired"]) {
		assert(valid(p, [beta, edge]));
		assert(!valid(p, [original, beta, edge]));
		assert(!valid(p, [beta]));
		assert(!valid(p, [edge]));
		assert(!valid(p, [beta, edge], beta));
		assert(!valid(p, [beta, edge], edge));
		assert(listenerLayout(p, listeners));
		for (const missing of endpoints)
			assert(
				!listenerLayout(p, endpoints.filter((v) => v !== missing).join("\n")),
			);
		for (const extra of [
			"[::]:44238",
			"0.0.0.0:44241",
			"*:44238",
			"127.0.0.1:44241",
		]) {
			assert(!listenerLayout(p, `${listeners}\n${row(extra)}`));
		}
		assert(!listenerLayout(p, listeners.replace("[::]:443", "127.0.0.1:443")));
		assert(!listenerLayout(p, listeners.replaceAll("tcp", "udp")));
	}
	console.log(
		"PASS explicit private, accounts and paired service roles, restart detection and listener isolation.",
	);
}

async function testHosted() {
	const location = folder(scratch, "edge"),
		appTls = testTls(location);
	const ca = readFileSync(appTls.cert),
		operator = { cert: ca, key: readFileSync(appTls.key) };
	const config = join(location, "edge.cnf");
	writeFileSync(
		config,
		"[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=app.vodloot.com\n[ext]\nsubjectAltName=DNS:app.vodloot.com\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n",
	);
	const crt = join(location, "test.crt"),
		secret = join(location, "test.key");
	execFileSync(
		"/usr/bin/openssl",
		[
			"req",
			"-x509",
			"-newkey",
			"rsa:2048",
			"-nodes",
			"-days",
			"45",
			"-sha256",
			"-config",
			config,
			"-keyout",
			secret,
			"-out",
			crt,
		],
		{ stdio: "ignore" },
	);
	const edgeCA = readFileSync(crt);
	const privateMode = { privateAccounts: true, licensing: true };
	const releases = {
		installer: {
			name: "VODLoot-0.2.1-x64.exe",
			sha256: "a".repeat(64),
			bytes: 7,
		},
		macInstaller: {
			name: "VODLoot-0.2.1-arm64.dmg",
			sha256: "b".repeat(64),
			bytes: 19,
		},
	};
	const paired = { ...privateMode, ...releases };
	let reply = privateMode,
		publicReply = reply,
		ownerReply = privateMode,
		ownerStatus = 404,
		gated = true;
	function serve(which) {
		const gateway = which === "edge",
			owner = which === "owner";
		return createServer(
			gateway ? { cert: edgeCA, key: readFileSync(secret) } : operator,
			(req, res) => {
				if (
					req.headers.host !== (owner ? "localhost:44240" : "app.vodloot.com")
				)
					return res.writeHead(403).end();
				if (req.url === "/api/workspace-mode") {
					if (gateway) {
						res.setHeader("Strict-Transport-Security", "max-age=86400");
						res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
					}
					return res.end(
						JSON.stringify(owner ? ownerReply : gateway ? publicReply : reply),
					);
				}
				if (req.url === "/api/account/owner")
					return res.writeHead(ownerStatus).end();
				if (req.url.startsWith("/api/account/installer") && reply.installer)
					return res.writeHead(gated ? 403 : 200).end();
				res.writeHead(404).end();
			},
		);
	}
	const owner = serve("owner"),
		app = serve("app"),
		edge = serve("edge");
	const servers = [owner, app, edge];
	try {
		for (const s of servers) {
			s.listen(0, "127.0.0.1");
			await once(s, "listening");
		}
		const ports = {
			owner: owner.address().port,
			app: app.address().port,
			edge: edge.address().port,
			edgeCA,
		};
		const accounts = () => verifyHostedHealth("accounts", ca, undefined, ports);
		const delivery = () => verifyHostedHealth("paired", ca, releases, ports);
		await accounts();
		await assert.rejects(delivery());
		await assert.rejects(
			verifyHostedHealth("accounts", ca, undefined, { ...ports, edgeCA: ca }),
		);
		await assert.rejects(
			verifyHostedHealth("accounts", ca, undefined, {
				...ports,
				edge: ports.app,
			}),
		);
		publicReply = { ...privateMode, billing: true };
		await assert.rejects(accounts());
		reply = publicReply = paired;
		await delivery();
		await assert.rejects(accounts());
		ownerStatus = 200;
		await assert.rejects(delivery());
		ownerStatus = 404;
		gated = false;
		await assert.rejects(delivery());
		gated = true;
		ownerReply = paired;
		await assert.rejects(delivery());
		ownerReply = privateMode;
		reply = { ...paired, installer: { ...releases.installer, bytes: 42 } };
		await assert.rejects(delivery());
		reply = paired;
		publicReply = { ...privateMode, installer: releases.installer };
		await assert.rejects(delivery());
		publicReply = paired;
		const clock = Date.now;
		try {
			Date.now = () =>
				Date.parse(new X509Certificate(edgeCA).validTo) - 14 * day;
			await assert.rejects(delivery(), { code: "ERR_ASSERTION" });
		} finally {
			Date.now = clock;
		}
		await delivery();
		console.log(
			"PASS local TLS gateway, account-only and paired release identity, operator separation, renewal threshold and gated routes.",
		);
	} finally {
		await Promise.all(
			servers
				.filter((s) => s.listening)
				.map((s) => new Promise((resolve) => s.close(resolve))),
		);
	}
}

try {
	testServiceRoles();
	await testHosted();
	await testBackup();
	testRetention();
	await testHealth();
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
