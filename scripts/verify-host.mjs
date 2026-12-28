// Exercises disposable loopback services only. This cannot attest to external TLS,
// backups on another machine, the host firewall, or who has access to the keys.
import { spawnSync } from "node:child_process";
import { statfsSync, statSync } from "node:fs";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";

const linux = process.platform === "linux";
if (
	!linux &&
	!(process.platform === "darwin" && process.argv[2] === "--mac-rehearsal")
)
	throw Error(
		"Linux host required. Use --mac-rehearsal for a local rehearsal only.",
	);
if (process.getuid() === 0) throw Error("Run as a dedicated non-root user.");
const temp = tmpdir();
const info = statSync(temp);
if (info.uid !== process.getuid() || info.mode & 0o077)
	throw Error("Choose a private TMPDIR with permissions 0700.");
assertEncryptedVolume(temp);
const disk = statfsSync(temp);
if (disk.bavail * disk.bsize < 4 * 1024 ** 3)
	throw Error("Free 4 GiB or more on the encrypted test volume.");
const env = Object.fromEntries(
	Object.entries(process.env).filter(([key]) =>
		["HOME", "PATH", "LANG", "TMPDIR", "CHROME_PATH"].includes(key),
	),
);
const full = process.env.FIRSTCUT_TEST_LONG === "1";
console.log("Disposable private host checks", {
	platform: process.platform,
	arch: process.arch,
	node: process.version,
	logicalCpus: availableParallelism(),
	memoryMiB: Math.floor(totalmem() / 1048576),
	full,
});
function run(name, args, extra = {}) {
	console.log("Starting", name);
	const { status, signal } = spawnSync(process.execPath, args, {
		env: {
			...env,
			FIRSTCUT_BILLING: "off",
			FIRSTCUT_THREADS: "2",
			FIRSTCUT_WORKERS: "2",
			...extra,
		},
		stdio: "inherit",
	});
	if (status !== 0)
		throw Error(`${name} stopped with ${signal ?? status}. Hold invitations.`);
}
run("Private storage and queue limits", [
	"--test",
	"tests/host-safety.test.ts",
	"tests/private-origin.test.ts",
	"tests/workspace-backup.test.ts",
	"tests/stripe-test.test.ts",
	"tests/billing.test.ts",
]);
run("Offline payment and restore checks", ["tests/stripe-lifecycle.mjs"]);
run("Pro payment and restore checks", ["tests/stripe-lifecycle.mjs", "pro"]);
run("Tester signup and Intel Lite", ["tests/intel-browser.mjs"]);
for (const workers of ["1", "2"])
	run("Six simultaneous uploads", ["tests/host-drill.mjs"], {
		FIRSTCUT_WORKERS: workers,
	});
if (full)
	run(
		"Two 30-minute sources with four shorter imports",
		["tests/host-drill.mjs"],
		{ FIRSTCUT_TEST_LONG: "1" },
	);
run("Starter caps and cancellation", ["tests/starter-live.mjs"]);
if (full)
	run("Complete 90-minute Starter import", ["tests/starter-live.mjs"], {
		FIRSTCUT_TEST_LONG: "1",
	});
for (const file of ["accounts-browser", "restore-browser"])
	run(file, [`tests/${file}.mjs`], {
		FIRSTCUT_TEST_HOST: "1",
		FIRSTCUT_TEST_SPEECH: "1",
	});
console.log(
	"PASS disposable loopback suite",
	process.platform,
	full ? "including long sources" : "short run only",
	"External review still required.",
);
