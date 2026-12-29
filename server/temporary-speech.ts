import { execFile, spawn } from "node:child_process";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { MAX_BYTES } from "../src/engine.ts";
import {
	maxRecordingMinutes,
	proRecordingMinutes,
} from "../src/recording-limits.ts";
import { pcmBytes, pcmHeader } from "./portable.ts";
import { makeRecognizedTranscript } from "./recognized-transcript.ts";
import {
	ImportError,
	type Progress,
	readWhisperProgress,
} from "./transcribe.ts";

const invalidAudio =
	"Choose a recording that converts to 16 kHz mono WAV audio.";

function memoryLimit(minutes: number) {
	if (!Number.isSafeInteger(minutes) || minutes <= 0)
		throw new ImportError(413, "A valid recording limit is required.");
	return Math.min(proRecordingMinutes, minutes);
}

// The desktop sends a File with its exact size. Never buffer an unbounded
// stream or hold a second complete copy while concatenating chunks.
export async function receiveTemporarySpeech(
	req: IncomingMessage,
	signal: AbortSignal,
	progress: Progress,
	minutes = maxRecordingMinutes,
) {
	signal.throwIfAborted();
	const limit = memoryLimit(minutes);
	const size = Number(req.headers["content-length"]);
	if (!Number.isSafeInteger(size) || size <= 44 || size % 2)
		throw new ImportError(415, invalidAudio);
	if (size > pcmBytes(limit))
		throw new ImportError(413, `Choose up to ${limit} minutes of speech.`);
	const wav = Buffer.alloc(size);
	const abort = () => req.destroy();
	signal.addEventListener("abort", abort, { once: true });
	try {
		let offset = 0;
		for await (const part of req.iterator({ destroyOnReturn: false })) {
			signal.throwIfAborted();
			if (!Buffer.isBuffer(part) || offset + part.length > size)
				throw new ImportError(415, invalidAudio);
			part.copy(wav, offset);
			offset += part.length;
			progress.percent = Math.floor((100 * offset) / size);
		}
		signal.throwIfAborted();
		const header = pcmHeader(wav, offset, limit);
		if (!header || offset !== size) throw new ImportError(415, invalidAudio);
		for (let i = header.offset; i < size; i += 2) {
			if (Math.abs(wav.readInt16LE(i)) > 8)
				return { wav, duration: header.duration };
		}
		throw new ImportError(
			422,
			"The audio track is silent. Choose a recording with audible speech.",
		);
	} catch (error) {
		wav.fill(0);
		throw error;
	} finally {
		signal.removeEventListener("abort", abort);
	}
}

export function temporaryTranscript(text: string, duration: number) {
	if (Buffer.byteLength(text) > MAX_BYTES)
		throw new ImportError(
			413,
			"The generated transcript exceeds 1 MiB. Split the recording and retry.",
		);
	const cues = [];
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim()) continue;
		const match =
			/^\[(\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3})\][ \t]+(.*)$/.exec(
				line,
			);
		if (!match)
			throw new ImportError(
				422,
				"The recognizer returned an invalid timestamped line.",
			);
		if (match[2].trim()) cues.push(`${match[1]}\n${match[2].trim()}`);
	}
	try {
		return makeRecognizedTranscript(`WEBVTT\n\n${cues.join("\n\n")}`, duration);
	} catch (error) {
		throw new ImportError(
			422,
			error instanceof Error
				? error.message
				: "The recognizer returned unreadable speech.",
		);
	}
}

// A slow PC can take longer than the source runs. Bound the recognizer
// separately from the local transfer and the account's recording limit.
export function speechDeadlineMs(seconds: number) {
	if (
		!Number.isFinite(seconds) ||
		seconds <= 0 ||
		seconds > proRecordingMinutes * 60
	)
		throw new ImportError(415, invalidAudio);
	return Math.max(300_000, Math.ceil(seconds * 3_000) + 120_000);
}

const windows = process.platform === "win32";
const childEnv = windows
	? {
			SystemRoot: process.env.SystemRoot,
			WINDIR: process.env.SystemRoot,
			PATH: process.env.PATH,
		}
	: { PATH: "/usr/bin:/bin", LC_ALL: "C" };

function supportsAvx2(dir: string, signal: AbortSignal) {
	return new Promise<boolean>((resolve) => {
		execFile(
			join(dir, "whisper-capabilities.exe"),
			[],
			{
				signal,
				env: childEnv,
				windowsHide: true,
				timeout: 2_000,
				maxBuffer: 128,
				encoding: "utf8",
			},
			(error, stdout) => resolve(!error && stdout.trim() === "avx2"),
		);
	});
}

