// The clock job can only make a backup and restore it to a fresh disposable
// directory. No ticket issuance, owner actions, key generation or public listener.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	closeSync,
	createReadStream,
	createWriteStream,
	existsSync,
	fsyncSync,
	lstatSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmdirSync,
	rmSync,
	statfsSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { readBackupMark } from "../server/backup-evidence.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import {
	listenerLayout,
	type Profile,
	pairedMetadata,
	serviceRoles,
	verifyHealth,
	verifyHostedHealth,
} from "./health-profile.ts";
import { backupDrill, issuerStatus } from "./issuer-recovery.ts";

export { verifyHealth };

export const basePath = "/srv/vodloot/issuer-v1";
export const outputPath = "/srv/vodloot/watch";
const hour = 3600000;
const records = ["accounts.fcb", "issuer.fcb"] as const;
const bundlePattern = /^issuer-(\d{13})-[a-zA-Z0-9]{6}$/;
function privateItem(path: string, folder = false) {
	const info = lstatSync(path);
	assert(realpathSync(path) === path && info.uid === process.getuid?.());
	assert(folder ? info.isDirectory() : info.isFile() && info.nlink === 1);
	assert.equal(info.mode & 0o777, folder ? 0o700 : 0o600);
	return info.size;
}
function sync(path: string) {
	const fd = openSync(path, "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}
function publish(folder: string, name: string, info: object) {
	const temp = mkdtempSync(join(folder, ".write-"));
	try {
		const file = join(temp, name);
		writeFileSync(file, `${JSON.stringify(info)}\n`, {
			flag: "wx",
			mode: 0o600,
			flush: true,
		});
		chmodSync(file, 0o640);
		renameSync(file, join(folder, name));
		sync(folder);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}
async function digest(path: string) {
	const hash = createHash("sha256");
	for await (const b of createReadStream(path)) hash.update(b);
	return hash.digest("hex");
}
// Only prune folders marked as ours after a complete verified run. Never
// select manual archives, unrecognized files, linked entries or failed drills.
export function prune(archives: string, now: number) {
	privateItem(archives, true);
	const safe: string[] = [];
	for (const name of readdirSync(archives).sort().reverse()) {
		const when = Number(bundlePattern.exec(name)?.[1]);
		if (!when || when > now) continue;
		const folder = join(archives, name);
		privateItem(folder, true);
		const mark = join(folder, "automatic.json");
		if (!existsSync(mark)) continue;
		if (
			readdirSync(folder).sort().join(",") !==
			"accounts.fcb,automatic.json,issuer.fcb"
		)
			continue;
		assert(privateItem(mark) < 512);
		const item = JSON.parse(readFileSync(mark, "utf8"));
		if (item.bundle !== name || item.policy !== "vodloot-scheduled-v1")
			continue;
		for (const file of records) privateItem(join(folder, file));
		safe.push(name);
	}
	for (const name of safe.slice(14)) {
		if (now - Number(bundlePattern.exec(name)?.[1]) > 7 * 24 * hour) {
			const dir = join(archives, name);
			for (const file of [...records, "automatic.json"])
				rmSync(join(dir, file));
			// Refuse to remove unexpected content, even if it appeared during pruning.
			rmdirSync(dir);
		}
	}
}

export async function scheduledBackup(root: string, base: string, out: string) {
	assertEncryptedVolume(out);
	const work = join(base, "recovery");
	for (const key of ["accounts.key", "identity.key"])
		assert.equal(privateItem(join(work, "keys", key)), 32);
	const { bundle } = await backupDrill(root, base);
	assert(bundlePattern.test(bundle));
	const status = issuerStatus(base);
	assert(status.recentRestore && status.ownerBound && status.diskReady);
	const archives = join(work, "archives"),
		src = join(archives, bundle);
	privateItem(src, true);
	const temp = mkdtempSync(join(out, ".copy-"));
	const files: Record<string, { sha256: string; bytes: number }> = {};
	try {
		for (const file of records) {
			const from = join(src, file),
				to = join(temp, file);
			const bytes = privateItem(from);
			assert(
				bytes > 48 &&
					bytes <= (file === "accounts.fcb" ? 256 * 1024 ** 2 : 8192),
			);
			await pipeline(
				createReadStream(from),
				createWriteStream(to, { flags: "wx", mode: 0o600 }),
			);
			assert.equal(lstatSync(to).gid, lstatSync(out).gid);
			const sha256 = await digest(from);
			assert.equal(sha256, await digest(to));
			files[file] = { sha256, bytes };
			chmodSync(to, 0o640);
			sync(to);
		}
		const when = readBackupMark(work, "restore")?.at;
		assert(when && when <= Date.now() && Date.now() - when < 15 * 60000);
		const report = { bundle, when, files };
		// Keep one encrypted pair ready for an authenticated read-only pull.
		// The reader checks both digests against the same record before committing.
		for (const file of records) renameSync(join(temp, file), join(out, file));
		publish(out, "latest.json", report);
		writeFileSync(
			join(src, "automatic.json"),
			JSON.stringify({ bundle, policy: "vodloot-scheduled-v1" }),
			{ mode: 0o600, flag: "wx", flush: true },
		);
		prune(archives, Date.now());
		return report;
	} finally {
		rmSync(temp, { force: true, recursive: true });
	}
}
const command = (exe: string, ...args: string[]) =>
	execFileSync(exe, args, {
		timeout: 5000,
		encoding: "utf8",
		stdio: "pipe",
	}).trim();
export function warnings(checks: Record<string, boolean>) {
	return Object.entries(checks)
		.filter(([, v]) => !v)
		.map(([k]) => k);
}
function freshRecord(out: string, now: number) {
	const file = join(out, "latest.json");
	const st = lstatSync(file);
	assert(st.isFile() && st.nlink === 1 && st.size <= 2048);
	const raw = readFileSync(file, "utf8");
	const latest = JSON.parse(raw);
	const started = Number(bundlePattern.exec(latest.bundle)?.[1]);
	assert(
		Number.isSafeInteger(latest.when) &&
			started <= latest.when &&
			latest.when - started < 900000 &&
			now >= latest.when &&
			now - latest.when < 14 * hour,
	);
	for (const name of records) {
		const stat = lstatSync(join(out, name));
		const { bytes, sha256 } = latest.files[name];
		assert(
			stat.isFile() &&
				stat.nlink === 1 &&
				stat.size === bytes &&
				bytes > 48 &&
				bytes <= (name === "accounts.fcb" ? 256 * 1024 ** 2 : 8192),
		);
		assert(typeof sha256 === "string" && /^[a-f0-9]{64}$/.test(sha256));
	}
	return { raw, latest };
}

export function backupFresh(out: string, now = Date.now()) {
	try {
		freshRecord(out, now);
		return true;
	} catch {
		return false;
	}
}

// Verify the same record before and after reading the sealed pair. The
// hosted health worker cannot access backup keys or open the archives.
export async function hostedRecoveryFresh(out: string, now = Date.now()) {
	try {
		const { raw, latest } = freshRecord(out, now);
		for (const name of records)
			if ((await digest(join(out, name))) !== latest.files[name].sha256)
				return false;
		return freshRecord(out, now).raw === raw;
	} catch {
		return false;
	}
}

export async function monitor(
	base: string,
	out: string,
	profile: Profile = "private",
) {
	const now = Date.now();
	const checks: Record<string, boolean> = {
		storage: false,
		freeSpace: false,
		memory: false,
		service: false,
		tls: false,
		backup: false,
		timers: false,
		firewallService: false,
		privatePorts: false,
	};
	const active = (name: string) => {
		try {
			return command("/usr/bin/systemctl", "is-active", name) === "active";
		} catch {
			return false;
		}
	};
	try {
		assertEncryptedVolume(base);
		checks.storage =
			readFileSync("/proc/swaps", "utf8").trim().split("\n").length === 1;
		const fs = statfsSync(base),
			os = statfsSync("/");
		checks.freeSpace =
			fs.bavail * fs.bsize >= 5 * 1024 ** 3 &&
			os.bavail * os.bsize >= 2 * 1024 ** 3;
		checks.memory =
			Number(
				readFileSync("/proc/meminfo", "utf8").match(
					/MemAvailable:\s+(\d+)/,
				)?.[1],
			) >=
			384 * 1024;
		checks.service = serviceRoles(
			profile,
			(unit) =>
				command(
					"/usr/bin/systemctl",
					"show",
					"-p",
					"ActiveState",
					"--value",
					unit,
				),
			(unit) =>
				command(
					"/usr/bin/systemctl",
					"show",
					"-p",
					"NRestarts",
					"--value",
					unit,
				),
		);
		checks.timers =
			active("vodloot-backup.timer") && active("vodloot-health.timer");
		checks.firewallService = active("ufw.service");
		const listeners = command("/usr/bin/ss", "-H", "-lntu");
		checks.privatePorts = listenerLayout(profile, listeners);
	} catch {}
	try {
		const ca = readFileSync(join(base, "identity", "cert.pem"));
		// The installer process never changes the issuer or its loopback TLS.
		if (profile === "private" || typeof profile === "object")
			await verifyHealth(ca);
		else
			await verifyHostedHealth(
				profile,
				ca,
				profile === "paired" ? pairedMetadata(base) : undefined,
			);
		checks.tls = true;
	} catch {}
	try {
		const result = command(
			"/usr/bin/systemctl",
			"show",
			"-p",
			"Result",
			"--value",
			"vodloot-backup.service",
		);
		checks.backup =
			result === "success" &&
			(profile === "private" || typeof profile === "object"
				? backupFresh(out, now)
				: await hostedRecoveryFresh(out, now));
	} catch {}
	const report = { checked: now, alerts: warnings(checks) };
	publish(out, "health.json", report);
	return report;
}
