import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
	access,
	mkdtemp,
	open,
	readFile,
	rm,
	stat,
	statfs,
} from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { MAX_BYTES } from "../src/engine.ts";
import { buildProject } from "../src/project.ts";
import type { RecordV1 } from "../src/store.ts";
import { AccountError, type createAccounts } from "./accounts.ts";
import { localOrigin } from "./local-origin.ts";
import { pcmBytes, pcmInfo, portableAudio } from "./portable.ts";
import { makeRecognizedTranscript } from "./recognized-transcript.ts";

export { makeRecognizedTranscript as makeTranscript } from "./recognized-transcript.ts";

import {
	maxRecordingBytes,
	maxRecordingMinutes,
	recordingSizeLabel,
} from "../src/recording-limits.ts";

// Media tools do not need payment credentials or operator key paths.
const windows = process.platform === "win32";
const whisper = windows ? "whisper-cli.exe" : "whisper-cli";
const mediaEnv = windows
	? {
			SystemRoot: process.env.SystemRoot,
			WINDIR: process.env.SystemRoot,
			PATH: process.env.PATH,
		}
	: { PATH: "/usr/bin:/bin", LC_ALL: "C" };
const execute = promisify(execFile);

// Room for the bounded 16 kHz PCM output and temporary transcript.
const workingSpace = 512 * 1024 ** 2;
const formats = new Set(["wav", "mp3", "m4a", "mp4", "mov"]);
type Stage = "uploading" | "decoding" | "transcribing" | "finalizing";
export interface Progress {
	stage: Stage;
	percent: number | null;
}
const uuid =
	/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const uploading = new Map<string, Progress>();
let activeJob:
	| { id?: string; ownerId?: string; progress: Progress }
	| undefined;

export class ImportError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

export function handleProgress(
	req: IncomingMessage,
	res: ServerResponse,
	ownerId?: string,
	lookup?: (jobId: string) => string | null,
) {
	const job = new URLSearchParams(req.url?.split("?")[1]).get("job");
	// Same-origin GETs usually omit Origin. Require browser fetch metadata in that case.
	const origin = localOrigin(req);
	const sameOrigin =
		req.headers.origin !== undefined
			? req.headers.origin === origin
			: req.headers["sec-fetch-site"] === "same-origin";
	const upload = ownerId && job ? uploading.get(ownerId + job) : undefined;
	let status = 200;
	let body: Progress | { error: string } | { state: string };
	if (!origin || !sameOrigin) {
		status = 403;
		body = { error: "Open VODLoot on localhost to check progress." };
	} else if (req.method !== "GET") {
		status = 405;
		body = { error: "Use GET for recording progress." };
	} else if (!job || !uuid.test(job)) {
		status = 400;
		body = { error: "Invalid recording job." };
	} else if (upload) {
		body = upload;
	} else if (activeJob?.id !== job || activeJob.ownerId !== ownerId) {
		const state = lookup?.(job);
		if (state) body = { state };
		else {
			status = 404;
			body = { error: "This recording is not being processed." };
		}
	} else {
		body = activeJob.progress;
	}
	res.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
	});
	res.end(JSON.stringify(body));
}

export async function checkSpeechSetup(speechDir: string) {
	try {
		await Promise.all([
			...(portableAudio()
				? []
				: [
						access("/usr/bin/afconvert", constants.X_OK),
						access("/usr/bin/afinfo", constants.X_OK),
					]),
			access(join(speechDir, whisper), constants.X_OK),
			access(join(speechDir, "model.bin"), constants.R_OK),
		]);
	} catch {
		throw new ImportError(
			503,
			"Local transcription needs its one-time setup on this device. See the README or import a transcript.",
		);
	}
}

export function checkRequest(
	req: IncomingMessage,
	minutes = maxRecordingMinutes,
) {
	const origin = localOrigin(req);
	if (!origin || req.headers.origin !== origin) {
		throw new ImportError(
			403,
			"Open VODLoot on localhost to transcribe a recording.",
		);
	}
	if (req.method !== "POST")
		throw new ImportError(405, "Use the recording import form.");
	if (req.headers["x-firstcut-rights"] !== "confirmed")
		throw new ImportError(403, "Confirm permission to process this recording.");
	const format = req.headers["x-firstcut-format"];
	if (typeof format !== "string" || !formats.has(format))
		throw new ImportError(415, "Choose a WAV, MP3, M4A, MP4 or MOV recording.");
	if (portableAudio()) {
		if (format !== "wav")
			throw new ImportError(
				415,
				"This workspace accepts browser-prepared speech audio only.",
			);
		if (Number(req.headers["content-length"]) > pcmBytes(minutes))
			throw new ImportError(413, `Choose up to ${minutes} minutes of speech.`);
	}
	if (Number(req.headers["content-length"]) > maxRecordingBytes)
		throw new ImportError(
			413,
			`Choose a recording of ${recordingSizeLabel} or less.`,
		);
	return format;
}

