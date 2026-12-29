import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { request } from "node:https";
import { isIP } from "node:net";
import { join } from "node:path";
import type { openPasskeys } from "./admin-passkeys.ts";
import type { InviteSender } from "./invite-mail.ts";
import type { Outcome, openForms } from "./admin-forms.ts";

type Result = { status: number; data: object; cookie?: string };
type Call = (
	path: string,
	method: string,
	body: Buffer,
	cookie: string,
	id: string,
) => Promise<Result>;
type Gate = {
	until: number;
	stage: "register" | "authenticate" | "login" | "owner";
	id: string;
	cookie: string;
	busy?: boolean;
};
const host = "admin.vodloot.com";
const cookieName = "__Host-vl_admin";
const owner = "/api/account/owner";
const login = "/api/account/login";
const logout = "/api/account/logout";
const session = "/api/account/session";
const allowed = new Set([
	`GET ${owner}`,
	`GET ${session}`,
	`POST ${logout}`,
	`POST ${owner}/verify`,
	...["GET ", "POST "].flatMap((method) => [
		`${method + owner}/testers`,
		`${method + owner}/requests`,
	]),
]);
const empty = Buffer.alloc(0);

export function privateOwner(ca: Buffer, port = 44242): Call {
	return (path, method, body, cookie, id) =>
		new Promise((resolve, reject) => {
			const req = request(
				{
					hostname: "127.0.0.1",
					servername: "localhost",
					port,
					ca,
					rejectUnauthorized: true,
					minVersion: "TLSv1.2",
					agent: false,
					signal: AbortSignal.timeout(15000),
					method,
					path,
					headers: {
						host: "localhost:44240",
						origin: "https://localhost:44240",
						"sec-fetch-site": "same-origin",
						...(method === "POST"
							? {
									"content-type": "application/json",
									"content-length": body.length,
								}
							: {}),
						...(cookie ? { cookie } : {}),
						...(id ? { "x-firstcut-account": id } : {}),
					},
				},
				(res) => {
					const chunks: Buffer[] = [];
					let size = 0;
					res.on("error", reject);
					res.on("data", (buf: Buffer) => {
						size += buf.length;
						if (size > 4194304) res.destroy(new Error("Response too large."));
						else chunks.push(buf);
					});
					res.on("end", () => {
						try {
							const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
							if (!data || typeof data !== "object") throw Error();
							resolve({
								status: res.statusCode ?? 502,
								data,
								cookie: res.headers["set-cookie"]?.[0]?.split(";")[0],
							});
						} catch {
							reject(Error("Invalid owner response."));
						}
					});
				},
			);
			req.on("error", reject);
			req.end(body);
		});
}

function fail(status = 403): never {
	throw Object.assign(Error("Request not accepted."), { status });
}
async function read(req: IncomingMessage, limit: number) {
	if (req.method !== "POST") return empty;
	if (
		!/^application\/json(?:;\s*charset=utf-8)?$/i.test(
			req.headers["content-type"] ?? "",
		) ||
		req.headers["content-encoding"]
	)
		fail(415);
	const parts: Buffer[] = [];
	let bytes = 0;
	for await (const part of req) {
		bytes += part.length;
		if (bytes > limit) fail(413);
		parts.push(part);
	}
	return Buffer.concat(parts);
}
function parse(raw: Buffer) {
	try {
		const v = JSON.parse(raw.toString("utf8"));
		if (v && typeof v === "object" && !Array.isArray(v)) return v;
	} catch {}
	fail(400);
}
function reply(res: ServerResponse, status: number, body: object = {}) {
	res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
	res.end(JSON.stringify(body));
}
function setCookie(res: ServerResponse, token: string, seconds: number) {
	res.setHeader(
		"Set-Cookie",
		cookieName +
			"=" +
			token +
			"; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
			seconds,
	);
}

