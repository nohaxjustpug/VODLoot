// The tester-facing proxy may only reach the account listener. The separate
// private SSH port retains the owner's sign-in without public password access.
import { createHash, X509Certificate } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { once } from "node:events";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { createServer, get } from "node:https";
import { isIP } from "node:net";
import { join } from "node:path";
import { desktopInstaller, macInstaller } from "../server/distribution.ts";
import { startHost } from "../server/host.ts";
import {
	markOperatorConnection,
	operatorConnection,
	privateOrigin,
} from "../server/local-origin.ts";
import { localTls } from "../server/workspace.ts";
import { checkPair } from "./issuer-recovery.ts";
const origin = "https://app.vodloot.com";

export function validateManifest(
	manifest: unknown,
	publicKey: Buffer,
	platform: "windows" | "mac" = "windows",
) {
	const name =
		platform === "mac"
			? /^VODLoot-\d+\.\d+\.\d+-arm64\.dmg$/
			: /^VODLoot-\d+\.\d+\.\d+-x64\.exe$/;
	if (
		!manifest ||
		typeof manifest !== "object" ||
		!(
			"name" in manifest &&
			typeof manifest.name === "string" &&
			name.test(manifest.name)
		) ||
		!(
			"sha256" in manifest &&
			typeof manifest.sha256 === "string" &&
			/^[a-f0-9]{64}$/.test(manifest.sha256)
		) ||
		!(
			"bytes" in manifest &&
			typeof manifest.bytes === "number" &&
			Number.isSafeInteger(manifest.bytes) &&
			manifest.bytes > 0 &&
			manifest.bytes <= 512 * 1024 ** 2
		) ||
		!(
			"keyHash" in manifest &&
			manifest.keyHash === createHash("sha256").update(publicKey).digest("hex")
		) ||
		!("origin" in manifest && manifest.origin === origin)
	)
		throw Error("Desktop release or account identity mismatch.");
	return {
		name: manifest.name,
		sha256: manifest.sha256,
		bytes: manifest.bytes,
	};
}

function trusted(path: string, folder = false) {
	const st = lstatSync(path);
	if (
		st.uid !== 0 ||
		st.mode & 0o022 ||
		realpathSync(path) !== path ||
		(folder ? !st.isDirectory() : !st.isFile() || st.nlink !== 1)
	)
		throw Error("Check ownership of the approved release.");
	return st;
}

// Pre-release hosting never inspects staged installer directories.
export function configureAccounts(base: string) {
	const identity = join(base, "identity");
	const pin = join(identity, "public.pem");
	trusted(pin);
	checkPair(join(identity, "issuer.pem"), pin);
	const certificate = join(identity, "cert.pem");
	trusted(certificate);
	const tls = new X509Certificate(readFileSync(certificate));
	if (
		!tls.checkHost("localhost") ||
		!tls.checkIP("127.0.0.1") ||
		Date.parse(tls.validFrom) > Date.now() ||
		Date.parse(tls.validTo) < Date.now() + 86400000
	)
		throw Error(
			"Renew and verify the private HTTPS identity before continuing.",
		);
	process.env.VODLOOT_PRIVATE_ORIGIN = origin;
	delete process.env.VODLOOT_WINDOWS_INSTALLER;
	delete process.env.VODLOOT_WINDOWS_SHA256;
	delete process.env.VODLOOT_MAC_INSTALLER;
	delete process.env.VODLOOT_MAC_SHA256;
	return readFileSync(pin);
}

export function configureHosted(base: string, root: string) {
	const publicKey = configureAccounts(base);
	function approved(platform: "windows" | "mac") {
		const directory = join(base, `approved-${platform}`);
		trusted(directory, true);
		const manifest = join(directory, "release.json");
		if (trusted(manifest).size > 1024)
			throw Error("Unexpected release metadata.");
		const info = validateManifest(
			JSON.parse(readFileSync(manifest, "utf8")),
			publicKey,
			platform,
		);
		const path = join(directory, info.name);
		if (trusted(path).size !== info.bytes)
			throw Error("Verify the release size.");
		return { path, info };
	}
	const windows = approved("windows");
	const mac = approved("mac");
	process.env.VODLOOT_WINDOWS_INSTALLER = windows.path;
	process.env.VODLOOT_WINDOWS_SHA256 = windows.info.sha256;
	process.env.VODLOOT_MAC_INSTALLER = mac.path;
	process.env.VODLOOT_MAC_SHA256 = mac.info.sha256;
	const file = desktopInstaller(root);
	if (!file?.windows) throw Error("Windows release verification failed.");
	file.close();
	const image = macInstaller(root);
	if (!image) throw Error("Mac release verification failed.");
	image.close();
	return { installer: windows.info, macInstaller: mac.info };
}

