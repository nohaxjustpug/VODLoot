import { assertEncryptedVolume } from "./encrypted-volume.ts";
import { lstatSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isDeadWorker, workerStarted } from "./transcription-jobs.ts";

/** Each private preview reclaims only FIRSTCUT scratch owned by a dead local worker. */
export function recordingWorkPrefix(directory: string) {
	const root = join(directory, "recording-work");
	mkdirSync(root, { mode: 0o700, recursive: true });
	if (!lstatSync(root).isDirectory())
		throw new Error("Invalid recording work directory.");
	assertEncryptedVolume(root);
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		const owner = /^(\d{1,10})_((?:[a-f0-9]{2}){0,128})_[a-zA-Z0-9]{6}$/.exec(
			entry.name,
		);
		if (
			entry.isDirectory() &&
			owner &&
			isDeadWorker(
				Number(owner[1]),
				Buffer.from(owner[2], "hex").toString() || undefined,
			)
		)
			rmSync(join(root, entry.name), { recursive: true, force: true });
	}
	return join(
		root,
		`${process.pid}_${Buffer.from(workerStarted()).toString("hex")}_`,
	);
}
