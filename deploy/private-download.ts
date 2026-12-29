// Standalone, time-limited installer delivery. No accounts, signing keys or uploads.
import assert from "node:assert/strict";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";
import { join } from "node:path";
import { desktopInstaller, macInstaller } from "../server/distribution.ts";

export const releaseFiles = [
	{
		name: "VODLoot-0.2.6-x64.exe",
		bytes: 413498635,
		sha256: "c33ff2d9e3dc60f79b8c779acb755218143c5b3e2b654baaa7e013b5085382bf",
	},
	{
		name: "VODLoot-0.2.6-arm64.dmg",
		bytes: 435914326,
		sha256: "bc3ba9238863c396e657d558338211474c76a987636b6efb3743ba1122013faa",
	},
] as const;
export const hostname = "download.vodloot.com";

type Config = {
	root: string;
	verifier: string;
	expires: number;
	origin: string;
	paired: boolean;
};
export function downloadGate({
	root,
	verifier,
	expires,
	origin,
	paired,
}: Config) {
	const address = new URL(origin);
	assert(address.origin === origin && address.protocol === "https:");
	assert(/^[0-9a-f]{64}$/.test(verifier));
	assert(
		Number.isSafeInteger(expires) &&
			expires > Date.now() &&
			expires <= Date.now() + 86400000,
	);
	const [pc, mac] = releaseFiles;
	process.env.VODLOOT_WINDOWS_INSTALLER = join(root, "files", pc.name);
	process.env.VODLOOT_WINDOWS_SHA256 = pc.sha256;
	const windows = desktopInstaller(join(root, "web"));
	assert(windows?.windows && windows.info.bytes === pc.bytes);
	const payloads = [windows];
	if (paired) {
		process.env.VODLOOT_MAC_INSTALLER = join(root, "files", mac.name);
		process.env.VODLOOT_MAC_SHA256 = mac.sha256;
		const apple = macInstaller(join(root, "web"));
		assert(apple && !apple.windows && apple.info.bytes === mac.bytes);
		payloads.push(apple);
	}
	const assets = new Map<string, { type: string; contents: Buffer }>();
	for (const [name, type] of [
		["index.html", "text/html; charset=utf-8"],
		["download.js", "text/javascript; charset=utf-8"],
		["download.css", "text/css; charset=utf-8"],
		["vodloot.svg", "image/svg+xml"],
	]) {
		assets.set(name === "index.html" ? "/" : `/${name}`, {
			type,
			contents: readFileSync(join(root, "web", name)),
		});
	}
	const sessions = new Map<string, number>();
	const attempts = new Map<string, { count: number; until: number }>();
	let global = 0,
		reset = 0,
		transfers = 0,
		total = 0;
	const cookie = "__Host-vl-trial";
	const hash = (s: string) => createHash("sha256").update(s, "utf8").digest();
	const token = (req: IncomingMessage) =>
		hash(
			/(?:^|; *)__Host-vl-trial=([a-f0-9]{64})(?:;|$)/.exec(
				req.headers.cookie ?? "",
			)?.[1] ?? "",
		).toString("hex");
	const ticket = (val: string, age: number) =>
		cookie +
		"=" +
		val +
		"; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=" +
		age;
	function limit(ip: string, now: number) {
		if (now >= reset) {
			global = 0;
			reset = now + 60000;
		}
		if (++global > 80) return true;
		for (const [k, v] of attempts) if (now >= v.until) attempts.delete(k);
		const state = attempts.get(ip) ?? { count: 0, until: now + 300000 };
		if (attempts.size >= 512 && !attempts.has(ip)) return true;
		attempts.set(ip, state);
		return ++state.count > 8;
	}
	async function serve(req: IncomingMessage, res: ServerResponse) {
		const url = req.url ?? "";
		const now = Date.now();
		const json = (status: number, obj: object = {}) => {
			res
				.writeHead(status, {
					"Content-Type": "application/json; charset=utf-8",
				})
				.end(JSON.stringify(obj));
		};
		res.setHeader("Cache-Control", "private, no-store");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'",
		);
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
		res.setHeader("Referrer-Policy", "no-referrer");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
		res.setHeader("X-Frame-Options", "DENY");
		res.setHeader(
			"Permissions-Policy",
			"camera=(), microphone=(), geolocation=(), usb=()",
		);
		if (req.headers.host !== address.host) return json(403);
		if (now >= expires) return json(410);
		if (req.method === "GET" || req.method === "HEAD") {
			const asset = assets.get(url);
			if (asset) {
				res
					.writeHead(200, {
						"Content-Type": asset.type,
						"Content-Length": asset.contents.length,
					})
					.end(asset.contents);
				return;
			}
		}
		if (req.headers.origin !== undefined && req.headers.origin !== origin)
			return json(403);
		if (
			req.headers["sec-fetch-site"] &&
			!["same-origin", "none"].includes(String(req.headers["sec-fetch-site"]))
		)
			return json(403);
		for (const [k, v] of sessions) if (v <= now) sessions.delete(k);
		const id = token(req);
		const describe = (until: number) =>
			json(200, { expires: until, releases: payloads.map((p) => p.info) });
		if (req.method === "POST" && (url === "/access" || url === "/logout")) {
			if (req.headers.origin !== origin) return json(403);
			if (url === "/logout") {
				sessions.delete(id);
				res.setHeader("Set-Cookie", ticket("", 0));
				return json(200);
			}
			const peer = req.headers["x-vodloot-peer"] ?? req.socket.remoteAddress;
			if (typeof peer !== "string" || !isIP(peer)) return json(403);
			if (limit(peer, now)) {
				res.setHeader("Retry-After", "300");
				return json(429);
			}
			if (req.headers["content-type"]?.split(";")[0] !== "application/json")
				return json(415);
			if (Number(req.headers["content-length"]) > 256) return json(413);
			let text = "";
			for await (const chunk of req) {
				if (text.length + chunk.length > 256) return json(413);
				text += chunk.toString("utf8");
			}
			let code: unknown;
			try {
				code = JSON.parse(text)?.code;
			} catch {
				return json(400);
			}
			if (typeof code !== "string" || !/^[a-z0-9 -]{20,32}$/i.test(code))
				return json(401);
			const normalized = code.replace(/[ -]/g, "").toUpperCase();
			if (
				normalized.length !== 20 ||
				!timingSafeEqual(hash(normalized), Buffer.from(verifier, "hex"))
			)
				return json(401);
			if (Date.now() >= expires) return json(410);
			attempts.delete(peer);
			sessions.delete(id);
			if (sessions.size >= 20) return json(429);
			const value = randomBytes(32).toString("hex");
			const until = Math.min(now + 3600000, expires);
			sessions.set(hash(value).toString("hex"), until);
			res.setHeader(
				"Set-Cookie",
				ticket(value, Math.floor((until - now) / 1000)),
			);
			return describe(until);
		}
		if (req.method !== "GET") return json(405);
		const installer = payloads.find((p) => url === `/files/${p.info.name}`);
		if (!installer && url !== "/session") return json(404);
		const until = sessions.get(id);
		if (!until) return json(401);
		if (!installer) return describe(until);
		if (transfers >= 3 || total >= 32) return json(429);
		transfers++;
		total++;
		res.once("close", () => {
			transfers--;
		});
		installer.send(res);
	}
	return {
		handler: (req: IncomingMessage, res: ServerResponse) => {
			void serve(req, res).catch(() => {
				if (!res.headersSent) res.writeHead(400);
				res.end();
			});
		},
		close: () => {
			sessions.clear();
			for (const p of payloads) p.close();
		},
	};
}
