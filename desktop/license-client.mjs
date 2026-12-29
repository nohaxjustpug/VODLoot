// Only the helper handles the device secret. No web account cookie, billing key,
// original recording or local profile identity crosses this boundary.
import {
	createHash,
	createPublicKey,
	randomBytes,
	randomUUID,
	verify,
} from "node:crypto";
import {
	existsSync,
	lstatSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { assertWindowsStorage } from "../server/windows-storage.ts";

export function verifyLicense(text, key, token, now = Date.now()) {
	if (
		typeof text !== "string" ||
		text.length > 4096 ||
		!/^[\w-]+\.[\w-]+$/.test(text)
	)
		return null;
	const [data, sig] = text.split(".");
	if (!verify(null, Buffer.from(data), key, Buffer.from(sig, "base64url")))
		return null;
	const claims = JSON.parse(Buffer.from(data, "base64url").toString());
	const { issuedAt, expiresAt, plan, source, account, device } = claims;
	if (
		claims.aud !== "vodloot-desktop-test-v1" ||
		!/^[a-f\d-]{36}$/.test(account) ||
		device !== createHash("sha256").update(token).digest("hex") ||
		!Number.isSafeInteger(issuedAt) ||
		!Number.isSafeInteger(expiresAt) ||
		issuedAt > now + 60_000 ||
		expiresAt <= issuedAt ||
		expiresAt - issuedAt > 86400000 ||
		expiresAt <= now ||
		!(
			(source === "trial" && plan === "trial") ||
			(source === "subscription" && ["starter", "pro"].includes(plan)) ||
			(["tester", "owner"].includes(source) && plan === "pro")
		)
	)
		return null;
	return claims;
}

function post(config, route, token, input = {}) {
	const body = JSON.stringify({ ...input, token });
	return new Promise((resolve, reject) => {
		const req = request(
			`${config.origin}/api/account/device/${route}`,
			{
				method: "POST",
				agent: false,
				ca: config.ca,
				rejectUnauthorized: true,
				minVersion: "TLSv1.2",
				signal: AbortSignal.timeout(6000),
				headers: {
					Origin: config.origin,
					"Content-Type": "application/json",
					"Content-Length": Buffer.byteLength(body),
				},
			},
			(res) => {
				let raw = "";
				res.on("error", reject);
				res.on("data", (bytes) => {
					raw += bytes;
					if (raw.length > 8192) res.destroy(Error("Invalid response."));
				});
				res.once("end", () => {
					try {
						resolve({ status: res.statusCode, result: JSON.parse(raw) });
					} catch {
						reject(Error("Invalid response."));
					}
				});
			},
		);
		req.on("error", reject);
		req.end(body);
	});
}
export function deviceClient(
	home,
	config,
	send = post,
	now = Date.now,
	sealed,
) {
	const key = createPublicKey(config.publicKey);
	if (
		key.asymmetricKeyType !== "ed25519" ||
		!(config.origin === "https://app.vodloot.com"
			? config.ca === undefined
			: (config.origin === "https://localhost:44240" ||
					/^https:\/\/127\.0\.0\.1:\d+$/.test(config.origin)) &&
				config.ca)
	)
		throw Error("Invalid license service");
	if (!sealed && process.platform === "win32") assertWindowsStorage(home);
	const file = join(home, "activation.json");
	let state = {};
	if (sealed) {
		const saved = sealed.load();
		if (saved) state = JSON.parse(saved.toString("utf8"));
	} else if (existsSync(file)) {
		const info = lstatSync(file);
		if (
			!info.isFile() ||
			info.nlink !== 1 ||
			(process.platform !== "win32" &&
				(info.uid !== process.getuid() || info.mode & 0o077)) ||
			info.size > 16384
		)
			throw Error("Invalid device state");
		state = JSON.parse(readFileSync(file, "utf8"));
	}
	if (state.token && !/^[a-f0-9]{64}$/.test(state.token))
		throw Error("Invalid device state");
	let offline = false,
		busy;
	function save(next) {
		if (sealed) {
			sealed.save(Buffer.from(JSON.stringify(next)));
			state = next;
			return;
		}
		const tmp = join(home, `.activation-${randomUUID()}`);
		writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
		renameSync(tmp, file);
		state = next;
	}
	function current() {
		return state.token
			? verifyLicense(state.license, key, state.token, now())
			: null;
	}
	function report() {
		const grant = current();
		return {
			linked: !!grant,
			source: grant?.source ?? "trial",
			plan: grant?.plan ?? "trial",
			expiresAt: grant?.expiresAt ?? null,
			offline,
			pending: !!state.token && !grant,
			code: state.until > now() ? state.code : undefined,
			until: state.until,
			origin: config.origin,
		};
	}
	async function update(start) {
		const token = start ? randomBytes(32).toString("hex") : state.token;
		if (!token) return;
		let reply;
		try {
			reply = await send(config, start ? "start" : "refresh", token);
		} catch {
			offline = true;
			return;
		}
		offline = reply.status >= 500 || reply.status === 429;
		if (offline) return;
		const { status, result } = reply;
		if (start) {
			if (
				status === 200 &&
				/^[A-Z2-9]{12}$/.test(result.code) &&
				Number.isSafeInteger(result.expiresAt)
			)
				save({ token, code: result.code, until: result.expiresAt });
			else offline = true;
			return;
		}
		if (status === 409 && state.code && state.until > now()) return;
		if (status === 200 && verifyLicense(result.license, key, token, now()))
			save({ token, license: result.license });
		else save({});
	}
	async function status(action) {
		if (busy) await busy;
		const start =
			action === "start" && !current() && (!state.license || !state.token);
		if (
			!busy &&
			(start || action === "refresh" || (action === "start" && state.license))
		) {
			busy = update(start).finally(() => {
				busy = undefined;
			});
			await busy;
		}
		return report();
	}
	async function share(input) {
		if (!current()) return { shared: false };
		const answer = await send(config, "feedback", state.token, input);
		return { shared: answer.status === 200 && answer.result.shared === true };
	}
	function updateCredential() {
		const grant = current();
		return grant && ["tester", "owner"].includes(grant.source)
			? state.token
			: null;
	}
	return { current, status, share, updateCredential };
}
