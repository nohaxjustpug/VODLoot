import { auditOperation } from "./server/operations.ts";
import { recordingWorkPrefix } from "./server/recording-work.ts";
import { realpathSync, readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { resolve, sep } from "node:path";
import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";
import { accountDirectory, createAccounts } from "./server/accounts.ts";
import { handleRecording, handleProgress } from "./server/transcribe.ts";

function json(res: ServerResponse, status: number, body: object) {
	res.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
	});
	res.end(JSON.stringify(body));
}

function localWorkspace(server: PreviewServer | ViteDevServer) {
	const root = realpathSync(server.config.root);
	const privateMode = process.env.FIRSTCUT_PRIVATE_ACCOUNTS === "1";
	let accounts: ReturnType<typeof createAccounts> | undefined;
	let tempPrefix: string | undefined;
	if (privateMode) {
		const directory = accountDirectory(root);
		tempPrefix = recordingWorkPrefix(directory);
		accounts = createAccounts(directory);
		accounts.recoverTranscriptions();
		server.httpServer?.once("close", () => accounts?.close());
	}
	server.middlewares.use((req, res, next) => {
		const path = req.url?.split("?")[0];
		if (privateMode) auditOperation(req.method, path, res);
		if (path === "/api/workspace-mode") {
			if (req.method !== "GET")
				return json(res, 405, { error: "Use GET to read the workspace mode." });
			return json(res, 200, { privateAccounts: privateMode });
		}
		if (path?.startsWith("/api/account/")) {
			if (!accounts)
				return json(res, 404, {
					error: "Accounts are available in the private workspace.",
				});
			void accounts.handle(req, res);
			return;
		}
		if (path !== "/api/transcribe" && path !== "/api/transcribe/progress")
			return next();
		const ownerId = accounts?.userId(req) ?? undefined;
		if (accounts && !ownerId)
			return json(res, 401, {
				error: "Sign in to transcribe in this workspace.",
			});
		if (accounts && req.headers["x-firstcut-account"] !== ownerId)
			return json(res, 412, {
				error: "Your signed-in account changed. Reload this workspace.",
			});
		const api = accounts;
		if (path === "/api/transcribe/progress")
			return handleProgress(
				req,
				res,
				ownerId,
				api && ownerId
					? (jobId) => api.transcriptionStatus(ownerId, jobId)
					: undefined,
			);
		const workspace =
			api && ownerId && tempPrefix
				? {
						ownerId,
						tempPrefix,
						begin: (jobId: string, storeProject: boolean) =>
							api.beginTranscription(ownerId, jobId, storeProject),
					}
				: undefined;
		void handleRecording(req, res, root, workspace).catch(() => {
			if (!res.headersSent && !res.destroyed)
				json(res, 500, {
					error: "Recording cleanup failed. Check temporary storage and retry.",
				});
		});
	});
}

function localTls() {
	const cert = process.env.FIRSTCUT_TLS_CERT;
	const key = process.env.FIRSTCUT_TLS_KEY;
	if (!cert && !key) return undefined;
	if (!cert || !key)
		throw new Error(
			"Set both FIRSTCUT_TLS_CERT and FIRSTCUT_TLS_KEY to use HTTPS.",
		);
	const keyPath = realpathSync(key);
	const root = realpathSync(resolve("."));
	if (keyPath.startsWith(root + sep))
		throw new Error("Keep the TLS private key outside the checkout.");
	return { cert: readFileSync(cert), key: readFileSync(keyPath) };
}
const https = localTls();

export default defineConfig({
	preview: { https },
	server: {
		https,
		fs: {
			deny: [
				".env",
				".env.*",
				"*.{crt,pem}",
				"**/.git/**",
				"**/.firstcut-private/**",
				"**/*.sqlite*",
			],
		},
	},
	plugins: [
		{
			name: "firstcut-local-workspace",
			configureServer: localWorkspace,
			configurePreviewServer: localWorkspace,
		},
	],
});