export function createAdmin({
	forms,
	keys,
	assets,
	call,
	sendInvite,
}: {
	sendInvite?: InviteSender;
	forms: ReturnType<typeof openForms>;
	keys: ReturnType<typeof openPasskeys>;
	assets: string;
	call: Call;
}) {
	const staticFiles = new Map(
		[
			["/", "index.html", "text/html; charset=utf-8"],
			["/admin.js", "admin.js", "text/javascript"],
			["/admin.css", "admin.css", "text/css"],
			["/vodloot.svg", "vodloot.svg", "image/svg+xml"],
		].map(([url, name, type]) => [
			url,
			{ type, data: readFileSync(join(assets, name)) },
		]),
	);
	const gates = new Map<string, Gate>();
	const rates = new Map<string, { until: number; n: number }>();
	function limit(key: string, max: number) {
		const now = Date.now();
		let item = rates.get(key);
		if (!item || item.until <= now) {
			if (rates.size >= 4096) {
				for (const [k, v] of rates) if (v.until <= now) rates.delete(k);
				if (rates.size >= 4096) fail(429);
			}
			item = { until: now + 60000, n: 0 };
			rates.set(key, item);
		}
		if (++item.n > max) fail(429);
	}
	function issue(
		res: ServerResponse,
		token: string,
		stage: Gate["stage"],
		seconds: number,
		id = "",
		cookie = "",
	) {
		gates.set(token, { stage, id, cookie, until: Date.now() + 1000 * seconds });
		setCookie(res, token, seconds);
	}
	async function route(req: IncomingMessage, res: ServerResponse) {
		const path = req.url ?? "",
			method = req.method ?? "";
		const peer = req.headers["x-vodloot-peer"];
		if (
			req.socket.remoteAddress !== "127.0.0.1" ||
			req.headers.host !== host ||
			typeof peer !== "string" ||
			!isIP(peer) ||
			[
				"host",
				"cookie",
				"origin",
				"sec-fetch-site",
				"content-type",
				"x-firstcut-account",
				"x-webhook-signature",
				"x-vodloot-peer",
			].some((k) => (req.headersDistinct[k]?.length ?? 0) > 1)
		)
			fail();
		if (path === "/hooks/netlify" && method === "POST") {
			limit(`form:${peer}`, 120);
			const sig = req.headers["x-webhook-signature"];
			if (typeof sig !== "string") fail(401);
			forms.ingest(await read(req, 65536), sig);
			return reply(res, 200);
		}
		const asset = staticFiles.get(path);
		if (asset && (method === "GET" || method === "HEAD")) {
			res.writeHead(200, { "Content-Type": asset.type });
			res.end(method === "GET" ? asset.data : undefined);
			return;
		}
		if (
			(method === "POST" || req.headers.origin !== undefined) &&
			req.headers.origin !== `https://${host}`
		)
			fail();
		if (req.headers["sec-fetch-site"] !== "same-origin") fail();
		const matches = (req.headers.cookie ?? "")
			.split(/;\s*/)
			.filter((item) => item.startsWith(`${cookieName}=`));
		const token =
			matches.length === 1 ? matches[0].slice(cookieName.length + 1) : "";
		for (const [k, g] of gates) if (g.until <= Date.now()) gates.delete(k);
		const gate = gates.get(token);
		if (path === "/api/workspace-mode" && method === "GET")
			return reply(res, 200, { privateAccounts: true, licensing: true });
		if (path === "/auth/state" && method === "GET")
			return reply(res, 200, { login: gate?.stage === "login" });
		if (path === session && method === "GET" && gate?.stage !== "owner")
			return reply(res, 200, { account: null, usage: null });
		if (path === "/auth/options" && method === "POST") {
			limit(`options:${peer}`, 15);
			limit("options", 100);
			if (gate?.stage === "owner") fail(409);
			const { code } = parse(await read(req, 256));
			if (gates.size >= 256) fail(429);
			const next = randomBytes(32).toString("hex");
			const options = await keys.begin(next, code).catch(() => fail());
			if (gate) gates.delete(token);
			issue(res, next, options.mode, 120);
			return reply(res, 200, options);
		}
		if (path === "/auth/finish" && method === "POST") {
			if (!gate || (gate.stage !== "register" && gate.stage !== "authenticate"))
				fail();
			gates.delete(token);
			await keys
				.finish(token, parse(await read(req, 32768)))
				.catch(() => fail());
			const registered = gate.stage === "register";
			if (registered) setCookie(res, "", 0);
			else issue(res, randomBytes(32).toString("hex"), "login", 180);
			return reply(res, 200, { registered });
		}
		if (path === login && method === "POST") {
			if (!gate || gate.stage !== "login" || gate.busy) fail();
			limit(`login:${peer}`, 5);
			limit("login", 25);
			gate.busy = true;
			try {
				const body = await read(req, 2048);
				const { email, password } = parse(body);
				if (typeof email !== "string" || typeof password !== "string")
					fail(400);
				if (gate.until <= Date.now() || gates.get(token) !== gate) fail();
				const result = await call(
					login,
					"POST",
					Buffer.from(JSON.stringify({ email, password })),
					"",
					"",
				);
				const { account } = result.data as {
					account?: { owner?: boolean; id: string };
				};
				if (
					result.status !== 200 ||
					account?.owner !== true ||
					typeof account.id !== "string" ||
					!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
						account.id,
					) ||
					typeof result.cookie !== "string" ||
					!/^vodloot_license_session=[0-9a-f]{64}$/.test(result.cookie)
				) {
					if (result.status === 200 && result.cookie && account?.id)
						await call(
							logout,
							"POST",
							Buffer.from("{}"),
							result.cookie,
							account.id,
						).catch(() => {});
					fail(result.status === 429 ? 429 : 403);
				}
				if (gates.get(token) !== gate || gate.until <= Date.now()) fail();
				gates.delete(token);
				issue(
					res,
					randomBytes(32).toString("hex"),
					"owner",
					3600,
					account.id,
					result.cookie,
				);
				return reply(res, 200, result.data);
			} finally {
				gate.busy = false;
			}
		}
		if (!allowed.has(`${method} ${path}`)) fail(404);
		if (!gate || gate.stage !== "owner") fail(401);
		if (path !== session && req.headers["x-firstcut-account"] !== gate.id)
			fail(412);
		const input = await read(req, path === `${owner}/requests` ? 8192 : 2048);
		const check = () => {
			if (gates.get(token) !== gate || gate.until <= Date.now()) fail(401);
		};
		check();
		if (path === logout) {
			gates.delete(token);
			setCookie(res, "", 0);
			await call(path, method, input, gate.cookie, gate.id).catch(() => {});
			return reply(res, 200);
		}
		const inbox = path === `${owner}/requests`;
		const result = inbox
			? await call(`${owner}/testers`, "GET", empty, gate.cookie, gate.id)
			: await call(path, method, input, gate.cookie, gate.id);
		check();
		if (path === session) {
			const user = (result.data as { account?: { id: string; owner: boolean } })
				.account;
			if (
				result.status !== 200 ||
				user?.owner !== true ||
				user.id !== gate.id
			) {
				gates.delete(token);
				setCookie(res, "", 0);
				return reply(res, 200, { account: null, usage: null });
			}
		}
		if (result.status !== 200) fail(result.status);
		if (path === `${owner}/verify`) {
			if (
				typeof result.cookie !== "string" ||
				!/^vodloot_license_session=[0-9a-f]{64}$/.test(result.cookie)
			)
				fail(502);
			gates.delete(token);
			issue(
				res,
				randomBytes(32).toString("hex"),
				"owner",
				Math.max(1, Math.floor((gate.until - Date.now()) / 1000)),
				gate.id,
				result.cookie,
			);
		}
		if (!inbox) return reply(res, 200, result.data);
		type Roster = {
			ready: boolean;
			testers: {
				email: string;
				status: string;
				expiresAt: number | null;
				ref: string;
			}[];
		};
		function roster(response: Result) {
			if (response.status !== 200) fail(response.status);
			const rows = (response.data as Roster).testers;
			if (!Array.isArray(rows)) fail(502);
			return new Map(rows.map((t) => [t.email, t]));
		}
		let access = roster(result);
		if (method === "POST") {
			const changes = parse(input);
			if (changes.invite === true) {
				if (!sendInvite || (result.data as Roster).ready !== true) fail(503);
				const { invite: _, ...edit } = changes;
				limit("invites", 20);
				const reservation = forms.reserve(
					edit,
					new Map([...access].map(([email, row]) => [email, row.status])),
				);
				const { email, attempt } = reservation;
				const testers = async (value?: object) => {
					check();
					const response = await call(
						`${owner}/testers`,
						value ? "POST" : "GET",
						value ? Buffer.from(JSON.stringify(value)) : empty,
						gate.cookie,
						gate.id,
					);
					check();
					return response;
				};
				let outcome: Outcome = "failed";
				try {
					const issued = await testers({ action: "create", email });
					if (issued.status !== 200) fail(issued.status);
					const { link, expiresAt, ok } = issued.data as {
						link: string;
						expiresAt: number;
						ok: boolean;
					};
					if (
						ok !== true ||
						typeof link !== "string" ||
						!/^https:\/\/app\.vodloot\.com\/#tester\/[a-zA-Z0-9_-]{43}$/.test(
							link,
						) ||
						!Number.isSafeInteger(expiresAt) ||
						expiresAt <= Date.now() ||
						expiresAt > Date.now() + 86400000
					)
						fail(502);
					// The link never enters the browser, the log or the requests database.
					// Only an explicit provider acceptance sets the sent timestamp.
					outcome = "unknown";
					const receipt = await sendInvite({
						email,
						link,
						expiresAt,
						attempt,
					}).catch(() => "unknown");
					if (receipt === "sent" || receipt === "failed") outcome = receipt;
					if (outcome === "failed") {
						// Only undo this rejected issuance. Never withdraw a newer
						// replacement, a redeemed grant, or a possibly delivered email.
						const row = roster(await testers()).get(email);
						if (
							row?.status === "pending" &&
							row.expiresAt === expiresAt &&
							row.ref
						)
							await testers({ action: "cancel", email, ref: row.ref });
					}
				} finally {
					forms.settle(reservation, outcome);
				}
				// A session may have expired while waiting for the mail provider.
				access = roster(await testers());
			} else forms.update(changes);
		}
		const { requests, lastReceived } = forms.list();
		return reply(res, 200, {
			requests: requests.map((row) => ({
				...row,
				access:
					row.program === "testers"
						? (access.get(row.email)?.status ?? null)
						: null,
			})),
			lastReceived,
			emailEnabled: Boolean(sendInvite),
			emailReady: Boolean(sendInvite) && (result.data as Roster).ready === true,
		});
	}
	return (req: IncomingMessage, res: ServerResponse) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("Referrer-Policy", "same-origin");
		res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
		res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
		);
		res.setHeader("X-Frame-Options", "DENY");
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("X-Robots-Tag", "noindex, nofollow");
		void route(req, res).catch((err) => {
			if (res.headersSent) return res.destroy();
			const status = [
				400, 401, 403, 404, 409, 412, 428, 413, 415, 429, 502,
			].includes(err?.status)
				? err.status
				: 503;
			reply(res, status, {
				error:
					status === 429
						? "Please wait before trying again."
						: "Could not confirm this request.",
			});
		});
	};
}
