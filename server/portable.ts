import { open } from "node:fs/promises";
import { maxRecordingMinutes } from "../src/recording-limits.ts";

export const portableAudio = () =>
	process.platform === "linux" || process.env.FIRSTCUT_PORTABLE_AUDIO === "1";
export const pcmBytes = (minutes: number) => 44 + minutes * 60 * 32000;
export const pcmLimit = pcmBytes(maxRecordingMinutes);

// Admit only the single, canonical PCM chunk produced by the browser. No metadata,
// extra tracks or trailing bytes reach the private recognizer on this path.
export function pcmHeader(
	header: Buffer,
	size: number,
	minutes = maxRecordingMinutes,
) {
	if (
		header.length < 44 ||
		!Number.isSafeInteger(size) ||
		size <= 44 ||
		size > pcmBytes(minutes) ||
		size % 2 ||
		header.toString("latin1", 0, 4) !== "RIFF" ||
		header.readUInt32LE(4) !== size - 8 ||
		header.toString("latin1", 8, 16) !== "WAVEfmt " ||
		header.readUInt32LE(16) !== 16 ||
		header.readUInt16LE(20) !== 1 ||
		header.readUInt16LE(22) !== 1 ||
		header.readUInt32LE(24) !== 16000 ||
		header.readUInt32LE(28) !== 32000 ||
		header.readUInt16LE(32) !== 2 ||
		header.readUInt16LE(34) !== 16 ||
		header.toString("latin1", 36, 40) !== "data" ||
		header.readUInt32LE(40) !== size - 44
	)
		return null;
	return {
		duration: (size - 44) / 32000,
		type: "WAVE",
		offset: 44,
		audioBytes: size - 44,
	};
}

export async function pcmInfo(path: string, minutes = maxRecordingMinutes) {
	const file = await open(path, "r");
	try {
		const { size } = await file.stat();
		const header = Buffer.alloc(44);
		if ((await file.read(header, 0, 44, 0)).bytesRead !== 44) return null;
		return pcmHeader(header, size, minutes);
	} finally {
		await file.close();
	}
}
