// A root-owned unit explicitly selects the expected state. Never infer the
// approved mode from the port list, service responses or existing packages.
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { request } from "node:https";
import { isIPv4 } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { validateManifest } from "./hosted.ts";

type Download = { mode: "download"; ip: string; expires: number };
export type Profile = "private" | "accounts" | "paired" | Download;

function validDownload(profile: Download, now: number) {
	return (
		profile.mode === "download" &&
		isIPv4(profile.ip) &&
		!profile.ip.startsWith("0.") &&
		!profile.ip.startsWith("127.") &&
		Number(profile.ip.split(".")[0]) < 224 &&
		Number.isSafeInteger(profile.expires) &&
		profile.expires > now &&
		profile.expires <= now + 86400000
	);
}

export function healthProfile(input?: string, now = Date.now()): Profile {
	if (input === undefined) return "private";
	const download = /^download-([0-9.]{7,15})-(\d{13})$/.exec(input);
	if (download) {
		const profile: Download = {
			mode: "download",
			ip: download[1],
			expires: Number(download[2]),
		};
		assert(validDownload(profile, now), "Invalid installer address or expiry");
		return profile;
	}
	assert(
		input === "accounts" || input === "paired",
		"Unknown hosted monitoring mode",
	);
	return input;
}

const host = "app.vodloot.com";
const operator = "localhost:44240";
const modePath = "/api/workspace-mode";
const privateMode = { privateAccounts: true, licensing: true } as const;
const limit = 14 * 86400000;

export function serviceRoles(
	profile: Profile,
	state: (unit: string) => string,
	restarts: (unit: string) => string,
) {
	const healthy = (unit: string) =>
		state(unit) === "active" && restarts(unit) === "0";
	const original = "vodloot-issuer.service";
	if (profile === "private") return healthy(original);
	if (typeof profile === "object")
		return (
			validDownload(profile, Date.now()) &&
			healthy(original) &&
			healthy("vodloot-download.service") &&
			healthy("vodloot-delivery.service")
		);
	return (
		state(original) === "inactive" &&
		healthy("vodloot-beta.service") &&
		healthy("vodloot-edge.service")
	);
}

// ss -H -lntu. Only Caddy may accept external connections on the two web
// ports. In particular, an extra wildcard or IPv6 account socket fails.
export function listenerLayout(profile: Profile, output: string) {
	const open = output
		.trim()
		.split("\n")
		.map((line) => {
			const fields = line.trim().split(/\s+/);
			return { kind: fields[0], state: fields[1], addr: fields[4] };
		});
	if (open.some((s) => !s.addr)) return false;
	const port = (value: number) =>
		open.filter((s) => s.addr.endsWith(`:${value}`));
	const local = (n: number) => {
		const found = port(n);
		return (
			found.length === 1 &&
			found[0].kind === "tcp" &&
			found[0].state === "LISTEN" &&
			found[0].addr === `127.0.0.1:${n}`
		);
	};
	if (!local(44238)) return false;
	if (profile === "private")
		return [80, 443, 44241].every((n) => port(n).length === 0);
	if (typeof profile === "object") {
		const hosts = port(443);
		return (
			validDownload(profile, Date.now()) &&
			port(80).length === 0 &&
			port(44241).length === 0 &&
			hosts.length === 1 &&
			hosts[0].kind === "tcp" &&
			hosts[0].state === "LISTEN" &&
			hosts[0].addr === `${profile.ip}:443`
		);
	}
	return (
		local(44241) &&
		[80, 443].every((n) => {
			const found = port(n);
			return (
				found.length > 0 &&
				found.every(
					(s) =>
						s.kind === "tcp" &&
						s.state === "LISTEN" &&
						/^(\*|0\.0\.0\.0|\[::\]):/.test(s.addr),
				)
			);
		})
	);
}