type Acceleration = "avx2" | "metal" | "cpu";
export function speechOptions(detailed: boolean, accelerator: Acceleration) {
	return [
		...(detailed ? [] : ["-bs", "1", "-bo", "1"]),
		...(accelerator === "metal" ? [] : ["-ng"]),
	];
}

class WorkerFailed extends Error {}

export async function recognizeTemporarySpeech(
	wav: Buffer,
	speechDir: string,
	signal: AbortSignal,
	progress: Progress,
	reserve: (seconds: number) => void,
	threads: number,
	minutes = maxRecordingMinutes,
	detailed = false,
) {
	signal.throwIfAborted();
	const limit = memoryLimit(minutes);
	const info = pcmHeader(wav, wav.length, limit);
	if (!info) throw new ImportError(415, invalidAudio);
	reserve(Math.ceil(info.duration));
	progress.stage = "transcribing";
	progress.percent = null;
	const timeout = speechDeadlineMs(info.duration);
	// Avoid cold GPU initialization on short clips. A failed feature check
	// always leaves the ordinary x64 path available.
	const acceleration: Acceleration =
		windows && (await supportsAvx2(speechDir, signal))
			? "avx2"
			: process.platform === "darwin" &&
					process.arch === "arm64" &&
					info.duration >= 120
				? "metal"
				: "cpu";
	const started = performance.now();
	const run = (mode: Acceleration) =>
		new Promise<string>((resolve, reject) => {
			signal.throwIfAborted();
			const helper =
				mode === "avx2"
					? "whisper-avx2.exe"
					: windows
						? "whisper-cli.exe"
						: "whisper-cli";
			// whisper.cpp 1.8.3 defaults the output base to the input ("-"), which
			// disables stdout timestamps. Set a base without selecting any file
			// writer. In particular, -ovtt -of - targets CON on Windows.
			const child = spawn(
				join(speechDir, helper),
				[
					"-m",
					join(speechDir, "model.bin"),
					"-f",
					"-",
					"-of",
					"memory",
					"-l",
					"en",
					"-np",
					"-pp",
					...speechOptions(detailed, mode),
					"-t",
					String(threads),
				],
				{
					signal,
					env: childEnv,
					windowsHide: true,
					timeout: Math.max(
						1,
						timeout - Math.floor(performance.now() - started),
					),
					killSignal: "SIGKILL",
					stdio: ["pipe", "pipe", "pipe"],
				},
			);
			const output: Buffer[] = [];
			let size = 0,
				failed = false;
			const fail = () => {
				failed = true;
				child.kill("SIGKILL");
			};
			child.on("error", () => {
				failed = true;
			});
			child.stdin.on("error", fail);
			child.stdout.on("error", fail);
			child.stderr.on("error", fail);
			child.stdout.on("data", (chunk: Buffer) => {
				size += chunk.length;
				if (size > MAX_BYTES) return fail();
				output.push(chunk);
			});
			child.stderr.setEncoding("utf8");
			child.stderr.on(
				"data",
				readWhisperProgress((value) => {
					progress.percent = Math.max(progress.percent ?? 0, value);
				}),
			);
			child.once("close", (code) => {
				if (size > MAX_BYTES)
					return reject(
						new ImportError(
							413,
							"The generated transcript exceeds 1 MiB. Split the recording and retry.",
						),
					);
				if (failed || code !== 0 || signal.aborted)
					return reject(new WorkerFailed());
				resolve(Buffer.concat(output).toString("utf8"));
			});
			child.stdin.end(wav);
		});
	let text: string;
	try {
		try {
			text = await run(acceleration);
		} catch (error) {
			signal.throwIfAborted();
			if (
				!(error instanceof WorkerFailed) ||
				acceleration === "cpu" ||
				performance.now() - started > 30_000 ||
				(progress.percent ?? 0) > 0
			)
				throw error;
			// Only retry an early accelerator failure, within the original deadline
			// and usage reservation. Never replay finished work or a canceled job.
			text = await run("cpu");
		}
	} catch (error) {
		signal.throwIfAborted();
		if (!(error instanceof WorkerFailed)) throw error;
		throw new ImportError(
			422,
			performance.now() - started >= timeout - 1000
				? "Transcription reached its time limit. Try a shorter recording in Fast mode."
				: "Local transcription did not finish. Retry in Fast mode or choose a shorter recording.",
		);
	}
	signal.throwIfAborted();
	progress.stage = "finalizing";
	progress.percent = null;
	return temporaryTranscript(text, info.duration);
}