async function availableUploadBytes(path: string) {
	const disk = await statfs(path);
	return disk.bavail * disk.bsize - workingSpace;
}

export async function receive(
	req: IncomingMessage,
	path: string,
	signal: AbortSignal,
	progress: Progress,
	minutes = maxRecordingMinutes,
) {
	const file = await open(path, "wx", 0o600);
	let size = 0;
	const interrupt = () => req.destroy();
	signal.addEventListener("abort", interrupt, { once: true });
	try {
		signal.throwIfAborted();
		const declared = Number(req.headers["content-length"] ?? 0);
		let available = await availableUploadBytes(path);
		let sinceDiskCheck = 0;
		if (available < declared)
			throw new ImportError(
				507,
				"Free up temporary disk space on this device or choose a smaller recording.",
			);
		for await (const chunk of req.iterator({ destroyOnReturn: false })) {
			signal.throwIfAborted();
			size += chunk.length;
			if (portableAudio() && size > pcmBytes(minutes))
				throw new ImportError(
					413,
					`Choose up to ${minutes} minutes of speech.`,
				);
			if (size > maxRecordingBytes)
				throw new ImportError(
					413,
					`Choose a recording of ${recordingSizeLabel} or less.`,
				);
			sinceDiskCheck += chunk.length;
			if (sinceDiskCheck >= 8 * 1024 * 1024) {
				available = await availableUploadBytes(path);
				sinceDiskCheck = 0;
			}
			if (available < chunk.length)
				throw new ImportError(
					507,
					"Free up temporary disk space on this device or choose a smaller recording.",
				);
			available -= chunk.length;
			await file.writeFile(chunk);
			if (declared > 0)
				progress.percent = Math.min(100, Math.floor((size / declared) * 100));
		}
		if (!size) throw new ImportError(422, "The selected recording is empty.");
	} finally {
		signal.removeEventListener("abort", interrupt);
		await file.close();
	}
}

const unsupported =
	"No supported audio track could be read. Try a WAV or M4A export of this recording.";

async function audioInfo(path: string, signal: AbortSignal, minutes: number) {
	let details: string;
	try {
		({ stdout: details } = await execute("/usr/bin/afinfo", ["-r", path], {
			signal,
			env: mediaEnv,
			timeout: 30000,
			killSignal: "SIGKILL",
			maxBuffer: 65536,
		}));
	} catch {
		throw new ImportError(422, unsupported);
	}
	const duration = Number(
		/estimated duration:\s*([0-9.]+) sec/.exec(details)?.[1],
	);
	if (!Number.isFinite(duration) || duration <= 0)
		throw new ImportError(422, unsupported);
	if (duration > minutes * 60)
		throw new ImportError(
			413,
			`Choose a recording up to ${minutes} minutes long.`,
		);
	return {
		duration,
		type: /^File type ID:\s*(.+)$/m.exec(details)?.[1].trim(),
		details,
	};
}

const typeIds: Record<string, string[]> = {
	wav: ["WAVE"],
	mp3: ["MPG3"],
	m4a: ["m4af", "mp4f"],
	mp4: ["mp4f", "m4af", "qtif"],
	mov: ["MooV", "qtif", "mp4f", "m4af"],
};

/** Consume only the native progress messages. Never store or forward recognizer output. */
export function readWhisperProgress(update: (value: number) => void) {
	let pending = "";
	return (chunk: string) => {
		const lines = (pending + chunk).split("\n");
		pending = (lines.pop() ?? "").slice(-80);
		for (const line of lines) {
			const match =
				/^whisper_print_progress_callback: progress =\s*(\d{1,3})%\s*$/.exec(
					line,
				);
			if (match && Number(match[1]) <= 100) update(Number(match[1]));
		}
	};
}

export async function inspectRecording(
	input: string,
	format: string,
	signal: AbortSignal,
	minutes = maxRecordingMinutes,
) {
	if (portableAudio()) {
		signal.throwIfAborted();
		const info = format === "wav" ? await pcmInfo(input, minutes) : null;
		if (!info)
			throw new ImportError(
				415,
				"Choose a recording your browser can convert to 16 kHz mono WAV audio.",
			);
		return info;
	}
	const original = await audioInfo(input, signal, minutes);
	if (
		!Object.hasOwn(typeIds, format) ||
		!typeIds[format].includes(original.type ?? "")
	)
		throw new ImportError(
			415,
			"The recording contents do not match its file type.",
		);
	return original;
}

