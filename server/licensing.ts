import { createHash, type KeyObject, randomBytes, sign } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { billingStore } from "./billing.ts";

type Plan = "trial" | "starter" | "pro";
type Source = "owner" | "tester" | "subscription" | "trial";
export interface LocalLicense {
	current(): { plan: Plan; source: Source; expiresAt: number } | null;
	status(action?: unknown): Promise<unknown>;
	share?(input: Record<string, unknown>): Promise<unknown>;
}
export interface LicenseOptions {
	signingKey?: KeyObject;
	local?: LocalLicense;
}
export class LicenseError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}
// Device credentials share the server's non-exportable authentication store.
// Backups contain neither the device grants nor outstanding pairing requests.
export const deviceSchema = `
CREATE TABLE IF NOT EXISTS owner_auth.desktop_devices(
 user_id TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, linked_at INTEGER NOT NULL
);`;
const ttl = 10 * 60_000;
const day = 24 * 60 * 60_000;
const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");
export function licensing(
	db: DatabaseSync,
	key: KeyObject,
	view: ReturnType<typeof billingStore>["view"],
	now: () => number,
) {
	if (key.type !== "private" || key.asymmetricKeyType !== "ed25519")
		throw Error("Expected an Ed25519 license signing key.");
	const pending = new Map<string, { id: string; expiresAt: number }>();
	const attempts = new Map<string, { until: number; count: number }>();
	const byId = db.prepare(
		"SELECT user_id FROM owner_auth.desktop_devices WHERE id=?",
	);
	function cleanup() {
		for (const [hash, item] of pending)
			if (item.expiresAt <= now()) pending.delete(hash);
		for (const [account, item] of attempts)
			if (item.until <= now()) attempts.delete(account);
	}
	function entitlement(account: string) {
		const state = view(account);
		const source: Source = state.ownerAccess
			? "owner"
			: state.tester
				? "tester"
				: state.plan === "trial"
					? "trial"
					: "subscription";
		return { plan: state.plan, source, endsAt: state.endsAt };
	}
	function issue(start: boolean, token: unknown) {
		if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token))
			throw new LicenseError(400, "Invalid device request.");
		cleanup();
		const id = digest(token);
		const account = byId.get(id)?.user_id;
		if (start) {
			if (account)
				throw new LicenseError(409, "This device is already linked.");
			if (pending.size >= 128)
				throw new LicenseError(429, "Activation is busy. Try again later.");
			for (const [hash, item] of pending)
				if (item.id === id) pending.delete(hash);
			const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
			const code = Array.from(randomBytes(12), (n) => alphabet[n % 32]).join(
				"",
			);
			const expiresAt = now() + ttl;
			pending.set(digest(code), { id, expiresAt });
			return { code, expiresAt };
		}
		if (typeof account !== "string") {
			if (Array.from(pending.values()).some((entry) => entry.id === id))
				throw new LicenseError(409, "Waiting for approval.");
			throw new LicenseError(403, "Link this device again.");
		}
		if (!db.prepare("SELECT 1 FROM users WHERE id=?").get(account))
			throw new LicenseError(403, "Account unavailable.");
		const { plan, source, endsAt } = entitlement(account);
		const issuedAt = now();
		const expiresAt =
			source === "subscription"
				? Math.min(issuedAt + day, endsAt ?? 0)
				: issuedAt + day;
		if (expiresAt <= issuedAt)
			throw new LicenseError(403, "Refresh your plan.");
		const data = Buffer.from(
			JSON.stringify({
				aud: "vodloot-desktop-test-v1",
				account,
				device: id,
				plan,
				source,
				issuedAt,
				expiresAt,
			}),
		).toString("base64url");
		return {
			license: `${data}.${sign(null, Buffer.from(data), key).toString("base64url")}`,
		};
	}
	function manage(account: string, input?: Record<string, unknown>) {
		cleanup();
		if (input) {
			if (input.action === "approve") {
				const record = attempts.get(account) ?? {
					until: now() + ttl,
					count: 0,
				};
				attempts.set(account, record);
				if (++record.count > 10)
					throw new LicenseError(
						429,
						"Too many attempts. Try again in ten minutes.",
					);
				const hash = digest(
					typeof input.code === "string"
						? input.code.toUpperCase().replace(/[- ]/g, "")
						: "",
				);
				const item = pending.get(hash);
				if (!item)
					throw new LicenseError(
						400,
						"That code is incorrect or expired. Check the code on your device.",
					);
				if (
					!db
						.prepare(
							"INSERT OR IGNORE INTO owner_auth.desktop_devices VALUES(?,?,?)",
						)
						.run(account, item.id, now()).changes
				)
					throw new LicenseError(
						409,
						"Unlink the previous device before linking a new one.",
					);
				pending.delete(hash);
				attempts.delete(account);
			} else if (input.action === "revoke" && typeof input.id === "string") {
				if (
					!db
						.prepare(
							"DELETE FROM owner_auth.desktop_devices WHERE user_id=? AND id=?",
						)
						.run(account, input.id).changes
				)
					throw new LicenseError(404, "No matching device on this account.");
			} else throw new LicenseError(400, "Choose a device action.");
		}
		const devices = db
			.prepare(
				"SELECT id,linked_at AS linkedAt FROM owner_auth.desktop_devices WHERE user_id=?",
			)
			.all(account);
		return { devices, ...entitlement(account) };
	}
	function linkedAccount(token: unknown) {
		const id =
			typeof token === "string" && /^[0-9a-f]{64}$/.test(token)
				? byId.get(digest(token))?.user_id
				: null;
		if (
			typeof id !== "string" ||
			!db.prepare("SELECT 1 FROM users WHERE id=?").get(id)
		)
			throw new LicenseError(403, "Link this device again.");
		return id;
	}
	return { issue, manage, linkedAccount };
}