// No signing key, installer reads or checkout state. Read only bounded,
// root-controlled release records that the hosted service itself requires.
function trusted(path: string, directory = false) {
	const st = lstatSync(path);
	assert(st.uid === 0 && !(st.mode & 0o022) && realpathSync(path) === path);
	assert(directory ? st.isDirectory() : st.isFile() && st.nlink === 1);
	return st;
}
export function pairedMetadata(base: string) {
	const key = join(base, "identity", "public.pem");
	assert(trusted(key).size < 4096);
	const pub = readFileSync(key);
	const read = (platform: "windows" | "mac") => {
		const directory = join(base, `approved-${platform}`);
		trusted(directory, true);
		const path = join(directory, "release.json");
		assert(trusted(path).size <= 1024);
		const info = validateManifest(
			JSON.parse(readFileSync(path, "utf8")),
			pub,
			platform,
		);
		assert.equal(trusted(join(directory, info.name)).size, info.bytes);
		return info;
	};
	return { installer: read("windows"), macInstaller: read("mac") };
}

type Target = {
	port: number;
	authority: string;
	ca?: Buffer;
	gateway?: boolean;
};
async function probe(target: Target, path: string, expected: number) {
	const response = await new Promise<import("node:http").IncomingMessage>(
		(resolve, reject) => {
			request(
				{
					hostname: "127.0.0.1",
					port: target.port,
					servername: target.gateway ? host : "localhost",
					headers: { host: target.authority, "sec-fetch-site": "same-origin" },
					ca: target.ca,
					minVersion: "TLSv1.2",
					rejectUnauthorized: true,
					path,
					agent: false,
					signal: AbortSignal.timeout(5500),
				},
				resolve,
			)
				.on("error", reject)
				.end();
		},
	);
	try {
		assert.equal(response.statusCode, expected);
		const tls = response.socket;
		assert(tls instanceof TLSSocket && tls.authorized);
		const peer = tls.getPeerX509Certificate();
		assert(peer && Date.parse(peer.validTo) - Date.now() > limit);
		if (!target.gateway) {
			assert(target.ca && peer.raw.equals(new X509Certificate(target.ca).raw));
		} else if (path === modePath) {
			assert.equal(
				response.headers["strict-transport-security"],
				"max-age=86400",
			);
			assert.equal(
				response.headers["cross-origin-opener-policy"],
				"same-origin",
			);
			assert.equal(response.headers.server, undefined);
		}
		assert.equal(response.headers["set-cookie"], undefined);
		let raw = "";
		for await (const chunk of response) {
			raw += chunk;
			assert(raw.length < 1024);
		}
		return raw;
	} finally {
		response.destroy();
	}
}

export async function verifyHealth(
	ca: Buffer,
	port = 44238,
	authority = operator,
) {
	const result = await probe({ port, authority, ca }, modePath, 200);
	assert.deepEqual(JSON.parse(result), privateMode);
}

export async function verifyHostedHealth(
	profile: "accounts" | "paired",
	ca: Buffer,
	releases: ReturnType<typeof pairedMetadata> | undefined,
	ports: { owner: number; app: number; edge: number; edgeCA?: Buffer } = {
		owner: 44238,
		app: 44241,
		edge: 443,
	},
) {
	assert(
		profile === "paired"
			? releases?.installer && releases.macInstaller
			: releases === undefined,
	);
	const expected = { ...privateMode, ...releases };
	const owner = { port: ports.owner, authority: operator, ca };
	const app = { port: ports.app, authority: host, ca };
	// With no fixture CA, this checks the gateway certificate through Node's
	// trusted roots. The TCP destination stays loopback even with public SNI.
	const edge = {
		port: ports.edge,
		authority: host,
		gateway: true,
		ca: ports.edgeCA,
	};
	const denied = profile === "paired" ? 403 : 404;
	await Promise.all([
		verifyHealth(ca, ports.owner),
		probe({ ...owner, authority: host }, modePath, 403),
		probe({ ...app, authority: operator }, modePath, 403),
		...[app, edge].map(async (target) => {
			const reply = await probe(target, modePath, 200);
			assert.deepEqual(JSON.parse(reply), expected);
		}),
		probe(edge, "/api/account/owner", 404),
		probe(edge, "/api/account/installer", denied),
		probe(edge, "/api/account/installer/mac", denied),
		probe(edge, "/api/billing/webhook", 404),
		probe(edge, "/api/transcribe/queue", 404),
	]);
}
