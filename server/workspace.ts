import type { EventEmitter } from "node:events";
import { readFileSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve, sep } from "node:path";
import { accountDirectory, createAccounts } from "./accounts.ts";
import type { Provider } from "./billing.ts";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
import { localCertificate } from "./local-certificate.ts";
import { isTls, localOrigin } from "./local-origin.ts";
import { auditOperation } from "./operations.ts";
import { openOperations } from "./owner-metrics.ts";
import { portableAudio } from "./portable.ts";
import { recordingQueue } from "./recording-queue.ts";
import { recordingWorkPrefix } from "./recording-work.ts";
import { handleProgress, handleRecording } from "./transcribe.ts";

function json(res: ServerResponse, status: number, body: object) {
	res.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
	});
	res.end(JSON.stringify(body));
}

export function workspace(
	root: string,
	httpServer: EventEmitter | null,
	dev = false,
	provider?: Provider,
) {
	const privateMode = process.env.FIRSTCUT_PRIVATE_ACCOUNTS === "1";
	let accounts: ReturnType<typeof createAccounts> | undefined;
	let tempPrefix: string | undefined;
	let queue: ReturnType<typeof recordingQueue> | undefined;
	let operations: ReturnType<typeof openOperations> | undefined;
	if (privateMode) {
		const directory = accountDirectory(root);
		assertEncryptedVolume(directory);
		tempPrefix = recordingWorkPrefix(directory);
		accounts = createAccounts(directory, Date.now, provider);
		accounts.recoverTranscriptions();
		operations = openOperations(directory);
		queue = recordingQueue(root, tempPrefix, accounts, operations.observe);
		httpServer?.once("close", () => queue?.close());
		httpServer?.once("close", () => operations?.close());
		httpServer?.once("close", () => accounts?.close());
	}
	return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
		const path = req.url?.split("?")[0];
		if (privateMode) {
			res.setHeader("Referrer-Policy", "no-referrer");
			res.setHeader("X-Frame-Options", "DENY");
			res.setHeader("X-Content-Type-Options", "nosniff");
			if (!isTls(req))
				return json(res, 403, {
					error: "Open the private workspace over HTTPS.",
				});
			if (!dev)
				res.setHeader(
					"Content-Security-Policy",
					"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
				);
			auditOperation(req.method, path, res, operations?.observe);
		}
		if (path === "/api/workspace-mode") {
			if (req.method !== "GET")
				return json(res, 405, { error: "Use GET to read the workspace mode." });
			return json(res, 200, {
				privateAccounts: privateMode,
				...(accounts?.billing.enabled ? { billing: true } : {}),
				...(privateMode && portableAudio() ? { portableAudio: true } : {}),
			});
		}
		if (path === "/api/billing/webhook" && accounts && localOrigin(req)) {
			void accounts.billing.webhook(req).then(
				(status) => json(res, status, { received: status === 200 }),
				() => json(res, 503, { received: false }),
			);
			return;
		}
		if (path?.startsWith("/api/account/")) {
			if (!accounts)
				return json(res, 404, {
					error: "Accounts are available in the private workspace.",
				});
			void accounts.handle(req, res);
			return;
		}
		if (
			path !== "/api/transcribe" &&
			path !== "/api/transcribe/progress" &&
			path !== "/api/transcribe/queue"
		)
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
		if (
			path === "/api/transcribe/queue" ||
			(path === "/api/transcribe" && req.headers["x-firstcut-queue"] === "1")
		) {
			if (!ownerId || !queue)
				return json(res, 404, {
					error: "Background imports require a private workspace.",
				});
			void queue.route(req, res, ownerId);
			return;
		}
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
		if (accounts && portableAudio())
			return json(res, 400, { error: "Submit a queued WAV recording." });
		const workspace =
			api && ownerId && tempPrefix
				? {
						ownerId,
						minutes: api.billing.recordingMinutes(ownerId),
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
	};
}

export function localTls() {
	let cert = process.env.FIRSTCUT_TLS_CERT;
	let key = process.env.FIRSTCUT_TLS_KEY;
	if (!cert && !key) {
		if (process.env.FIRSTCUT_PRIVATE_ACCOUNTS !== "1") return undefined;
		const pair = localCertificate(
			process.cwd(),
			resolve(process.cwd(), "..", ".firstcut-tls"),
		);
		cert = pair.cert;
		key = pair.key;
	}
	if (!cert || !key)
		throw new Error(
			"Set both FIRSTCUT_TLS_CERT and FIRSTCUT_TLS_KEY to use HTTPS.",
		);
	const keyPath = realpathSync(key);
	const root = realpathSync(resolve("."));
	if (keyPath.startsWith(root + sep))
		throw new Error("Keep the TLS private key outside the checkout.");
	assertEncryptedVolume(keyPath);
	const info = statSync(keyPath);
	if (
		!info.isFile() ||
		info.nlink !== 1 ||
		info.uid !== process.getuid?.() ||
		(info.mode & 0o077) !== 0
	)
		throw new Error(
			"Restrict the private TLS key to the operator (chmod 600).",
		);
	return { cert: readFileSync(cert), key: readFileSync(keyPath) };
}
