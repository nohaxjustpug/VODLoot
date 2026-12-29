import { desktopSnapshot } from "../server/desktop-snapshot.ts";
import { deviceClient } from "./license-client.mjs";
import { macIdentity } from "./mac-identity.mjs";
import { mediaControl } from "./media-control.mjs";
import { protectedStore } from "./protected-store.mjs";
import { windowsIdentity } from "./windows-identity.mjs";

const issuer = __VODLOOT_ISSUER__;

import { randomBytes, X509Certificate } from "node:crypto";
import { request } from "node:https";

import { createAccounts } from "../server/accounts.ts";

import { startHost } from "../server/host.ts";

const windows = process.platform === "win32";
if (!windows) process.umask(0o077);
let host;
let closing = false;
async function stop() {
	if (closing) return;
	closing = true;
	setTimeout(() => process.exit(1), 6000).unref();
	await host?.close();
	process.exit(0);
}
process.on("disconnect", stop);
process.on("SIGTERM", stop);
process.on("message", (m) => {
	if (m === "stop") void stop();
});

async function boot(key) {
	if (
		!process.send ||
		(windows
			? process.arch !== "x64"
			: process.platform !== "darwin" || process.getuid() === 0)
	)
		throw Error("launch");
	const home = process.argv[2];
	const store = protectedStore(home, key);
	const { password } = store;
	const identity = windows ? windowsIdentity() : macIdentity();
	const ca = identity.cert;
	const certificate = new X509Certificate(ca);
	Object.assign(process.env, {
		FIRSTCUT_BILLING: "off",
	});
	const local = issuer
		? deviceClient(home, issuer, undefined, undefined, store.activation)
		: undefined;
	if (local) {
		void local.status("refresh").catch(() => {});
		setInterval(
			() => void local.status("refresh").catch(() => {}),
			15 * 60_000,
		).unref();
	}
	if (local && issuer.origin === "https://app.vodloot.com") {
		let linked = !!local.updateCredential();
		const status = local.status;
		local.status = async (action) => {
			const result = await status(action);
			const active = !!local.updateCredential();
			if (active && !linked && process.connected)
				process.send({ deviceLinked: true });
			linked = active;
			return result;
		};
	}
	const gate = randomBytes(32).toString("hex");
	let authorized = false;
	let media;
	function library() {
		media ??= mediaControl(store);
		return media;
	}
	const operator = createAccounts(null, Date.now, undefined, { local }, (db) =>
		desktopSnapshot(db, store.records),
	);
	host = await startHost(
		0,
		undefined,
		"portable",
		(req) => {
			if (req.headers["x-vodloot-device"] !== gate) return false;
			const route = req.url?.split("?")[0];
			if (
				route?.startsWith("/api/billing/") ||
				route?.startsWith("/api/account/billing") ||
				route?.startsWith("/api/account/owner")
			)
				return false;
			if (
				authorized &&
				[
					"/api/account/register",
					"/api/account/recover",
					"/api/account/login",
					"/api/account/delete",
					"/api/account/logout",
				].includes(route)
			)
				return false;
			return true;
		},
		{ local },
		identity,
		operator,
		(req, res) => {
			if (!authorized) return res.writeHead(403).end();
			try {
				library().serve(req, res, token);
			} catch {
				res.writeHead(404).end();
			}
		},
	);
	const origin = `https://127.0.0.1:${host.httpServer.address().port}`;
	const email = "local@desktop.invalid";

	let code;
	try {
		code = operator.issueCode(issuer ? "invite" : "tester", email);
	} catch (e) {
		if (e?.status !== 409) throw e;
	}
	const path = code ? "/api/account/register" : "/api/account/login";
	function call(endpoint, body, proof) {
		return new Promise((ok, fail) => {
			const req = request(
				origin + endpoint,
				{
					ca,
					agent: false,
					method: body ? "POST" : "GET",
					headers: {
						Origin: origin,
						"Content-Type": "application/json",
						"x-vodloot-device": proof,
					},
				},
				(res) => {
					res.resume();
					res.once("end", () =>
						ok({
							status: res.statusCode,
							cookie: res.headers["set-cookie"]?.[0],
						}),
					);
				},
			);
			req.once("error", fail);
			req.setTimeout(12000, () => req.destroy(Error("timeout")));
			req.end(body);
		});
	}
	if ((await call("/api/workspace-mode", null, "invalid")).status !== 403)
		throw Error("guard");
	const login = await call(
		path,
		JSON.stringify({ email, password, code }),
		gate,
	);
	const token = login.cookie?.match(/^firstcut_session=([a-f0-9]{64});/)?.[1];
	if (login.status !== 200 || !token) throw Error("unlock");
	authorized = true;
	process.on("message", async (message) => {
		if (
			message?.updateRequest &&
			!closing &&
			process.connected &&
			issuer?.origin === "https://app.vodloot.com"
		) {
			process.send({
				updateReply: message.updateRequest,
				token: local?.updateCredential(),
			});
			return;
		}
		if (!message?.mediaRequest || closing) return;
		const mediaReply = message.mediaRequest;
		let result;
		let ok = false;
		try {
			result = await library().run(message);
			ok = true;
		} catch {
			/* No filesystem details in the UI or logs. */
		}
		if (process.connected) process.send({ mediaReply, ok, result }, () => {});
	});
	process.send({ origin, gate, token, cert: certificate.fingerprint256 });
}
process.once("message", (input) => {
	void boot(input?.key).catch((error) => {
		const reason = String(error?.message || "");
		if (process.env.VODLOOT_QA === "1")
			console.error("Preview engine startup", reason);
		process.send?.({
			error: reason.includes("encrypted")
				? "storage"
				: reason.includes("GiB")
					? "space"
					: "profile",
		});
		void stop();
	});
});
