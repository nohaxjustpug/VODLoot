// Disposable profiles only. No native credential store, license server, user
// workspace, or secret from the developer's environment is used.
import assert from "node:assert/strict";
import {
	createHash,
	generateKeyPairSync,
	randomBytes,
	randomUUID,
	sign,
} from "node:crypto";
import {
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
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup } from "node:sqlite";
import { Readable } from "node:stream";
import test from "node:test";
import { deviceClient } from "../desktop/license-client.mjs";
import { profileKey } from "../desktop/protected-key.cjs";
import { protectedStore } from "../desktop/protected-store.mjs";
import { createAccounts } from "../server/accounts.ts";
import { desktopSnapshot } from "../server/desktop-snapshot.ts";
import { SAMPLE } from "../src/engine.ts";
import { buildProject } from "../src/project.ts";

process.env.FIRSTCUT_BILLING = "off";
const hex = () => randomBytes(32).toString("hex");
const email = "local@desktop.invalid";

function temporary(t) {
	const dir = realpathSync.native(
		mkdtempSync(join(tmpdir(), "vodloot-store-test-")),
	);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

// A fake OS vault returns opaque handles. A different instance represents
// another OS account that cannot open this profile's handles.
function fakeStorage() {
	const keys = new Map();
	return {
		async isAsyncEncryptionAvailable() {
			return true;
		},
		async encryptStringAsync(value) {
			const handle = randomBytes(48);
			keys.set(handle.toString("hex"), value);
			return handle;
		},
		async decryptStringAsync(handle) {
			const result = keys.get(handle.toString("hex"));
			if (!result) throw Error("Unknown test credential");
			return { result };
		},
	};
}

function checkFiles(dir, slots, secrets) {
	assert.deepEqual(
		readdirSync(dir).sort(),
		["profile.lockbox", "credentials.vls", ...slots].sort(),
	);
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		const file = lstatSync(path);
		assert(file.isFile() && file.nlink === 1);
		if (process.platform !== "win32") assert.equal(file.mode & 0o077, 0);
		const data = readFileSync(path);
		for (const value of ["SQLite format 3", email, ...secrets])
			assert(!data.includes(value), "Unexpected cleartext in the test profile");
	}
}

test("profile key requires available, verified OS wrapping and survives reopening", async (t) => {
	const dir = temporary(t),
		storage = fakeStorage();
	await assert.rejects(
		profileKey(dir, {
			...storage,
			isAsyncEncryptionAvailable: async () => false,
		}),
	);
	await assert.rejects(
		profileKey(dir, {
			...storage,
			decryptStringAsync: async () => ({ result: "invalid" }),
		}),
	);
	assert.deepEqual(readdirSync(dir), []);
	const key = await profileKey(dir, storage);
	assert(/^[0-9a-f]{64}$/.test(key));
	const file = join(dir, "profile.lockbox");
	const original = readFileSync(file);
	assert(!original.includes(key));
	assert((await profileKey(dir, storage)) === key);
	await assert.rejects(profileKey(dir, fakeStorage()));
	assert(readFileSync(file).equals(original));
	writeFileSync(file, original.subarray(0, 8));
	await assert.rejects(profileKey(dir, storage));
	writeFileSync(file, original);
	protectedStore(dir, key);
	unlinkSync(file);
	await assert.rejects(profileKey(dir, storage));
	assert(
		!existsSync(file),
		"Never replace a missing key for an existing workspace",
	);
});

