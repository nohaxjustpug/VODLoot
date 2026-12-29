// Synthetic only. Nothing touches the running Mac account profile or server.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	readdirSync,
	rmSync,
	writeFileSync,
	appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAccounts } from "../server/accounts.ts";
import {
	backupDrill,
	createRecoveryKeys,
	issuerStatus,
} from "./issuer-recovery.ts";

process.umask(0o077);
for (const name of Object.keys(process.env))
	if (/^(FIRSTCUT|VODLOOT)_/.test(name)) delete process.env[name];
process.env.FIRSTCUT_BILLING = "off";
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "vl-dry-")));
const input = join(tmp, "transfer"),
	base = join(tmp, "server"),
	data = join(base, "accounts"),
	identity = join(base, "identity"),
	recovery = join(base, "recovery"),
	pins = join(tmp, "tools"),
	copy = join(tmp, "protected"),
	restored = join(tmp, "recovered");
const pass = randomBytes(32).toString("hex");
function invoke(options, ok = true, value = pass) {
	const child = spawnSync(
		process.execPath,
		["deploy/mac-recovery.mjs", ...options],
		{ encoding: "utf8", input: value, env: { PATH: "/usr/bin:/bin" } },
	);
	assert.equal(child.status, ok ? 0 : 1, child.stderr);
	assert(!child.stdout.includes(value) && !child.stderr.includes(value));
	assert(!readdirSync(tmp).some((x) => x.startsWith(".vodloot-verify-")));
}
try {
	for (const folder of [
		input,
		base,
		identity,
		recovery,
		pins,
		join(input, "archive"),
		join(input, "keys"),
	])
		mkdirSync(folder);
	const { privateKey, publicKey } = generateKeyPairSync("ed25519");
	const secret = privateKey.export({ type: "pkcs8", format: "pem" });
	writeFileSync(join(identity, "issuer.pem"), secret);
	writeFileSync(
		join(identity, "public.pem"),
		publicKey.export({ type: "spki", format: "pem" }),
	);
	copyFileSync(join(identity, "public.pem"), join(pins, "public.pem"));
	execFileSync(process.execPath, [
		"deploy/bundle-issuer.mjs",
		"--recovery",
		join(pins, "recover-issuer.mjs"),
	]);
	createAccounts(data).close();
	const db = new DatabaseSync(join(data, "accounts.sqlite"));
	db.exec(
		"INSERT INTO users VALUES ('test-account','operator@example.invalid','synthetic','synthetic')",
	);
	db.close();
	const api = createAccounts(data);
	api.designateOwner("operator@example.invalid");
	api.close();
	createRecoveryKeys(process.cwd(), base);
	const saved = await backupDrill(process.cwd(), base);
	for (const name of ["accounts", "issuer"])
		copyFileSync(
			join(recovery, "archives", saved.bundle, `${name}.fcb`),
			join(input, "archive", `${name}.fcb`),
		);
	for (const name of ["accounts.key", "identity.key"])
		copyFileSync(join(recovery, "keys", name), join(input, "keys", name));
	invoke(["save", input, pins, copy]);
	assert.deepEqual(readdirSync(join(input, "keys")), []);
	for (const name of ["accounts.key", "identity.key"])
		assert(
			!readFileSync(join(copy, `${name}.fcb`)).includes(
				readFileSync(join(recovery, "keys", name)),
			),
		);
	assert(!readFileSync(join(copy, "archive", "issuer.fcb")).includes(secret));
	invoke(["verify", copy, pins]);
	invoke(["verify", copy, pins], false, `${pass}wrong`);
	invoke(["restore", copy, pins, restored]);
	assert.equal(readFileSync(join(restored, "issuer.pem"), "utf8"), secret);
	const fresh = createAccounts(join(restored, "accounts"));
	assert(!fresh.hasOwner());
	fresh.close();
	const offsite = new DatabaseSync(
		join(restored, "accounts", "accounts.sqlite"),
		{ readOnly: true },
	);
	assert.equal(offsite.prepare("SELECT COUNT(*) n FROM users").get().n, 1);
	offsite.close();
	assert(issuerStatus(base).ownerBound);
	invoke(["restore", copy, pins, restored], false);
	invoke(["save", input, pins, copy], false);
	appendFileSync(join(pins, "public.pem"), "x");
	invoke(["verify", copy, pins], false);
	copyFileSync(join(identity, "public.pem"), join(pins, "public.pem"));
	appendFileSync(join(copy, "archive", "accounts.fcb"), "x");
	invoke(["verify", copy, pins], false);
	console.log(
		"PASS encrypted Mac save, fresh independent restore, server owner retained, no restored authorization, refusal of wrong passphrase, wrong pin, corrupted copy or existing target.",
	);
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
