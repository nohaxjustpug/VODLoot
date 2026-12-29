// Offline only. Supply the recovery passphrase on stdin, without a newline.
// verify ARCHIVE BACKUP PINS | restore ARCHIVE BACKUP PINS NEW_TARGET
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, scryptSync } from "node:crypto";
import {
	closeSync,
	constants,
	copyFileSync,
	createReadStream,
	fsyncSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	readdirSync,
	realpathSync,
	renameSync,
	rmSync,
	rmdirSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

process.umask(0o077);
const root = realpathSync(join(import.meta.dirname, ".."));
// The released Mac backup format. Never execute a recovery program taken
// from a downloaded snapshot, or silently follow changes to its key format.
const reviewed = {
	"deploy/mac-recovery.mjs":
		"229e37c8af2f894af48f43999f5158a538ec17f3689dc8fff271ce963b0f6fa8",
	"server/backup-envelope.ts":
		"ca03ce6c80b88001cf59521c5ceeca4589f3a4c73bd4f04921569a20637d4426",
	"server/encrypted-volume.ts":
		"42f608697c017a76614e577196dd018d12036f4863b24241278037cdbb21452c",
	"server/windows-storage.ts":
		"8076b1404a83c7832ecd8fdc477c3aefbe02237b3d86107e541694be12a08476",
};
const limits = { "accounts.fcb": 256 * 1024 ** 2, "issuer.fcb": 8192 };
const keys = ["accounts.key", "identity.key"];
let phase = "checking the offline tools and private folders";

function check(path, folder = false) {
	const st = lstatSync(path);
	assert.equal(realpathSync(path), path);
	assert.equal(st.uid, process.getuid());
	assert(folder ? st.isDirectory() : st.isFile() && st.nlink === 1);
	assert.equal(st.mode & 0o777, folder ? 0o700 : 0o600);
	return st.size;
}
function separate(a, b) {
	assert(a !== b && !a.startsWith(b + sep) && !b.startsWith(a + sep));
}
function snapshot(from, to, name, limit) {
	const src = join(from, name),
		dst = join(to, name);
	const bytes = check(src);
	assert(bytes > 0 && bytes <= limit);
	copyFileSync(src, dst, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
	assert.equal(check(dst), bytes);
	return bytes;
}
async function stageArchive(source, dest) {
	const name = basename(source);
	const id = /^issuer-(\d{13})-[A-Za-z0-9]{6}$/.exec(name);
	assert(id);
	assert.deepEqual(readdirSync(source).sort(), [
		"accounts.fcb",
		"issuer.fcb",
		"latest.json",
	]);
	const mark = join(source, "latest.json");
	assert(check(mark) <= 2048);
	const raw = readFileSync(mark, "utf8");
	const report = JSON.parse(raw);
	assert.equal(raw, `${JSON.stringify(report)}\n`);
	assert.deepEqual(Object.keys(report).sort(), ["bundle", "files", "when"]);
	assert.equal(report.bundle, name);
	// Historical recovery is intentional. Freshness for admission is separate.
	assert(Number.isSafeInteger(report.when) && report.when >= Number(id[1]));
	assert.deepEqual(Object.keys(report.files).sort(), Object.keys(limits));
	for (const [file, max] of Object.entries(limits)) {
		const bytes = snapshot(source, dest, file, max);
		assert(bytes > 48);
		const hash = createHash("sha256");
		for await (const data of createReadStream(join(dest, file)))
			hash.update(data);
		assert.deepEqual(report.files[file], { bytes, sha256: hash.digest("hex") });
	}
}
async function password() {
	assert(!process.stdin.isTTY);
	const buffer = Buffer.alloc(1024);
	let size = 0;
	try {
		for await (const bytes of process.stdin) {
			try {
				assert(size + bytes.length <= buffer.length);
				size += bytes.copy(buffer, size);
			} finally {
				bytes.fill(0);
			}
		}
		const pass = buffer.subarray(0, size);
		assert(size >= 16 && ![0, 10, 13].some((n) => pass.includes(n)));
		return pass;
	} catch (error) {
		buffer.fill(0);
		throw error;
	}
}
function publish(result, target) {
	// Atomic reservation refuses an existing directory, including an empty one.
	mkdirSync(target, { mode: 0o700 });
	try {
		renameSync(result, target);
	} catch (error) {
		rmdirSync(target);
		throw error;
	}
	const fd = openSync(dirname(target), "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}
async function recover() {
	const [action, archive, backup, pins, target, ...extra] =
		process.argv.slice(2);
	assert(["verify", "restore"].includes(action) && !extra.length);
	assert(action === "restore" ? !!target : target === undefined);
	for (const [path, sha] of Object.entries(reviewed)) {
		const file = join(root, path);
		assert.equal(realpathSync(file), file);
		assert.equal(
			createHash("sha256").update(readFileSync(file)).digest("hex"),
			sha,
		);
	}
	const { assertEncryptedVolume } = await import(
		"../server/encrypted-volume.ts"
	);
	const { openSnapshot } = await import("../server/backup-envelope.ts");
	check(pins, true);
	const paths = [archive, backup, ...(target ? [target] : [])];
	for (const [i, path] of paths.entries()) {
		assert(path && path === resolve(path));
		for (const other of [root, pins, ...paths.slice(0, i)])
			separate(path, other);
		const folder = path === target ? dirname(path) : path;
		check(folder, true);
		assertEncryptedVolume(folder);
	}
	if (target) assert(!lstatSync(target, { throwIfNoEntry: false }));
	const parent = dirname(target ?? archive);
	check(parent, true);
	assertEncryptedVolume(parent);
	const work = mkdtempSync(join(parent, ".scheduled-restore-"));
	// The key files exist only under this private directory. Clean it if the
	// operator closes Terminal while an asynchronous read is in progress.
	const cleanup = () => rmSync(work, { recursive: true, force: true });
	const stop = () => process.exit(1);
	const signals = ["SIGINT", "SIGHUP", "SIGTERM"];
	process.once("exit", cleanup);
	for (const signal of signals) process.once(signal, stop);
	try {
		const copy = join(work, "protected"),
			batch = join(work, "scheduled"),
			trusted = join(work, "trusted"),
			unlocked = join(work, "keys"),
			result = join(work, "result");
		for (const dir of [copy, join(copy, "archive"), batch, trusted, unlocked])
			mkdirSync(dir);
		phase = "checking the scheduled files";
		await stageArchive(archive, batch);
		// Freeze the exact encrypted inputs used for both authentication and unwrapping.
		phase = "checking the original Mac backup";
		check(join(backup, "archive"), true);
		for (const [name, max] of Object.entries(limits))
			snapshot(backup, copy, `archive/${name}`, max);
		for (const [name, max] of [
			["public.pem", 8192],
			["recover-issuer.mjs", 4 * 1024 ** 2],
		]) {
			snapshot(pins, trusted, name, max);
			snapshot(backup, copy, name, max);
		}
		for (const name of [
			"salt",
			"authentication",
			"SHA256SUMS",
			...keys.map((k) => `${k}.fcb`),
		])
			snapshot(backup, copy, name, 4096);
		const options = {
			cwd: work,
			env: { PATH: "/usr/bin:/bin", TMPDIR: work },
			timeout: 180000,
			stdio: ["pipe", "ignore", "ignore"],
		};
		phase = "authenticating and restoring the original Mac backup";
		const pass = await password();
		try {
			execFileSync(
				process.execPath,
				[join(root, "deploy/mac-recovery.mjs"), "verify", copy, trusted],
				{ ...options, input: pass },
			);
			// Match the checksum-pinned Mac backup's key wrapping parameters.
			const key = scryptSync(pass, readFileSync(join(copy, "salt")), 64, {
				N: 131072,
				r: 8,
				p: 1,
				maxmem: 256 * 1024 ** 2,
			});
			try {
				for (const name of keys) {
					await openSnapshot(
						join(copy, `${name}.fcb`),
						join(unlocked, name),
						key.subarray(0, 32),
					);
					assert.equal(check(join(unlocked, name)), 32);
				}
			} finally {
				key.fill(0);
			}
		} finally {
			pass.fill(0);
		}
		phase = "restoring the scheduled account store and verifying the issuer";
		execFileSync(
			process.execPath,
			[
				join(trusted, "recover-issuer.mjs"),
				batch,
				unlocked,
				join(trusted, "public.pem"),
				result,
			],
			options,
		);
		check(join(result, "issuer.pem"));
		check(join(result, "accounts", "accounts.sqlite"));
		if (target) {
			phase = "saving the detached recovery";
			publish(result, target);
		}
	} finally {
		for (const signal of signals) process.removeListener(signal, stop);
		cleanup();
		process.removeListener("exit", cleanup);
	}
	console.log(
		"PASS scheduled account recovery and original signing identity verified offline.",
	);
	if (target)
		console.log(
			"Keep the recovered files offline. Reconcile changes and reestablish the owner before use.",
		);
}
recover().catch(() => {
	console.error(
		`Recovery stopped while ${phase}. Keep all original backups and review temporary storage.`,
	);
	process.exitCode = 1;
});