export async function convertAndRecognize(
	dir: string,
	format: string,
	speechDir: string,
	signal: AbortSignal,
	progress: Progress,
	reserve?: (seconds: number) => void,
	threads?: number,
	minutes = maxRecordingMinutes,
) {
	const input = join(dir, `source.${format}`);
	const wav = portableAudio() ? input : join(dir, "speech.wav");
	const original = await inspectRecording(input, format, signal, minutes);
	if (!portableAudio())
		try {
			// A fixed file-size limit protects the disk even if the container understates its duration.
			await execute(
				"/bin/sh",
				[
					"-c",
					minutes > maxRecordingMinutes
						? 'ulimit -f 344064 || exit 1; exec "$@"'
						: 'ulimit -f 114688 || exit 1; exec "$@"',
					"vodloot",
					"/usr/bin/afconvert",
					"-f",
					"WAVE",
					"-d",
					"LEI16@16000",
					"-c",
					"1",
					input,
					wav,
				],
				{ signal, env: mediaEnv, timeout: 120000, killSignal: "SIGKILL" },
			);
		} catch {
			throw new ImportError(422, unsupported);
		}
	const normalized = portableAudio()
		? original
		: await audioInfo(wav, signal, minutes);
	const duration = Math.min(original.duration, normalized.duration);
	// A silent file can otherwise trigger invented speech in a recognizer.
	const offset =
		"offset" in normalized
			? normalized.offset
			: Number(/audio data file offset:\s*(\d+)/.exec(normalized.details)?.[1]);
	const audioBytes =
		"audioBytes" in normalized
			? normalized.audioBytes
			: Number(/audio bytes:\s*(\d+)/.exec(normalized.details)?.[1]);
	if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(audioBytes))
		throw new ImportError(422, unsupported);
	const file = await open(wav, "r");
	let audible = false;
	try {
		const samples = Buffer.alloc(32768);
		for (let read = 0; read < audioBytes && !audible; ) {
			signal.throwIfAborted();
			const { bytesRead } = await file.read(
				samples,
				0,
				Math.min(samples.length, audioBytes - read),
				offset + read,
			);
			if (!bytesRead) break;
			for (let i = 0; i + 1 < bytesRead; i += 2) {
				if (Math.abs(samples.readInt16LE(i)) > 8) {
					audible = true;
					break;
				}
			}
			read += bytesRead;
		}
	} finally {
		await file.close();
	}
	if (!audible)
		throw new ImportError(
			422,
			"The audio track is silent. Choose a recording with audible speech.",
		);
	reserve?.(Math.ceil(normalized.duration));
	const out = join(dir, "recognized");
	progress.stage = "transcribing";
	progress.percent = null;
	try {
		await new Promise<void>((resolve, reject) => {
			const child = spawn(
				join(speechDir, whisper),
				[
					"-m",
					join(speechDir, "model.bin"),
					"-f",
					wav,
					"-l",
					"en",
					"-ovtt",
					"-of",
					out,
					"-np",
					"-pp",
					"-ng",
					...(threads ? ["-t", String(threads)] : []),
				],
				{
					signal,
					env: mediaEnv,
					windowsHide: true,
					timeout: minutes * 40000,
					killSignal: "SIGKILL",
					stdio: ["ignore", "ignore", "pipe"],
				},
			);
			child.stderr.setEncoding("utf8");
			child.stderr.on(
				"data",
				readWhisperProgress((value) => {
					progress.percent = Math.max(progress.percent ?? 0, value);
				}),
			);
			// Wait for close, including on abort, before removing the temporary directory.
			let processError: Error | undefined;
			child.on("error", (e) => {
				processError = e;
			});
			child.once("close", (code) => {
				if (processError || code !== 0)
					reject(processError ?? new Error("Recognition stopped."));
				else resolve();
			});
		});
	} catch {
		throw new ImportError(
			422,
			"Local transcription did not finish. Try a shorter recording or retry.",
		);
	}
	progress.stage = "finalizing";
	progress.percent = null;
	const outputFile = `${out}.vtt`;
	let text: string;
	try {
		if ((await stat(outputFile)).size > MAX_BYTES)
			throw new ImportError(
				413,
				"The generated transcript exceeds 1 MiB. Split the recording and retry.",
			);
		text = await readFile(outputFile, "utf8");
	} catch (error) {
		if (error instanceof ImportError) throw error;
		throw new ImportError(
			500,
			"The local recognizer finished, but VODLoot could not read its transcript file. Retry the import.",
		);
	}
	try {
		return makeRecognizedTranscript(text, duration);
	} catch (error) {
		throw new ImportError(
			422,
			error instanceof Error
				? error.message
				: "The recognizer produced an unreadable transcript.",
		);
	}
}

