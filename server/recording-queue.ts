import { linkSync, readdirSync, rmSync } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { analyze } from "../src/engine.ts";
import { buildProject } from "../src/project.ts";
import { AccountError, type createAccounts } from "./accounts.ts";
import { localOrigin } from "./local-origin.ts";
import { capacity, workerCount } from "./queue-store.ts";
import {
	receiveTemporarySpeech,
	recognizeTemporarySpeech,
} from "./temporary-speech.ts";
import {
	checkRequest,
	checkSpeechSetup,
	convertAndRecognize,
	ImportError,
	inspectRecording,
	type Progress,
	receive,
	uploading,
} from "./transcribe.ts";

type Accounts = ReturnType<typeof createAccounts>;
type Claim = NonNullable<ReturnType<Accounts["claimRecording"]>>;
const uuid =
	/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const threads = capacity(
	"FIRSTCUT_THREADS",
	Math.max(
		1,
		Math.min(4, Math.floor((availableParallelism() - 1) / workerCount)),
	),
	process.platform === "win32" ? 6 : 4,
);

function message(error: unknown) {
	if (error instanceof ImportError || error instanceof AccountError)
		return { status: error.status, error: error.message };
	if (error instanceof Error && "code" in error && error.code === "ENOSPC")
		return { status: 507, error: "Free up disk space and retry." };
	return {
		status: 500,
		error: "Recording processing failed. Check the speech setup and retry.",
	};
}

function respond(res: ServerResponse, status: number, body: object) {
	if (res.destroyed || res.headersSent) return;
	res.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
	});
	res.end(JSON.stringify(body));
}

