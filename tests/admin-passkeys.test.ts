import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { openPasskeys } from "../deploy/admin-passkeys.ts";

const session = () => randomBytes(32).toString("base64url");
const bootstrap = () => ({
	secret: randomBytes(32).toString("hex"),
	expiresAt: Date.now() + 300_000,
});
const denial = { message: "Owner passkey verification failed." };

function tempDatabase(t: TestContext) {
	const dir = mkdtempSync(join(tmpdir(), "vodloot-admin-test-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return join(dir, "passkeys.db");
}

test("only an unexpired private setup code can begin registration", async (t) => {
	const setup = bootstrap();
	const disabled = openPasskeys(":memory:", null);
	t.after(disabled.close);
	await assert.rejects(disabled.begin(session(), setup.secret), denial);
	const keys = openPasskeys(":memory:", setup);
	t.after(keys.close);
	await assert.rejects(keys.begin("short", setup.secret), denial);
	await assert.rejects(keys.begin(session()), denial);
	await assert.rejects(keys.begin(session(), "wrong"), denial);
	await assert.rejects(keys.begin(session(), bootstrap().secret), denial);
	const expired = openPasskeys(":memory:", { ...setup, expiresAt: Date.now() });
	t.after(expired.close);
	await assert.rejects(expired.begin(session(), setup.secret), denial);
	assert.equal(keys.enrolled(), false);
});

test("resident passkey requests are scoped to the admin domain with unique challenges and opaque handles", async (t) => {
	const setup = bootstrap();
	const keys = openPasskeys(":memory:", setup);
	t.after(keys.close);
	const one = await keys.begin(session(), setup.secret);
	const two = await keys.begin(randomBytes(32).toString("hex"), setup.secret);
	assert.equal(one.mode, "register");
	assert.equal(two.mode, "register");
	assert.equal(one.options.rp.id, "admin.vodloot.com");
	assert.equal(
		one.options.authenticatorSelection?.userVerification,
		"required",
	);
	assert.equal(one.options.authenticatorSelection?.residentKey, "required");
	assert.equal(one.options.authenticatorSelection?.requireResidentKey, true);
	assert.equal(one.options.attestation, "none");
	assert.equal(one.options.timeout, 120_000);
	assert.notEqual(one.options.challenge, two.options.challenge);
	assert.notEqual(one.options.user.id, two.options.user.id);
	assert.equal(JSON.stringify(one.options).includes(setup.secret), false);
});

test("a challenge belongs to just one session and is consumed even on a malformed reply", async (t) => {
	const setup = bootstrap();
	const keys = openPasskeys(":memory:", setup);
	t.after(keys.close);
	const sid = session();
	const first = keys.begin(sid, setup.secret);
	await assert.rejects(keys.begin(sid, setup.secret), denial);
	const attempt = await first;
	await assert.rejects(keys.finish(session(), {}), denial);
	await assert.rejects(keys.begin(sid, setup.secret), denial);
	await assert.rejects(
		keys.finish(sid, { response: { clientDataJSON: setup.secret } }),
		denial,
	);
	await assert.rejects(keys.finish(sid, {}), denial);
	const next = await keys.begin(sid, setup.secret);
	assert.notEqual(attempt.options.challenge, next.options.challenge);
	assert.equal(keys.enrolled(), false);
});

test("setup expiry caps challenge lifetime and stale requests release capacity", async (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
	const setup = bootstrap();
	const keys = openPasskeys(":memory:", setup);
	t.after(keys.close);
	const sid = session();
	for (let i = 0; i < 128; i++) await keys.begin(session(), setup.secret);
	await assert.rejects(keys.begin(sid, setup.secret), denial);
	t.mock.timers.tick(299_000);
	const last = await keys.begin(sid, setup.secret);
	assert.equal(last.options.timeout, 1000);
	t.mock.timers.tick(1000);
	await assert.rejects(keys.finish(sid, {}), denial);
	await assert.rejects(keys.begin(sid, setup.secret), denial);
	assert.equal(keys.enrolled(), false);
});

test("persistent owner state prevents re-enrollment, hides the credential ID and rejects an invalid assertion", async (t) => {
	const path = tempDatabase(t);
	const setup = bootstrap();
	const keys = openPasskeys(path, setup);
	const sid = session();
	await keys.begin(sid, setup.secret);
	assert.equal(statSync(path).mode & 0o777, 0o600);
	// Simulate another process committing first, with a synthetic key.
	const db = new DatabaseSync(path);
	const id = session();
	const handle = session();
	db.prepare("INSERT INTO owner_passkey VALUES (1, ?, ?, ?, 7)").run(
		handle,
		id,
		randomBytes(32),
	);
	assert.throws(() =>
		db
			.prepare("INSERT INTO owner_passkey VALUES (1, ?, ?, ?, 8)")
			.run(handle, id, randomBytes(32)),
	);
	assert.equal(keys.enrolled(), true);
	await assert.rejects(keys.begin(session(), setup.secret), denial);
	await assert.rejects(keys.finish(sid, {}), denial);
	keys.close();
	const restarted = openPasskeys(path, setup);
	t.after(restarted.close);
	assert.equal(restarted.enrolled(), true);
	await assert.rejects(restarted.begin(session(), setup.secret), denial);
	const options = await restarted.begin(sid);
	assert.equal(options.mode, "authenticate");
	assert.equal(options.options.rpId, "admin.vodloot.com");
	assert.equal(options.options.userVerification, "required");
	assert.equal(options.options.allowCredentials, undefined);
	assert.equal(JSON.stringify(options).includes(handle), false);
	const clientDataJSON = Buffer.from(
		JSON.stringify({
			type: "webauthn.get",
			challenge: options.options.challenge,
			origin: "https://admin.vodloot.com",
		}),
	).toString("base64url");
	const response = {
		id,
		rawId: id,
		type: "public-key",
		response: { userHandle: handle, clientDataJSON },
	};
	await assert.rejects(restarted.finish(sid, response), denial);
	await assert.rejects(restarted.finish(sid, response), denial);
	assert.equal(
		db.prepare("SELECT counter FROM owner_passkey").get()?.counter,
		7,
	);
	db.close();
});

test("an existing non-private database or symbolic link is rejected", (t) => {
	const path = tempDatabase(t);
	openPasskeys(path, null).close();
	symlinkSync(path, `${path}-link`);
	assert.throws(() => openPasskeys(`${path}-link`, null));
	chmodSync(path, 0o644);
	assert.throws(() => openPasskeys(path, null), /private passkey database/);
});