export async function handleRecording(
	req: IncomingMessage,
	res: ServerResponse,
	root: string,
	workspace?: {
		minutes?: number;
		ownerId: string;
		tempPrefix: string;
		begin: (
			jobId: string,
			storeProject: boolean,
		) => ReturnType<ReturnType<typeof createAccounts>["beginTranscription"]>;
	},
) {
	let job:
		| ReturnType<ReturnType<typeof createAccounts>["beginTranscription"]>
		| undefined;
	const controller = new AbortController();
	const cancel = () => controller.abort();
	const minutes = workspace?.minutes ?? maxRecordingMinutes;
	const timer = setTimeout(cancel, minutes * 50000);
	res.once("close", cancel);
	let owned = false;
	let projectRecord: RecordV1 | undefined;
	const progress: Progress = { stage: "uploading", percent: null };
	let dir: string | undefined;
	let status = 200;
	let body:
		| { transcript: string }
		| { entry: { record: RecordV1; revision: number } }
		| { error: string };
	try {
		const format = checkRequest(req, minutes);
		const id = req.headers["x-firstcut-job"];
		if (id !== undefined && (typeof id !== "string" || !uuid.test(id)))
			throw new ImportError(400, "Invalid recording job.");
		if (activeJob) {
			res.setHeader("Retry-After", "15");
			throw new ImportError(
				429,
				"A recording is already being transcribed. Try again when it finishes.",
			);
		}
		const jobId = id ?? randomUUID();
		let name: string | undefined;
		if (workspace && req.headers["x-firstcut-project"] !== undefined) {
			const header = req.headers["x-firstcut-project"];
			if (typeof header === "string") {
				try {
					name = decodeURIComponent(header).trim();
				} catch {}
			}
			if (!name || name.length > 120)
				throw new ImportError(
					400,
					"Use a project name between 1 and 120 characters.",
				);
		}
		job = workspace?.begin(jobId, name !== undefined);
		activeJob = { id: jobId, progress, ownerId: workspace?.ownerId };
		owned = true;
		const speechDir = join(root, ".tools", "speech");
		await checkSpeechSetup(speechDir);
		dir = await mkdtemp(
			workspace?.tempPrefix ?? join(tmpdir(), "firstcut-speech-"),
		);
		await receive(
			req,
			join(dir, `source.${format}`),
			controller.signal,
			progress,
			minutes,
		);
		progress.stage = "decoding";
		progress.percent = null;
		const transcript = await convertAndRecognize(
			dir,
			format,
			speechDir,
			controller.signal,
			progress,
			job?.reserve,
			undefined,
			minutes,
		);
		if (name) {
			const project = buildProject(
				name,
				transcript,
				true,
				false,
				undefined,
				"whisper-local",
			);
			project.id = jobId;
			projectRecord = { version: 1, project, annotations: {}, ratings: {} };
			body = { entry: { record: projectRecord, revision: 1 } };
		} else body = { transcript };
	} catch (e) {
		const diskFull = e instanceof Error && "code" in e && e.code === "ENOSPC";
		const known = e instanceof ImportError || e instanceof AccountError;
		status = known ? e.status : diskFull ? 507 : 500;
		body = {
			error: known
				? e.message
				: diskFull
					? "This device ran out of temporary disk space. Free up space and retry."
					: "Recording import failed. Retry with a supported file.",
		};
	} finally {
		clearTimeout(timer);
		res.off("close", cancel);
		try {
			if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 2 });
		} catch {
			status = 500;
			body = {
				error:
					"Temporary recording cleanup failed. Restart the private preview and retry.",
			};
		} finally {
			if (owned) activeJob = undefined;
		}
	}
	// A private app import saves the queued project in the same transaction
	// as its usage charge. Reloading Radar can recover it after a lost response.
	try {
		const end =
			controller.signal.aborted || res.destroyed
				? "canceled"
				: status === 200
					? "succeeded"
					: "failed";
		job?.finish(end, end === "succeeded" ? projectRecord : undefined);
		if (end === "canceled") {
			status = 409;
			body = {
				error: "Recording import stopped. Retry with your original recording.",
			};
		}
	} catch (error) {
		job?.finish("failed");
		status = error instanceof AccountError ? error.status : 500;
		body = {
			error:
				error instanceof AccountError
					? error.message
					: "The recording project could not be saved. Check local storage and retry.",
		};
	}
	if (!res.destroyed) {
		res.writeHead(status, {
			"Content-Type": "application/json",
			"Cache-Control": "no-store",
		});
		res.end(JSON.stringify(body));
	}
}
