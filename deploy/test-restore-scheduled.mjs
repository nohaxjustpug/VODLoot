// Entirely disposable. No existing account, operator credential or backup is read.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import {
	chmodSync,
	copyFileSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	lstatSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { createAccounts } from "../server/accounts.ts";
import { sealSnapshot } from "../server/backup-envelope.ts";
import {
	backupDrill,
	createRecoveryKeys,
	issuerStatus,
} from "./issuer-recovery.ts";
import { scheduledBackup } from "./scheduled.ts";

process.umask(0o077);
for (const name of Object.keys(process.env))
	if (/^(FIRSTCUT|VODLOOT)_/.test(name)) delete process.env[name];
process.env.FIRSTCUT_BILLING = "off";
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "vl-auto-")));
const folder = (parent, name) => {
	const dir = join(parent, name);
	mkdirSync(dir);
	return dir;
};
const pass = randomBytes(32).toString("hex");
function invoke(
	args,
	okay,
	value = pass,
	step = "deploy/restore-scheduled.mjs",
) {
	const child = spawnSync(process.execPath, [step, ...args], {
		encoding: "utf8",
		input: value,
		env: { PATH: "/usr/bin:/bin" },
		timeout: 180000,
	});
	assert.equal(child.status, okay ? 0 : 1, child.stderr);
	if (okay) assert.match(child.stdout, /PASS/);
	else assert.match(child.stderr, /Recovery stopped/);
	for (const fragment of [value, pass, tmp, "PRIVATE KEY", "@example.invalid"])
		assert(
			!child.stdout.includes(fragment) && !child.stderr.includes(fragment),
		);
	assert(!readdirSync(tmp).some((name) => name.startsWith(".")));
}
try {
	const root = process.cwd();
	const base = folder(tmp, "server"),
		recovery = folder(base, "recovery"),
		identity = folder(base, "identity"),
		data = join(base, "accounts"),
		watch = folder(tmp, "watch"),
		tools = folder(tmp, "tools"),
		scratch = folder(tmp, "scratch"),
		keys = folder(scratch, "keys"),
		archive = folder(scratch, "archive"),
		original = join(tmp, "Backup-synthetic"),
		restored = join(tmp, "recovered");
	const { publicKey, privateKey } = generateKeyPairSync("ed25519");
	const secret = privateKey.export({ type: "pkcs8", format: "pem" });
	const pub = publicKey.export({ type: "spki", format: "pem" });
	writeFileSync(join(identity, "issuer.pem"), secret);
	writeFileSync(join(identity, "public.pem"), pub);
	writeFileSync(join(tools, "public.pem"), pub);
	execFileSync(process.execPath, [
		"deploy/bundle-issuer.mjs",
		"--recovery",
		join(tools, "recover-issuer.mjs"),
	]);
	createAccounts(data).close();
	function add(name) {
		const db = new DatabaseSync(join(data, "accounts.sqlite"));
		try {
			db.prepare("INSERT INTO users VALUES (?,?,'dummy','dummy')").run(
				name,
				`${name}@example.invalid`,
			);
		} finally {
			db.close();
		}
	}
	add("owner");
	const api = createAccounts(data);
	api.designateOwner("owner@example.invalid");
	api.close();
	createRecoveryKeys(root, base);
	const initial = await backupDrill(root, base);
	for (const name of ["issuer.fcb", "accounts.fcb"])
		copyFileSync(
			join(recovery, "archives", initial.bundle, name),
			join(archive, name),
		);
	for (const name of ["accounts.key", "identity.key"])
		copyFileSync(join(recovery, "keys", name), join(keys, name));
	invoke(
		["save", scratch, tools, original],
		true,
		pass,
		"deploy/mac-recovery.mjs",
	);
	// Confirm that a subsequent account is restored from the new snapshot,
	// rather than silently restoring only the first operator backup.
	add("later");
	const latest = await scheduledBackup(root, base, watch);
	const batch = folder(tmp, latest.bundle);
	for (const name of ["issuer.fcb", "accounts.fcb", "latest.json"]) {
		const path = join(batch, name);
		copyFileSync(join(watch, name), path);
		chmodSync(path, 0o600);
	}
	const verify = ["verify", batch, original, tools];
	const restore = ["restore", batch, original, tools, restored];
	invoke(verify, true);
	// Close a disposable operator session while waiting for the passphrase.
	const waiting = spawn(
		process.execPath,
		["deploy/restore-scheduled.mjs", ...verify],
		{
			env: { PATH: "/usr/bin:/bin" },
			stdio: ["pipe", "ignore", "ignore"],
		},
	);
	const done = once(waiting, "exit");
	try {
		const timeout = Date.now() + 30000;
		while (true) {
			assert(Date.now() < timeout && waiting.exitCode === null);
			const work = readdirSync(tmp).find((name) =>
				name.startsWith(".scheduled-restore-"),
			);
			if (work && lstatSync(join(tmp, work, "keys"), { throwIfNoEntry: false }))
				break;
			await pause(50);
		}
	} finally {
		waiting.kill("SIGTERM");
		await done;
	}
	assert.equal(waiting.exitCode, 1);
	assert(!readdirSync(tmp).some((name) => name.startsWith(".")));
	invoke(restore, false, `${pass}wrong`);
	invoke(restore, false, `${pass}\n`);
	assert(!lstatSync(restored, { throwIfNoEntry: false }));
	invoke(restore, true);
	assert(readFileSync(join(restored, "issuer.pem"), "utf8") === secret);
	const accounts = join(restored, "accounts");
	const db = new DatabaseSync(join(accounts, "accounts.sqlite"), {
		readOnly: true,
	});
	assert.equal(db.prepare("SELECT COUNT(*) n FROM users").get().n, 2);
	assert.equal(db.prepare("SELECT COUNT(*) n FROM sessions").get().n, 0);
	db.close();
	const fresh = createAccounts(accounts);
	assert(!fresh.hasOwner());
	fresh.close();
	assert(issuerStatus(base).ownerBound);
	invoke(restore, false);
	assert(readFileSync(join(restored, "issuer.pem"), "utf8") === secret);
	const empty = folder(tmp, "existing");
	invoke([...restore.slice(0, -1), empty], false);
	assert.deepEqual(readdirSync(empty), []);
	const existingLink = join(tmp, "broken");
	symlinkSync(join(tmp, "none"), existingLink);
	invoke([...restore.slice(0, -1), existingLink], false);
	assert(lstatSync(existingLink).isSymbolicLink());
	invoke([...restore.slice(0, -1), join(original, "result")], false);
	const manifest = join(batch, "latest.json");
	const record = readFileSync(manifest);
	writeFileSync(
		manifest,
		`${JSON.stringify({ ...latest, bundle: initial.bundle })}\n`,
	);
	invoke(verify, false);
	writeFileSync(manifest, record);
	const file = join(batch, "issuer.fcb");
	const saved = readFileSync(file);
	chmodSync(file, 0o644);
	invoke(verify, false);
	chmodSync(file, 0o600);
	const link = join(tmp, "duplicate");
	linkSync(file, link);
	invoke(verify, false);
	unlinkSync(link);
	unlinkSync(file);
	symlinkSync(join(watch, "issuer.fcb"), file);
	invoke(verify, false);
	unlinkSync(file);
	// A valid envelope under unrelated keys must fail even with a matching
	// transfer manifest. Also test corruption independent of the size check.
	await sealSnapshot(join(identity, "issuer.pem"), file, randomBytes(32));
	invoke(verify, false);
	const wrong = readFileSync(file);
	latest.files["issuer.fcb"] = {
		bytes: wrong.length,
		sha256: createHash("sha256").update(wrong).digest("hex"),
	};
	writeFileSync(manifest, `${JSON.stringify(latest)}\n`);
	const absent = join(tmp, "withheld");
	invoke([...restore.slice(0, -1), absent], false);
	assert(!lstatSync(absent, { throwIfNoEntry: false }));
	writeFileSync(file, saved);
	writeFileSync(manifest, record);
	writeFileSync(join(tools, "public.pem"), `${pub}x`);
	invoke(verify, false);
	writeFileSync(join(tools, "public.pem"), pub);
	const wrapped = join(original, "accounts.key.fcb");
	const tampered = readFileSync(wrapped);
	tampered[tampered.length - 1] ^= 1;
	writeFileSync(wrapped, tampered);
	invoke(verify, false);
	console.log(
		"PASS independent scheduled recovery, newer account restored, original owner preserved, no restored authorization, wrong keys, damaged records, private permissions, links, existing targets and cleanup checked.",
	);
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