// A staged file alone must never open enrollment. Probe the pinned, local
// account listener and require the same installer and exact feature set.
export async function verifyRunningBeta(
	approved: ReturnType<typeof configureHosted>,
	ca: Buffer,
	port = 44241,
) {
	if (!approved?.installer || !approved?.macInstaller)
		throw Error("Both approved beta releases are required.");
	const response = await new Promise<import("node:http").IncomingMessage>(
		(resolve, reject) => {
			get(
				{
					hostname: "127.0.0.1",
					port,
					servername: "localhost",
					ca,
					headers: { host: "app.vodloot.com", "sec-fetch-site": "same-origin" },
					agent: false,
					signal: AbortSignal.timeout(5000),
					path: "/api/workspace-mode",
				},
				resolve,
			).on("error", reject);
		},
	);
	let content = "";
	for await (const chunk of response) {
		content += chunk;
		if (content.length > 2048) throw Error("Unexpected service response.");
	}
	if (
		response.statusCode !== 200 ||
		!isDeepStrictEqual(JSON.parse(content), {
			privateAccounts: true,
			licensing: true,
			...approved,
		})
	)
		throw Error(
			"The running account service does not match the approved beta.",
		);
}

export async function startHosted(
	port = 44241,
	operatorPort = 44238,
	mode: "serve-accounts" | "serve-hosted" = "serve-accounts",
) {
	const accountsOnly = mode === "serve-accounts";
	const releases = [
		process.env.VODLOOT_WINDOWS_INSTALLER,
		process.env.VODLOOT_WINDOWS_SHA256,
		process.env.VODLOOT_MAC_INSTALLER,
		process.env.VODLOOT_MAC_SHA256,
	];
	if (
		privateOrigin() !== origin ||
		!process.env.VODLOOT_LICENSE_KEY ||
		process.env.FIRSTCUT_BILLING !== "off" ||
		(accountsOnly
			? releases.some((value) => value !== undefined)
			: mode !== "serve-hosted" || !releases.every(Boolean))
	)
		throw Error("Verify the account service, release and billing mode.");
	// Caddy overwrites the incoming header with its socket peer. Use only
	// for short-lived throttling. Identity and access never rely on it.
	const starts = new Map<string, number[]>();
	const web = await startHost(port, undefined, "native", (req) => {
		const admin = operatorConnection(req);
		if (
			req.headers.host !== (admin ? "localhost:44240" : "app.vodloot.com") ||
			req.headersDistinct.host?.length !== 1 ||
			(req.headersDistinct.origin?.length ?? 0) > 1
		)
			return false;
		const path = req.url?.split("?")[0];
		// Outstanding tester links must stay dormant until paired delivery is enabled.
		if (accountsOnly && path === "/api/account/register") return false;
		if (admin || req.method !== "POST" || path !== "/api/account/device/start")
			return true;
		const peer = req.headers["x-vodloot-peer"];
		if (typeof peer !== "string" || !isIP(peer)) return false;
		const now = Date.now();
		for (const [address, times] of starts) {
			while (times.length && times[0] <= now - 600000) times.shift();
			if (!times.length) starts.delete(address);
		}
		const history = starts.get(peer) ?? [];
		if (history.length >= 10 || (!history.length && starts.size >= 512))
			return 429;
		history.push(now);
		starts.set(peer, history);
		return true;
	});
	const admin = createServer(
		{
			...localTls(),
			minVersion: "TLSv1.2",
			requestTimeout: 30000,
			headersTimeout: 10000,
		},
		(req, res) => {
			markOperatorConnection(req);
			web.httpServer.emit("request", req, res);
		},
	);
	try {
		admin.listen(operatorPort, "127.0.0.1");
		await once(admin, "listening");
	} catch (error) {
		await web.close();
		throw error;
	}
	return {
		httpServer: web.httpServer,
		admin,
		async close() {
			const closed = once(admin, "close");
			admin.close();
			await closed;
			await web.close();
		},
	};
}
