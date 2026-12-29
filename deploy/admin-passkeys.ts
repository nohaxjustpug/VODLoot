import { timingSafeEqual } from "node:crypto";
import { closeSync, constants, fstatSync, openSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
	type AuthenticationResponseJSON,
	generateAuthenticationOptions,
	generateRegistrationOptions,
	type RegistrationResponseJSON,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type WebAuthnCredential,
} from "@simplewebauthn/server";
import { decodeClientDataJSON } from "@simplewebauthn/server/helpers";

const rpID = "admin.vodloot.com";
const expectedOrigin = `https://${rpID}`;
const timeout = 120_000;
const codePattern = /^[a-fA-F0-9]{64}$/;
const sessionPattern = /^(?:[A-Fa-f0-9]{64}|[\w-]{43})$/;

type Pending = {
	expiresAt: number;
	challenge?: string;
	registerHandle?: string;
};

function deny(): never {
	throw new Error("Owner passkey verification failed.");
}

// The caller supplies a dedicated private directory on the encrypted volume.
function openStore(path: string) {
	if (path !== ":memory:") {
		const fd = openSync(
			path,
			constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
			0o600,
		);
		try {
			const file = fstatSync(fd);
			if (!file.isFile() || file.nlink !== 1 || (file.mode & 0o077) !== 0) {
				throw new Error("A private passkey database is required.");
			}
		} finally {
			closeSync(fd);
		}
	}
	const db = new DatabaseSync(path);
	try {
		db.exec(`CREATE TABLE IF NOT EXISTS owner_passkey (
			slot INTEGER PRIMARY KEY CHECK (slot = 1),
			handle TEXT NOT NULL,
			id TEXT NOT NULL,
			publicKey BLOB NOT NULL,
			counter INTEGER NOT NULL CHECK (counter BETWEEN 0 AND 4294967295)
		) STRICT`);
		return db;
	} catch (error) {
		db.close();
		throw error;
	}
}

export function openPasskeys(
	path: string,
	bootstrap: { secret: string; expiresAt: number } | null,
) {
	const db = openStore(path);
	const pending = new Map<string, Pending>();
	const enrolled = () =>
		!!db.prepare("SELECT 1 FROM owner_passkey WHERE slot = 1").get();
	// A running or restarted service must never replace a registered credential.
	let setup = bootstrap && !enrolled() ? { ...bootstrap } : null;

	async function begin(session: string, enrollmentCode?: string) {
		const now = Date.now();
		for (const [key, attempt] of pending) {
			if (attempt.expiresAt <= now) pending.delete(key);
		}
		if (
			typeof session !== "string" ||
			!sessionPattern.test(session) ||
			pending.has(session) ||
			pending.size >= 128
		)
			deny();
		const register = !enrolled();
		const attempt: Pending = { expiresAt: now + timeout };
		if (register) {
			if (
				!setup ||
				!Number.isSafeInteger(setup.expiresAt) ||
				setup.expiresAt <= now ||
				!codePattern.test(setup.secret) ||
				typeof enrollmentCode !== "string" ||
				!codePattern.test(enrollmentCode) ||
				!timingSafeEqual(
					Buffer.from(setup.secret, "hex"),
					Buffer.from(enrollmentCode, "hex"),
				)
			)
				deny();
			attempt.expiresAt = Math.min(attempt.expiresAt, setup.expiresAt);
		} else if (enrollmentCode !== undefined) deny();

		// Reserve before generating a challenge so overlapping begins cannot replace it.
		pending.set(session, attempt);
		try {
			if (register) {
				const options = await generateRegistrationOptions({
					rpID,
					rpName: "VODLoot",
					userName: "VODLoot owner",
					timeout: attempt.expiresAt - now,
					attestationType: "none",
					authenticatorSelection: {
						residentKey: "required",
						requireResidentKey: true,
						userVerification: "required",
					},
				});
				attempt.challenge = options.challenge;
				attempt.registerHandle = options.user.id;
				return { mode: "register" as const, options };
			}
			// Let the authenticator select the resident credential without publishing
			// its ID to signed-out visitors.
			const options = await generateAuthenticationOptions({
				rpID,
				timeout,
				userVerification: "required",
			});
			attempt.challenge = options.challenge;
			return { mode: "authenticate" as const, options };
		} catch {
			if (pending.get(session) === attempt) pending.delete(session);
			deny();
		}
	}

	async function finish(session: string, response: unknown): Promise<void> {
		const attempt = pending.get(session);
		// Consume even on invalid submissions, before any async verification.
		pending.delete(session);
		if (!attempt?.challenge || Date.now() >= attempt.expiresAt) deny();
		const checks = {
			expectedOrigin,
			expectedRPID: rpID,
			expectedChallenge: attempt.challenge,
			requireUserVerification: true,
		};
		try {
			const reply = response as
				| AuthenticationResponseJSON
				| RegistrationResponseJSON;
			const client = decodeClientDataJSON(reply.response.clientDataJSON);
			if (client.crossOrigin || client.topOrigin !== undefined) deny();
			if (attempt.registerHandle) {
				if (
					!setup ||
					enrolled() ||
					reply.clientExtensionResults?.credProps?.rk === false
				)
					deny();
				const result = await verifyRegistrationResponse({
					...checks,
					response: reply as RegistrationResponseJSON,
					requireUserPresence: true,
				});
				if (!result.verified || Date.now() >= attempt.expiresAt) deny();
				const { credential } = result.registrationInfo;
				if (credential.id !== reply.id) deny();
				// The singleton primary key settles simultaneous registrations even
				// across processes. Never replace, update or upsert this key.
				db.prepare(
					"INSERT INTO owner_passkey (slot, handle, id, publicKey, counter) VALUES (1, ?, ?, ?, ?)",
				).run(
					attempt.registerHandle,
					credential.id,
					credential.publicKey,
					credential.counter,
				);
				setup = null;
				pending.clear();
				return;
			}

			const row = db
				.prepare(
					"SELECT handle, id, publicKey, counter FROM owner_passkey WHERE slot = 1",
				)
				.get() as (WebAuthnCredential & { handle: string }) | undefined;
			const assertion = reply as AuthenticationResponseJSON;
			if (
				!row ||
				row.id !== assertion.id ||
				row.handle !== assertion.response.userHandle
			)
				deny();
			const result = await verifyAuthenticationResponse({
				...checks,
				response: assertion,
				credential: row,
			});
			if (!result.verified || Date.now() >= attempt.expiresAt) deny();
			// SimpleWebAuthn checks the counter, including devices that always
			// return zero. Never overwrite a concurrent advance with a stale value.
			const update = db
				.prepare(
					"UPDATE owner_passkey SET counter = ? WHERE slot = 1 AND id = ? AND counter = ?",
				)
				.run(result.authenticationInfo.newCounter, row.id, row.counter);
			if (update.changes !== 1) deny();
		} catch {
			// Parser and verification errors may contain credentials or challenges.
			deny();
		}
	}

	function close() {
		pending.clear();
		setup = null;
		db.close();
	}
	return { begin, finish, enrolled, close };
}
