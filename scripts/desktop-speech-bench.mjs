// From the checkout on Apple silicon after building the Mac candidate:
//   node scripts/desktop-speech-bench.mjs [--compare]
// --compare requires the earlier CPU-only build in .tools/mac-speech/build.
// Synthetic speech only. File extraction, app startup and storage are excluded.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pcmBytes, pcmHeader } from "../server/portable.ts";
import {
	recognizeTemporarySpeech,
	temporaryTranscript,
} from "../server/temporary-speech.ts";
import { analyze, parseTranscript, SAMPLE } from "../src/engine.ts";

assert.equal(process.platform, "darwin");
assert.equal(process.arch, "arm64");
assert(
	process.argv.length === 2 ||
		(process.argv.length === 3 && process.argv[2] === "--compare"),
);
const speech = resolve(
	".tools/mac-beta/VODLoot-darwin-arm64/VODLoot.app/Contents/Resources/engine/.tools/speech",
);
const seconds = 1800;
const threads = 4;
const checksum = (data) => createHash("sha256").update(data).digest("hex");

function syntheticAudio() {
	const dir = mkdtempSync(join(tmpdir(), "vodloot-speech-"));
	try {
		const text = join(dir, "sample.txt");
		const file = join(dir, "sample.wav");
		writeFileSync(
			text,
			`${parseTranscript(SAMPLE)
				.map((s) => s.text)
				.join(" ")}\n`,
		);
		execFileSync(
			"/usr/bin/say",
			["-r", "156", "-f", text, "-o", file, "--data-format=LEI16@16000"],
			{ timeout: 30_000 },
		);
		const sample = readFileSync(file);
		assert.equal(sample.toString("ascii", 0, 4), "RIFF");
		assert.equal(sample.toString("ascii", 8, 12), "WAVE");
		// macOS can include extra WAV chunks. Copy just the mono samples
		// into the browser's canonical 44-byte PCM container in memory.
		const wav = Buffer.alloc(pcmBytes(seconds / 60));
		Buffer.from(
			"524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000",
			"hex",
		).copy(wav);
		wav.writeUInt32LE(wav.length - 8, 4);
		wav.writeUInt32LE(wav.length - 44, 40);
		let formatChecked = false;
		for (let pos = 12; pos + 8 <= sample.length; ) {
			const tag = sample.toString("ascii", pos, pos + 4);
			const length = sample.readUInt32LE(pos + 4);
			pos += 8;
			assert(pos + length <= sample.length);
			if (tag === "fmt ") {
				assert(
					length >= 16 &&
						sample.subarray(pos, pos + 16).equals(wav.subarray(20, 36)),
				);
				formatChecked = true;
			}
			if (tag === "data") {
				assert(formatChecked && length > 0 && length % 2 === 0);
				wav.fill(sample.subarray(pos, pos + length), 44);
				assert.equal(pcmHeader(wav, wav.length)?.duration, seconds);
				return wav;
			}
			pos += length + (length % 2);
		}
		throw Error("No PCM samples in the synthesized speech.");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const audio = syntheticAudio();
console.log(
	JSON.stringify({
		fixture: "Repeated VODLoot demo in the default macOS voice at 156 wpm",
		seconds,
		threads,
		cpu: cpus()[0].model,
		audioSha256: checksum(audio),
		modelSha256: checksum(readFileSync(join(speech, "model.bin"))),
	}),
);

async function measure(mode, transcribe) {
	const start = performance.now();
	const transcript = await transcribe();
	const recognized = performance.now();
	const cues = parseTranscript(transcript);
	const endMs = cues.at(-1)?.end_ms;
	assert(
		endMs >= seconds * 1000 - 2000 && endMs <= seconds * 1000,
		"Transcript did not reach the final two seconds.",
	);
	const moments = analyze(cues, "synthetic-speech");
	assert(moments.length > 0);
	assert(
		moments.every(
			(m) => m.start_ms >= 0 && m.end_ms <= endMs && m.evidence.length > 0,
		),
	);
	console.log(
		JSON.stringify({
			mode,
			speechMs: Math.round(recognized - start),
			analysisMs: Math.round(performance.now() - recognized),
			cues: cues.length,
			endMs,
			moments: moments.length,
		}),
	);
}

if (process.argv[2] === "--compare") {
	await measure("Previous CPU settings", () => {
		const raw = execFileSync(
			".tools/mac-speech/build/bin/whisper-cli",
			[
				"-m",
				join(speech, "model.bin"),
				"-f",
				"-",
				"-of",
				"memory",
				"-l",
				"en",
				"-np",
				"-pp",
				"-t",
				String(threads),
				"-ng",
			],
			{
				input: audio,
				encoding: "utf8",
				timeout: 480_000,
				stdio: ["pipe", "pipe", "pipe"],
			},
		);
		return temporaryTranscript(raw, seconds);
	});
}

await measure(
	"Fast with packaged helper and automatic CPU fallback",
	async () => {
		const reservations = [];
		const progress = { stage: "uploading", percent: null };
		const result = await recognizeTemporarySpeech(
			audio,
			speech,
			AbortSignal.timeout(480_000),
			progress,
			(duration) => reservations.push(duration),
			threads,
		);
		assert.deepEqual(reservations, [seconds]);
		assert.equal(progress.stage, "finalizing");
		return result;
	},
);