test("sealed slots reject damage, substitution, wrong keys and unsafe files", async (t) => {
	const dir = temporary(t),
		key = await profileKey(dir, fakeStorage());
	const store = protectedStore(dir, key);
	const payload = Buffer.from(
		"original test transcript and private annotations",
	);
	store.records.save(payload);
	const project = join(dir, "projects.vls");
	const first = readFileSync(project);
	store.records.save(payload);
	const original = readFileSync(project);
	assert(!original.equals(first));
	assert(store.records.load().equals(payload));
	assert.throws(() => protectedStore(dir, hex()));
	assert.throws(() => protectedStore(dir, ""));
	for (const index of [0, 12, 28, original.length - 1]) {
		const damaged = Buffer.from(original);
		damaged[index] ^= 1;
		writeFileSync(project, damaged);
		assert.throws(() => store.records.load());
		assert(readFileSync(project).equals(damaged));
	}
	for (const end of [0, 27, original.length - 1]) {
		writeFileSync(project, original.subarray(0, end));
		assert.throws(() => store.records.load());
	}
	writeFileSync(project, original);
	store.activation.save(payload);
	const activation = join(dir, "activation.vls");
	writeFileSync(activation, original);
	assert.throws(() => store.activation.load());
	assert.throws(() => protectedStore(dir, key));
	assert.throws(() => store.activation.save(Buffer.alloc(16385)));
	linkSync(project, join(dir, "second-link"));
	assert.throws(() => store.records.load());
	assert.throws(() => store.records.save(payload));
	unlinkSync(join(dir, "second-link"));
	assert(readFileSync(project).equals(original));
	unlinkSync(activation);
	checkFiles(dir, ["projects.vls"], [key, store.password, payload]);
	unlinkSync(join(dir, "credentials.vls"));
	assert.throws(() => protectedStore(dir, key));
	assert(readFileSync(project).equals(original));
});

function openAccounts(store) {
	return createAccounts(null, Date.now, undefined, {}, (db) =>
		desktopSnapshot(db, store.records),
	);
}

async function request(accounts, method, route, session = {}, body) {
	const req = Object.assign(
		Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []),
		{
			method,
			url: `/api/account/${route}`,
			socket: { remoteAddress: "127.0.0.1" },
			headers: {
				host: "localhost:5173",
				origin: "http://localhost:5173",
				"content-type": "application/json",
				...session,
			},
		},
	);
	let value, cookie;
	const res = {
		statusCode: 200,
		setHeader(name, data) {
			if (name === "Set-Cookie") cookie = data.split(";")[0];
		},
		end(content) {
			value = JSON.parse(content);
		},
	};
	await accounts.handle(req, res);
	assert.equal(
		res.statusCode,
		200,
		`Unexpected response to ${method} ${route}`,
	);
	return { value, cookie };
}

test("a real in-memory desktop account restores projects and usage after close but never restores a login session", async (t) => {
	const dir = temporary(t),
		storage = fakeStorage();
	const key = await profileKey(dir, storage);
	const first = protectedStore(dir, key);
	const project = buildProject(
		"Synthetic after-hours repair club",
		SAMPLE,
		true,
		true,
	);
	const record = { version: 1, project, annotations: {}, ratings: {} };
	const accounts = openAccounts(first);
	const pending = randomUUID();
	let session;
	try {
		const code = accounts.issueCode("invite", email);
		const { value, cookie } = await request(
			accounts,
			"POST",
			"register",
			{},
			{ email, password: first.password, code },
		);
		session = { cookie, "x-firstcut-account": value.account.id };
		const completed = accounts.beginTranscription(
			value.account.id,
			project.id,
			true,
		);
		completed.reserve(9);
		completed.finish("succeeded", record);
		const job = accounts.beginTranscription(
			value.account.id,
			pending,
			true,
			true,
		);
		job.enqueue("No media is persisted", "wav", 30, () => {});
	} finally {
		accounts.close();
	}
	checkFiles(
		dir,
		["projects.vls"],
		[
			key,
			first.password,
			session.cookie.split("=")[1],
			project.name,
			project.id,
		],
	);
	const reopened = protectedStore(dir, await profileKey(dir, storage));
	assert(reopened.password === first.password);
	const next = openAccounts(reopened);
	try {
		assert.equal(
			(await request(next, "GET", "session", session)).value.account,
			null,
		);
		const { value, cookie } = await request(
			next,
			"POST",
			"login",
			{},
			{ email, password: reopened.password },
		);
		assert.equal(value.account.id, session["x-firstcut-account"]);
		assert.equal(value.usage.usedSeconds, 9);
		assert.equal(
			next.transcriptionStatus(value.account.id, pending),
			"interrupted",
		);
		const result = await request(next, "GET", "projects", {
			...session,
			cookie,
		});
		assert.deepEqual(result.value.projects, [{ record, revision: 1 }]);
	} finally {
		next.close();
	}
});

