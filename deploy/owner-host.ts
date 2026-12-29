// A dedicated operator listener. The public gateway has no route to this
// process. Sign-in and device approval stay on the original private listener
// so a pending code always reaches the process which created it.
import { once } from "node:events";
import { realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, request } from "node:https";
import { accountDirectory, createAccounts } from "../server/accounts.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { assets } from "../server/host.ts";
import {
	localOrigin,
	markOperatorConnection,
	privateOrigin,
} from "../server/local-origin.ts";
import { localTls } from "../server/workspace.ts";

const authority = "localhost:44240";
const origin = `https://${authority}`;
const upstream = new Set([
	"GET /api/workspace-mode",
	"GET /api/account/session",
	"POST /api/account/login",
	"POST /api/account/recover",
	"POST /api/account/logout",
	"POST /api/account/owner/verify",
	"GET /api/account/devices",
	"POST /api/account/devices",
	"GET /api/account/export",
	"POST /api/account/feedback",
]);

function forwardPrivate(
	req: IncomingMessage,
	res: ServerResponse,
	ca: Buffer,
	port: number,
) {
	const headers: Record<string, string> = { host: authority };
	for (const key of [
		"origin",
		"sec-fetch-site",
		"content-type",
		"x-firstcut-account",
		"cookie",
	]) {
		const field = req.headers[key];
		if (typeof field === "string") headers[key] = field;
	}
	const call = request(
		{
			hostname: "127.0.0.1",
			port,
			servername: "localhost",
			headers,
			method: req.method,
			path: req.url,
			agent: false,
			ca,
			rejectUnauthorized: true,
			minVersion: "TLSv1.2",
			signal: AbortSignal.timeout(15000),
		},
		(reply) => {
			if (reply.headers["set-cookie"])
				res.setHeader("Set-Cookie", reply.headers["set-cookie"]);
			res.writeHead(reply.statusCode ?? 502, {
				"Content-Type": "application/json",
			});
			reply.on("error", () => res.destroy());
			reply.pipe(res);
		},
	);
	res.on("close", () => call.destroy());
	call.on("error", () => {
		if (!res.headersSent) res.writeHead(502);
		res.end();
	});
	req.pipe(call);
}

export async function startOwnerHost(
	port: number,
	ready: () => Promise<boolean>,
	issuerPort = 44238,
) {
	const root = realpathSync(process.cwd());
	if (
		privateOrigin() !== "https://app.vodloot.com" ||
		process.env.FIRSTCUT_BILLING !== "off" ||
		!process.env.VODLOOT_LICENSE_KEY ||
		!process.env.FIRSTCUT_ACCOUNT_DIR ||
		!process.env.FIRSTCUT_TLS_KEY ||
		!process.env.FIRSTCUT_TLS_CERT ||
		port === issuerPort
	)
		throw Error("Verify private dashboard configuration.");
	const tls = localTls();
	if (!tls) throw Error("Missing private dashboard identity.");
	const files = assets(root);
	const directory = accountDirectory(root);
	assertEncryptedVolume(directory);
	const accounts = createAccounts(directory);
	const httpServer = createServer(
		{
			...tls,
			minVersion: "TLSv1.2",
			headersTimeout: 10000,
			requestTimeout: 30000,
		},
		(req, res) => {
			res.setHeader("Cache-Control", "no-store");
			res.setHeader("Referrer-Policy", "no-referrer");
			res.setHeader("X-Frame-Options", "DENY");
			res.setHeader("X-Content-Type-Options", "nosniff");
			res.setHeader(
				"Content-Security-Policy",
				"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
			);
			markOperatorConnection(req);
			if (
				localOrigin(req) !== origin ||
				(req.headers.origin !== undefined && req.headers.origin !== origin) ||
				(req.method === "POST" && req.headers.origin !== origin) ||
				["cookie", "x-firstcut-account", "sec-fetch-site", "content-type"].some(
					(key) => (req.headersDistinct[key]?.length ?? 0) > 1,
				)
			) {
				res.writeHead(403).end();
				return;
			}
			const path = req.url;
			if (path === "/api/workspace-mode")
				res.setHeader("X-VODLoot-Owner-Tools", "testers-v1");
			if (
				path === "/api/account/owner/testers" ||
				(path === "/api/account/owner" && req.method === "GET")
			) {
				void accounts.handle(req, res, ready);
				return;
			}
			if (upstream.has(`${req.method} ${path}`)) {
				forwardPrivate(req, res, tls.cert, issuerPort);
				return;
			}
			const file = files.get(path?.split("?")[0] ?? "");
			if (!file || (req.method !== "GET" && req.method !== "HEAD")) {
				res.writeHead(404).end();
				return;
			}
			res.writeHead(200, { "Content-Type": file.type });
			res.end(req.method === "GET" ? file.data : undefined);
		},
	);
	try {
		if (!accounts.hasOwner() || accounts.billing.enabled)
			throw Error("Verify the private owner binding.");
		httpServer.listen(port, "127.0.0.1");
		await once(httpServer, "listening");
	} catch (error) {
		accounts.close();
		throw error;
	}
	return {
		httpServer,
		async close() {
			const closed = once(httpServer, "close");
			httpServer.close();
			await closed;
			accounts.close();
		},
	};
}
