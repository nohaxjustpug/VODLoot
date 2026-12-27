import { open } from "node:fs/promises";
import { maxRecordingMinutes } from "../src/recording-limits.ts";

export const portableAudio = () =>
	process.platform === "linux" || process.env.FIRSTCUT_PORTABLE_AUDIO === "1";
export const pcmLimit = 44 + maxRecordingMinutes * 60 * 32000;

// Admit only the single, canonical PCM chunk produced by the browser. No metadata,
// extra tracks or trailing bytes reach the private recognizer on this path.
export async function pcmInfo(path: string) {
	const file = await open(path, "r");
	try {
		const { size } = await file.stat();
		const header = Buffer.alloc(44);
		if (
			size <= 44 ||
			size > pcmLimit ||
			size % 2 ||
			(await file.read(header, 0, 44, 0)).bytesRead !== 44 ||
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
	} finally {
		await file.close();
	}
}