export function recordingQueue(
	root: string,
	tempPrefix: string | null,
	accounts: Accounts,
	observe: (event: string, status: number) => void,
) {
	const { queue } = accounts;
	// A null prefix designates desktop audio held in memory. Never let this
	// branch fall through to the system's temporary directory.
	const spool = tempPrefix === null ? null : dirname(tempPrefix);
	let temporary:
		| {
				token: string;
				upload: AbortController;
				wav?: Buffer;
				detailed: boolean;
		  }
		| undefined;
	const pathFor = (token: string) => {
		if (!spool || !uuid.test(token))
			throw new Error("Invalid queued recording.");
		return join(spool, `pending-${token}`);
	};
	const workers = new Map<string, AbortController>();
	let closed = false;

	function discard(token: string) {
		if (spool === null) {
			if (temporary?.token === token) {
				temporary.wav?.fill(0);
				temporary = undefined;
			}
			return;
		}
		try {
			rmSync(pathFor(token), { force: true });
		} catch {
			console.warn(
				"Queued audio cleanup pending. Check private storage permissions.",
			);
		}
	}
	function reconcile() {
		queue.recover();
		if (spool === null) {
			if (temporary?.wav && !workers.has(temporary.token))
				queue.cleanup(temporary.token, discard);
			return;
		}
		for (const entry of readdirSync(spool, { withFileTypes: true })) {
			if (!entry.isFile() || !entry.name.startsWith("pending-")) continue;
			const token = entry.name.slice(8);
			if (uuid.test(token)) queue.cleanup(token, discard);
		}
	}

	async function processJob(
		{ job, handle }: Claim,
		controller: AbortController,
	) {
		const { token, format } = job;
		let work: string | undefined;
		const progress: Progress = { stage: "decoding", percent: null };
		let previous = "";
		const update = setInterval(() => {
			if (closed) return;
			try {
				if (!queue.active(token)) return controller.abort();
				const value = progress.stage + progress.percent;
				if (value !== previous) {
					queue.progress(token, progress.stage, progress.percent);
					previous = value;
				}
			} catch {
				controller.abort();
			}
		}, 250);
		try {
			const speech = join(root, ".tools", "speech");
			const reserve = (seconds: number) => {
				controller.signal.throwIfAborted();
				handle.reserve(seconds);
			};
			let transcript: string;
			if (tempPrefix === null) {
				if (temporary?.token !== token || !temporary.wav || format !== "wav")
					throw new ImportError(
						409,
						"Reopen the recording to retry this import.",
					);
				transcript = await recognizeTemporarySpeech(
					temporary.wav,
					speech,
					controller.signal,
					progress,
					reserve,
					threads,
					handle.recordingMinutes(),
					temporary.detailed,
				);
			} else {
				work = await mkdtemp(tempPrefix);
				linkSync(pathFor(token), join(work, `source.${format}`));
				transcript = await convertAndRecognize(
					work,
					format,
					speech,
					controller.signal,
					progress,
					reserve,
					threads,
					handle.recordingMinutes(),
				);
			}
			controller.signal.throwIfAborted();
			queue.progress(token, "finalizing", null);
			const project = buildProject(
				job.title,
				transcript,
				true,
				false,
				undefined,
				"whisper-local",
			);
			project.id = job.id;
			project.moments = analyze(project.segments, job.id, project.duration);
			project.status = "succeeded";
			project.processed = new Date().toISOString();
			handle.finish("succeeded", {
				version: 1,
				project,
				annotations: {},
				ratings: {},
			});
			observe("recording.import", 200);
		} catch (error) {
			if (!closed && queue.active(token)) {
				const failure = message(error);
				handle.finish("failed", undefined, failure.error);
				observe("recording.import", failure.status);
			}
		} finally {
			clearInterval(update);
			handle.detach();
			if (closed ? spool === null : !queue.active(token)) discard(token);
			if (work) await rm(work, { recursive: true, force: true, maxRetries: 2 });
		}
	}

	function pump() {
		try {
			drain();
		} catch {
			console.warn("Could not claim work. Check workspace storage.");
		}
	}
	function drain() {
		if (closed) return;
		while (workers.size < workerCount) {
			const claim = accounts.claimRecording();
			if (!claim) break;
			const controller = new AbortController();
			const token = claim.job.token;
			workers.set(token, controller);
			void processJob(claim, controller)
				.catch(() => {
					console.warn(
						"Background processing interrupted. Check workspace storage.",
					);
					if (!closed) {
						try {
							queue.requeue(token);
						} catch {
							console.warn("Restart the workspace to recover pending jobs.");
						}
					}
				})
				.finally(() => {
					workers.delete(token);
					pump();
				});
		}
	}

	async function accept(
		req: IncomingMessage,
		res: ServerResponse,
		owner: string,
	) {
		const minutes = accounts.billing.recordingMinutes(owner);
		const format = checkRequest(req, minutes);
		const id = req.headers["x-firstcut-job"];
		const title = req.headers["x-firstcut-project"];
		if (typeof id !== "string" || !uuid.test(id) || typeof title !== "string")
			throw new ImportError(400, "Include a recording ID and project name.");
		let name = "";
		try {
			name = decodeURIComponent(title).trim();
		} catch {}
		if (!name || name.length > 120)
			throw new ImportError(
				400,
				"Use a project name between 1 and 120 characters.",
			);
		await checkSpeechSetup(join(root, ".tools", "speech"));
		if (tempPrefix === null) {
			if (closed) throw new ImportError(503, "Workspace closed.");
			if (format !== "wav")
				throw new ImportError(
					415,
					"Use the desktop app to prepare the recording as mono WAV audio.",
				);
			if (temporary || workers.size)
				throw new ImportError(
					429,
					"Finish or cancel the current recording before starting another.",
				);
		}
		const handle = accounts.beginTranscription(owner, id, true, true);
		const progress: Progress = { stage: "uploading", percent: null };
		uploading.set(owner + id, progress);
		const controller = new AbortController();
		const stop = () => controller.abort();
		res.once("close", stop);
		const timer = setTimeout(stop, 25 * 60 * 1000);
		let work: string | undefined;
		try {
			const enqueue = (duration: number, publish: () => void) => {
				controller.signal.throwIfAborted();
				if (closed || accounts.userId(req) !== owner)
					throw new AccountError(401, "Sign in and retry the upload.");
				handle.enqueue(name, format, duration, publish);
			};
			if (tempPrefix === null) {
				const slot: NonNullable<typeof temporary> = {
					token: handle.attempt,
					upload: controller,
					detailed: req.headers["x-vodloot-speech"] === "detailed",
				};
				temporary = slot;
				const audio = await receiveTemporarySpeech(
					req,
					controller.signal,
					progress,
					minutes,
				);
				slot.wav = audio.wav;
				enqueue(audio.duration, () => {});
			} else {
				work = await mkdtemp(tempPrefix);
				const source = join(work, `source.${format}`);
				await receive(req, source, controller.signal, progress, minutes);
				progress.stage = "decoding";
				progress.percent = null;
				const info = await inspectRecording(
					source,
					format,
					controller.signal,
					minutes,
				);
				const file = await open(source, "r");
				try {
					await file.sync();
				} finally {
					await file.close();
				}
				enqueue(info.duration, () => linkSync(source, pathFor(handle.attempt)));
			}
		} catch (error) {
			try {
				if (!closed)
					handle.finish(controller.signal.aborted ? "canceled" : "failed");
			} finally {
				discard(handle.attempt);
			}
			throw error;
		} finally {
			clearTimeout(timer);
			res.off("close", stop);
			uploading.delete(owner + id);
			if (work)
				await rm(work, { recursive: true, force: true, maxRetries: 2 }).catch(
					() => console.warn("Upload scratch cleanup pending."),
				);
		}
		respond(res, 202, { id });
		pump();
	}

	async function route(
		req: IncomingMessage,
		res: ServerResponse,
		owner: string,
	) {
		try {
			const origin = localOrigin(req);
			const same =
				req.headers.origin === undefined
					? req.method === "GET" &&
						req.headers["sec-fetch-site"] === "same-origin"
					: req.headers.origin === origin;
			if (!origin || !same)
				throw new AccountError(403, "Use the private workspace address.");
			if (req.url?.split("?")[0] === "/api/transcribe")
				return await accept(req, res, owner);
			if (req.method === "GET")
				return respond(res, 200, {
					jobs: queue.list(owner),
					// A canceled job can still be releasing its in-memory audio.
					// Let the desktop wait for the actual worker before decoding more.
					...(spool === null && {
						desktopReady: !closed && !temporary && !workers.size,
					}),
				});
			if (req.method !== "DELETE")
				return respond(res, 405, { error: "Use GET or DELETE." });
			const id = new URLSearchParams(req.url?.split("?")[1]).get("job");
			const token = id && uuid.test(id) && queue.cancel(owner, id);
			if (!token) throw new AccountError(404, "Active import unavailable.");
			workers.get(token)?.abort();
			if (spool !== null || !workers.has(token)) discard(token);
			respond(res, 200, { ok: true });
			pump();
		} catch (error) {
			const failure = message(error);
			if (failure.status === 429 && !res.headersSent)
				res.setHeader("Retry-After", "15");
			respond(res, failure.status, { error: failure.error });
		}
	}
	reconcile();
	pump();
	const interval = setInterval(pump, 1500);
	const cleanup = setInterval(() => {
		try {
			reconcile();
		} catch {
			console.warn("Could not reconcile temporary storage.");
		}
	}, 30000);
	cleanup.unref();
	interval.unref();
	return {
		route,
		close() {
			closed = true;
			clearInterval(interval);
			clearInterval(cleanup);
			if (temporary && !workers.has(temporary.token)) {
				temporary.upload.abort();
				discard(temporary.token);
			}
			for (const [token, controller] of workers) {
				controller.abort();
				if (spool === null) continue;
				queue.requeue(token);
				if (!queue.active(token)) discard(token);
			}
		},
	};
}
