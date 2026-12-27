import {
	openSync,
	constants,
	closeSync,
	fstatSync,
	readFileSync,
	renameSync,
	writeFileSync,
	rmSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

type Kind = "backup" | "restore";
export function readBackupMark(
	directory: string,
	kind: Kind,
): { id: string; at: number } | null {
	let fd: number | undefined;
	try {
		fd = openSync(
			join(directory, `last-${kind}.json`),
			constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW,
		);
		const stat = fstatSync(fd);
		if (!stat.isFile() || stat.size > 256) return null;
		const mark = JSON.parse(readFileSync(fd, "utf8"));
		return typeof mark.id === "string" &&
			/^[a-f0-9]{24}$/.test(mark.id) &&
			Number.isSafeInteger(mark.at) &&
			mark.at > 0
			? { id: mark.id, at: mark.at }
			: null;
	} catch {
		return null;
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}
export function backupEvidence(directory: string) {
	return {
		lastBackupAt: readBackupMark(directory, "backup")?.at ?? null,
		lastRestoreAt: readBackupMark(directory, "restore")?.at ?? null,
	};
}
export function recordBackupMark(
	directory: string,
	stage: string,
	kind: Kind,
	id: string,
) {
	const temporary = join(stage, randomUUID());
	try {
		writeFileSync(temporary, JSON.stringify({ id, at: Date.now() }), {
			mode: 0o600,
			flag: "wx",
			flush: true,
		});
		renameSync(temporary, join(directory, `last-${kind}.json`));
	} finally {
		rmSync(temporary, { force: true });
	}
}
