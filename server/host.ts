import { once } from "node:events";
import { readdirSync, readFileSync, realpathSync, statfsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import { extname, join, sep } from "node:path";
import { accountDirectory, type createAccounts } from "./accounts.ts";
import { serveBackground } from "./backgrounds.ts";
import type { Provider } from "./billing.ts";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
import type { LicenseOptions } from "./licensing.ts";
import { localOrigin, privateOrigin } from "./local-origin.ts";
import { checkSpeechSetup } from "./transcribe.ts";
import { localTls, workspace } from "./workspace.ts";

const types: Record<string, string> = {
	".js": "text/javascript",
	".css": "text/css",
	".html": "text/html",
	".png": "image/png",
	".svg": "image/svg+xml",
	".txt": "text/plain",
};

export function assets(root: string) {
	const dir = realpathSync(join(root, "dist"));
	if (dir !== join(root, "dist")) throw Error("Use a local production build.");
	const files = new Map<string, { type: string; data: Buffer }>();
	for (const name of [
		"index.html",
		"third-party.txt",
		"vodloot.svg",
		"vodloot-icon.png",
		"vodloot-preview.png",
		...readdirSync(join(dir, "assets"))
			.filter((file) => /^[a-z0-9_-]+\.(js|css)$/i.test(file))
			.map((file) => `assets/${file}`),
	]) {
		const path = realpathSync(join(dir, name));
		if (!path.startsWith(dir + sep)) throw Error("Invalid asset directory.");
		files.set(name === "index.html" ? "/" : `/${name}`, {
			type: types[extname(name)],
			data: readFileSync(path),
		});
	}
	return files;
}

// Standalone rehearsal service. No Vite source serving, proxy trust or public listener.
export async function startHost(
	port = 0,
	provider?: Provider,
	audio: "native" | "portable" = "portable",
	additionalGuard?: (request: IncomingMessage) => boolean | 429,
	options?: LicenseOptions,
	desktopTls?: { key: string | Buffer; cert: Buffer },
	sealedDesktop?: ReturnType<typeof createAccounts>,
	desktopMedia?: (req: IncomingMessage, res: ServerResponse) => void,
) {
	const origin = privateOrigin();
	if (
		sealedDesktop &&
		(!desktopTls ||
			provider ||
			audio !== "portable" ||
			process.env.FIRSTCUT_BILLING !== "off")
	)
		throw Error("Invalid encrypted desktop session.");
	if (
		desktopTls &&
		((process.platform !== "win32" &&
			!(sealedDesktop && process.platform === "darwin")) ||
			origin ||
			!additionalGuard ||
			!options ||
			options.signingKey ||
			process.env.VODLOOT_LICENSE_KEY)
	)
		throw Error(
			"An in-memory identity requires an isolated desktop workspace.",
		);
	process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
	if (audio === "portable") process.env.FIRSTCUT_PORTABLE_AUDIO = "1";
	const root = realpathSync(process.cwd());
	const dir = sealedDesktop ? undefined : accountDirectory(root);
	if (dir && process.platform !== "win32") assertEncryptedVolume(dir);
	if (!(options ? options.signingKey : process.env.VODLOOT_LICENSE_KEY))
		await checkSpeechSetup(join(root, ".tools", "speech"));
	const disk = dir && statfsSync(dir);
	if (disk && disk.bavail * disk.bsize < 4 * 1024 ** 3)
		throw Error("Provide at least 4 GiB of free workspace disk space.");
	const files = assets(root);
	const httpServer = createServer({
		...(desktopTls ?? localTls()),
		minVersion: "TLSv1.2",
		requestTimeout: 600000,
		headersTimeout: 15000,
	});
	let handle: ReturnType<typeof workspace> | undefined;
	httpServer.on("request", (req, res) => {
		const admitted = !!localOrigin(req) && (additionalGuard?.(req) ?? true);
		if (admitted === 429) {
			res
				.writeHead(429, {
					"Content-Type": "application/json",
					"Cache-Control": "no-store",
					"Retry-After": "600",
				})
				.end(
					JSON.stringify({
						error: "Too many link codes. Wait ten minutes and try again.",
					}),
				);
			return;
		}
		if (!admitted) {
			res.writeHead(403).end();
			return;
		}
		if (!handle) return res.writeHead(503).end();
		if (sealedDesktop && req.url?.startsWith("/backgrounds/"))
			return serveBackground(join(root, "dist", "backgrounds"), req, res);
		if (
			sealedDesktop &&
			desktopMedia &&
			req.url?.startsWith("/api/desktop/media/")
		)
			return desktopMedia(req, res);
		handle(req, res, () => {
			const asset = files.get(req.url?.split("?")[0] ?? "");
			if (!asset || !["GET", "HEAD"].includes(req.method ?? "")) {
				res.writeHead(404).end();
				return;
			}
			res.writeHead(200, {
				"Content-Type": asset.type,
				"Cache-Control": "no-cache",
			});
			res.end(req.method === "HEAD" ? undefined : asset.data);
		});
	});
	httpServer.listen(port, "127.0.0.1");
	await once(httpServer, "listening");
	try {
		handle = workspace(
			root,
			httpServer,
			false,
			provider,
			options,
			sealedDesktop,
		);
	} catch (error) {
		httpServer.close();
		throw error;
	}
	return {
		httpServer,
		close: async () => {
			const closing = once(httpServer, "close");
			httpServer.close();
			await closing;
		},
	};
}
