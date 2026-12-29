import type { EventEmitter } from "node:events";
import { readFileSync, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve, sep } from "node:path";
import { accountDirectory, createAccounts } from "./accounts.ts";
import type { Provider } from "./billing.ts";
import { desktopInstaller, issuerKey, macInstaller } from "./distribution.ts";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
import type { LicenseOptions } from "./licensing.ts";
import { localCertificate } from "./local-certificate.ts";
import { isTls, localOrigin, operatorConnection } from "./local-origin.ts";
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
	options?: LicenseOptions,
	sealedDesktop?: ReturnType<typeof createAccounts>,
) {
	const privateMode = process.env.FIRSTCUT_PRIVATE_ACCOUNTS === "1";
	let accounts: ReturnType<typeof createAccounts> | undefined;
	let tempPrefix: string | undefined;
	let queue: ReturnType<typeof recordingQueue> | undefined;
	let operations: ReturnType<typeof openOperations> | undefined;
	const activeDownloads = new Map<string, number>();
	let installer: ReturnType<typeof desktopInstaller>;
	let mac: ReturnType<typeof macInstaller>;
	if (privateMode) {
		if (sealedDesktop) {
			if (
				provider ||
				options?.signingKey ||
				sealedDesktop.licensing ||
				sealedDesktop.billing.enabled ||
				!portableAudio()
			)
				throw Error("Expected an isolated encrypted desktop session.");
			accounts = sealedDesktop;
		} else {
			const directory = accountDirectory(root);
			assertEncryptedVolume(directory);
			accounts = createAccounts(
				directory,
				Date.now,
				provider,
				options ?? { signingKey: issuerKey(root) },
			);
			if (accounts.licensing && !options) {
				installer = desktopInstaller(root);
				if (installer) httpServer?.once("close", installer.close);
				if (installer?.windows) mac = macInstaller(root);
				if (mac) httpServer?.once("close", mac.close);
			}
			operations = openOperations(directory);
			if (!accounts.licensing) tempPrefix = recordingWorkPrefix(directory);
		}
		if (!accounts.licensing) {
			accounts.recoverTranscriptions();
			queue = recordingQueue(
				root,
				tempPrefix ?? null,
				accounts,
				operations?.observe ?? (() => {}),
			);
			httpServer?.once("close", () => queue?.close());
		}
		httpServer?.once("close", () => operations?.close());
		httpServer?.once("close", () => accounts?.close());
	}
	function streamRelease(
		download: NonNullable<typeof installer>,
		id: string,
		res: ServerResponse,
	) {
		if (
			Array.from(activeDownloads.values()).reduce((total, n) => total + n, 0) >=
				8 ||
			(activeDownloads.get(id) ?? 0) >= 2
		) {
			res.setHeader("Retry-After", "30");
			return json(res, 429, {
				error: "Finish an existing download and try again.",
			});
		}
		activeDownloads.set(id, (activeDownloads.get(id) ?? 0) + 1);
		res.once("close", () => {
			const left = (activeDownloads.get(id) ?? 1) - 1;
			if (left) activeDownloads.set(id, left);
			else activeDownloads.delete(id);
		});
		download.send(res);
	}
	async function update(req: IncomingMessage, res: ServerResponse) {
		if (!installer?.windows || !mac || !accounts || operatorConnection(req))
			return json(res, 404, { error: "Update unavailable." });
		const { id, platform } = await accounts.updateDevice(req);
		const release = platform === "mac" ? mac : installer;
		if (!release.update)
			return res.writeHead(204, { "Cache-Control": "no-store" }).end();
		if (req.url === "/api/account/device/update")
			return json(res, 200, release.update);
		streamRelease(release, id, res);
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

				...(accounts?.licensing ? { licensing: true } : {}),
				...(options?.local ? { activation: true } : {}),
				...(installer && !operatorConnection(req)
					? {
							installer: installer.info,
							...(mac ? { macInstaller: mac.info } : {}),
						}
					: {}),
				...(accounts?.billing.enabled ? { billing: true } : {}),
				// Linux supports portable audio even with no speech worker. Advertise
				// that capability only to workspaces that can actually import audio.
				...(privateMode && !accounts?.licensing && portableAudio()
					? { portableAudio: true }
					: {}),
			});
		}
		if (
			accounts?.licensing &&
			(path?.startsWith("/api/transcribe") ||
				path?.startsWith("/api/account/projects") ||
				path === "/api/account/intel" ||
				path === "/api/account/recording-jobs")
		) {
			return json(res, 404, {
				error: "Open the desktop app to work on projects.",
			});
		}
		if (
			req.url === "/api/account/device/update" ||
			req.url === "/api/account/device/update/download"
		) {
			void update(req, res).catch(() => {
				if (res.headersSent) res.destroy();
				else json(res, 403, { error: "Connect an eligible tester device." });
			});
			return;
		}
		if (
			path === "/api/account/installer" ||
			path === "/api/account/installer/mac"
		) {
			const download = path.endsWith("/mac") ? mac : installer;
			if (!download || !accounts || operatorConnection(req))
				return json(res, 404, { error: "Installer unavailable." });
			const id = accounts.userId(req);
			const access = id ? accounts.billing.view(id) : undefined;
			if (
				req.method !== "GET" ||
				!id ||
				!(access?.ownerAccess || access?.tester) ||
				(req.headers.origin !== undefined &&
					req.headers.origin !== localOrigin(req)) ||
				req.headers["sec-fetch-site"] !== "same-origin"
			)
				return json(res, 403, { error: "Sign in and use the Desktop page." });
			streamRelease(download, id, res);
			return;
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
		if (sealedDesktop || (accounts && portableAudio()))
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
