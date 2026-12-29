import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { healthProfile } from "./health-profile.ts";
import { basePath, monitor, outputPath, scheduledBackup } from "./scheduled.ts";

process.umask(0o077);
const action = process.argv[2];
try {
	assert(
		(action === "backup" && process.argv.length === 3) ||
			(action === "health" && process.argv.length <= 4),
	);
	const root = dirname(fileURLToPath(import.meta.url));
	assert.equal(root, "/usr/local/lib/vodloot-watch");
	assert.equal(process.platform, "linux");
	assert(
		process.getuid?.() &&
			String(process.getuid()) ===
				readFileSync(join(basePath, "service.uid"), "utf8").trim(),
	);
	assert(
		readFileSync("/proc/self/cgroup", "utf8")
			.trim()
			.endsWith(`/system.slice/vodloot-${action}.service`),
	);
	for (const file of [
		root,
		basePath,
		join(basePath, "identity"),
		join(root, "worker.mjs"),
	]) {
		assert.equal(realpathSync(file), file);
		assert.equal(lstatSync(file).uid, 0);
		assert.equal(lstatSync(file).mode & 0o022, 0);
	}
	assertEncryptedVolume(outputPath);
	const info = lstatSync(outputPath);
	assert(
		realpathSync(outputPath) === outputPath &&
			info.isDirectory() &&
			info.uid === process.getuid?.() &&
			(info.mode & 0o7777) === 0o2750,
	);
	assert.equal(
		String(info.gid),
		readFileSync(join(root, "operator.gid"), "utf8").trim(),
	);
	assert.equal(
		readFileSync("/proc/swaps", "utf8").trim().split("\n").length,
		1,
	);
	process.env.FIRSTCUT_BILLING = "off";
	process.env.FIRSTCUT_ACCOUNT_DIR = join(basePath, "accounts");
	if (action === "backup") {
		assert.equal(
			readFileSync(join(basePath, "identity/public.pem"), "utf8"),
			readFileSync(join(root, "public.pem"), "utf8"),
		);
		await scheduledBackup(root, basePath, outputPath);
		console.log("Encrypted backup and detached restore verified.");
	} else {
		const report = await monitor(
			basePath,
			outputPath,
			healthProfile(process.argv[3]),
		);
		if (report.alerts.length) {
			console.error("Review", report.alerts.join(", "));
			process.exitCode = 1;
		} else
			console.log(
				"Expected services, resources, TLS and recovery freshness checked.",
			);
	}
} catch {
	console.error(
		"Operation failed. Check the encrypted mount, service identity, storage and backup status.",
	);
	process.exitCode = 1;
}