test("deviceClient preserves pending and signed tester access across restarts, then clears revoked access", async (t) => {
	const dir = temporary(t),
		storage = fakeStorage();
	const key = await profileKey(dir, storage);
	const { publicKey, privateKey } = generateKeyPairSync("ed25519");
	const config = {
		origin: "https://127.0.0.1:1",
		ca: "unused",
		publicKey: publicKey.export({ format: "pem", type: "spki" }),
	};
	const now = Date.now();
	let token,
		license,
		revoked = false;
	const code = "TESTERABC234";
	const send = async (_config, action, supplied) => {
		if (action === "start") {
			token = supplied;
			return { status: 200, result: { code, expiresAt: now + 60000 } };
		}
		assert(action === "refresh" && supplied === token);
		if (revoked) return { status: 401, result: {} };
		const data = Buffer.from(
			JSON.stringify({
				aud: "vodloot-desktop-test-v1",
				account: randomUUID(),
				device: createHash("sha256").update(token).digest("hex"),
				issuedAt: now,
				expiresAt: now + 3600000,
				source: "tester",
				plan: "pro",
			}),
		).toString("base64url");
		license = `${data}.${sign(null, Buffer.from(data), privateKey).toString("base64url")}`;
		return { status: 200, result: { license } };
	};
	const open = () =>
		deviceClient(
			dir,
			config,
			send,
			() => now,
			protectedStore(dir, key).activation,
		);
	assert((await open().status("start")).code === code);
	assert((await open().status()).code === code);
	const secrets = [key, token, code];
	checkFiles(dir, ["activation.vls"], secrets);
	assert((await open().status("refresh")).linked);
	const signed = open().current();
	assert(signed?.plan === "pro" && signed.source === "tester");
	checkFiles(dir, ["activation.vls"], [...secrets, license]);
	revoked = true;
	assert(!(await open().status("refresh")).linked);
	assert.equal(open().current(), null);
	checkFiles(dir, ["activation.vls"], [...secrets, license]);
});

test("legacy desktop credentials, activation and one local SQLite profile can be imported without altering originals", async (t) => {
	const dir = temporary(t),
		legacy = join(dir, "projects");
	mkdirSync(legacy, { mode: 0o700 });
	const password = hex();
	const activation = Buffer.from(JSON.stringify({ token: hex() }));
	writeFileSync(join(dir, "device.key"), password, { mode: 0o600 });
	writeFileSync(join(dir, "activation.json"), activation, { mode: 0o600 });
	const path = join(legacy, "accounts.sqlite");
	let database;
	const owner = randomUUID();
	const old = createAccounts(null, Date.now, undefined, {}, (db) => {
		database = db;
		return { persist: () => {} };
	});
	try {
		database
			.prepare("INSERT INTO users VALUES(?,?,?,?)")
			.run(owner, email, randomBytes(16).toString("hex"), hex());
		database
			.prepare("INSERT INTO usage VALUES(?,?,?)")
			.run(owner, "2026-01", 12);
		await backup(database, path);
	} finally {
		old.close();
	}
	chmodSync(path, 0o600);
	const original = readFileSync(path);
	const key = await profileKey(dir, fakeStorage());
	const store = protectedStore(dir, key);
	assert(store.password === password);
	assert(store.activation.load().equals(activation));
	const bytes = store.records.load();
	assert.deepEqual(JSON.parse(bytes).rows.usage, [[owner, "2026-01", 12]]);
	assert(
		existsSync(join(dir, "projects.vls")),
		"Opening a legacy database must immediately create a sealed copy",
	);
	assert(protectedStore(dir, key).records.load().equals(bytes));
	for (const [file, contents] of [
		[path, original],
		[join(dir, "device.key"), Buffer.from(password)],
		[join(dir, "activation.json"), activation],
	])
		assert(readFileSync(file).equals(contents));
	for (const name of ["credentials.vls", "activation.vls", "projects.vls"]) {
		const data = readFileSync(join(dir, name));
		for (const marker of [password, activation, owner, key])
			assert(!data.includes(marker));
	}
});
