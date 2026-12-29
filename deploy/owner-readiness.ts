import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { readBackupMark } from "../server/backup-evidence.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { pairedMetadata } from "./health-profile.ts";
import { verifyRunningBeta } from "./hosted.ts";
import { backupFresh } from "./scheduled.ts";

function published(path: string) {
	const info = lstatSync(path);
	assert(info.isFile() && info.nlink === 1 && info.size <= 2048);
	if (process.getuid)
		assert(info.uid === process.getuid() && !(info.mode & 0o027));
	return JSON.parse(readFileSync(path, "utf8"));
}

// The scheduled worker publishes latest.json only after a detached restore.
// Its subsequent health check verifies both encrypted files in full. Check
// that these reports cover the current account snapshot without opening
// recovery keys, archives or installer payloads in the owner process.
export function currentTesterEvidence(
	accounts: string,
	watch: string,
	now: number,
): boolean {
	try {
		const health = published(join(watch, "health.json"));
		const latest = published(join(watch, "latest.json"));
		if (!backupFresh(watch, now)) return false;
		const restore = readBackupMark(accounts, "restore");
		const backup = readBackupMark(accounts, "backup");
		if (!backup || backup.id !== restore?.id) return false;
		const start = /^issuer-(\d{13})-[a-zA-Z0-9]{6}$/.exec(latest.bundle);
		return (
			!!start &&
			Number.isSafeInteger(latest.when) &&
			Number.isSafeInteger(health.checked) &&
			Number(start[1]) <= backup.at &&
			backup.at <= restore.at &&
			restore.at <= latest.when &&
			latest.when <= health.checked &&
			health.checked <= now &&
			now - health.checked < 10 * 60_000 &&
			Array.isArray(health.alerts) &&
			health.alerts.length === 0
		);
	} catch {
		return false;
	}
}

// Only gate issuing new links. The authenticated owner must still be able
// to cancel a pending link or end tester access during a service outage.
export async function testerReadiness(
	base: string,
	watch: string,
): Promise<boolean> {
	try {
		const uid = process.getuid?.();
		assert(process.platform === "linux" && uid);
		assert(readFileSync("/proc/swaps", "utf8").trim().split("\n").length === 1);
		const accounts = join(base, "accounts");
		for (const dir of [accounts, watch]) {
			const info = lstatSync(dir);
			assert(
				info.isDirectory() && info.uid === uid && realpathSync(dir) === dir,
			);
			assert(!(info.mode & (dir === accounts ? 0o077 : 0o027)));
			assertEncryptedVolume(dir);
		}
		const disk = statfsSync(accounts);
		if (disk.bavail * disk.bsize < 5 * 1024 ** 3) return false;
		const path = join(base, "identity", "cert.pem");
		const cert = lstatSync(path);
		assert(cert.isFile() && cert.nlink === 1 && cert.size <= 16384);
		assert(
			cert.uid === 0 && !(cert.mode & 0o022) && realpathSync(path) === path,
		);
		await verifyRunningBeta(pairedMetadata(base), readFileSync(path));
		return currentTesterEvidence(accounts, watch, Date.now());
	} catch {
		return false;
	}
}
