// Operator only. Supply a passphrase through a pipe without a trailing newline.
// save SCRATCH PINS NEW_COPY | verify COPY PINS | restore COPY PINS NEW_TARGET
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	createHash,
	createHmac,
	randomBytes,
	scryptSync,
	timingSafeEqual,
} from "node:crypto";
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
	realpathSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { openSnapshot, sealSnapshot } from "../server/backup-envelope.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";

process.umask(0o077);
const root = realpathSync(join(import.meta.dirname, ".."));
const keys = ["accounts.key", "identity.key"];
const archives = ["archive/accounts.fcb", "archive/issuer.fcb"];
const trusted = ["public.pem", "recover-issuer.mjs"];
const contents = [
	...archives,
	...trusted,
	"salt",
	...keys.map((k) => `${k}.fcb`),
];
const password = Buffer.alloc(1024);
let phase = "checking the private folders";

function check(path, directory = false) {
	const stat = lstatSync(path);
	assert.equal(realpathSync(path), path);
	assert.equal(stat.uid, process.getuid());
	assert(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1);
	assert.equal(stat.mode & 0o777, directory ? 0o700 : 0o600);
	return stat.size;
}
function separate(a, b) {
	assert(a !== b && !a.startsWith(b + sep) && !b.startsWith(a + sep));
}
function folder(path, fresh = false) {
	assert(path && path === resolve(path));
	separate(path, root);
	const parent = fresh ? dirname(path) : path;
	check(parent, true);
	assertEncryptedVolume(parent);
	if (fresh) assert(!lstatSync(path, { throwIfNoEntry: false }));
}
function sync(path) {
	const fd = openSync(path, "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}
function put(path, bytes) {
	writeFileSync(path, bytes, { flag: "wx", mode: 0o600, flush: true });
}
function derive(copy, pass) {
	const salt = join(copy, "salt");
	assert.equal(check(salt), 32);
	return scryptSync(pass, readFileSync(salt), 64, {
		N: 131072,
		r: 8,
		p: 1,
		maxmem: 256 * 1024 ** 2,
	});
}
async function manifest(copy, key) {
	check(join(copy, "archive"), true);
	let list = "";
	for (const name of contents) {
		const file = join(copy, name);
		check(file);
		const sha = createHash("sha256");
		for await (const bytes of createReadStream(file)) sha.update(bytes);
		list += `${sha.digest("hex")}  ${name}\n`;
	}
	return {
		list,
		tag: createHmac("sha256", key.subarray(32)).update(list).digest(),
	};
}
async function save(input, pins, copy, pass) {
	phase = "saving the encrypted archives";
	mkdirSync(copy);
	try {
		mkdirSync(join(copy, "archive"));
		for (const name of [...archives, ...trusted]) {
			const from = join(trusted.includes(name) ? pins : input, name);
			check(from);
			const dest = join(copy, name);
			copyFileSync(from, dest, constants.COPYFILE_EXCL);
			sync(dest);
		}
		put(join(copy, "salt"), randomBytes(32));
		const key = derive(copy, pass);
		try {
			for (const name of keys) {
				const wrapped = join(copy, `${name}.fcb`);
				await sealSnapshot(
					join(input, "keys", name),
					wrapped,
					key.subarray(0, 32),
				);
				sync(wrapped);
			}
			const { list, tag } = await manifest(copy, key);
			put(join(copy, "SHA256SUMS"), list);
			put(join(copy, "authentication"), tag);
		} finally {
			key.fill(0);
		}
		sync(join(copy, "archive"));
		sync(copy);
		sync(dirname(copy));
	} catch (error) {
		rmSync(copy, { recursive: true, force: true });
		throw error;
	}
}

async function verify(copy, pins, pass, target) {
	phase = "checking the passphrase, hashes and trusted public identity";
	const key = derive(copy, pass);
	try {
		const { list, tag } = await manifest(copy, key);
		assert.equal(check(join(copy, "SHA256SUMS")), list.length);
		assert.equal(readFileSync(join(copy, "SHA256SUMS"), "utf8"), list);
		assert.equal(check(join(copy, "authentication")), tag.length);
		assert(timingSafeEqual(tag, readFileSync(join(copy, "authentication"))));
		for (const name of trusted) {
			const original = join(pins, name);
			check(original);
			assert(readFileSync(original).equals(readFileSync(join(copy, name))));
		}
		phase = "restoring the encrypted copy in isolation";
		const work = mkdtempSync(join(dirname(copy), ".vodloot-verify-"));
		try {
			const unlocked = join(work, "keys");
			mkdirSync(unlocked);
			for (const name of keys)
				await openSnapshot(
					join(copy, `${name}.fcb`),
					join(unlocked, name),
					key.subarray(0, 32),
				);
			const output = target ?? join(work, "result");
			// Execute only the separately trusted utility. Capture no database records.
			execFileSync(
				process.execPath,
				[
					join(pins, "recover-issuer.mjs"),
					join(copy, "archive"),
					unlocked,
					join(pins, "public.pem"),
					output,
				],
				{
					env: { PATH: "/usr/bin:/bin", TMPDIR: work },
					cwd: work,
					stdio: "ignore",
					timeout: 120000,
				},
			);
			check(join(output, "issuer.pem"));
			check(join(output, "accounts", "accounts.sqlite"));
		} finally {
			rmSync(work, { recursive: true, force: true });
		}
	} finally {
		key.fill(0);
	}
}
async function run() {
	const [action, input, pins, target, ...extra] = process.argv.slice(2);
	assert(["save", "verify", "restore"].includes(action) && !extra.length);
	assert.equal(!!target, action !== "verify");
	const saving = action === "save";
	const copy = saving ? target : input;
	check(pins, true);
	folder(input);
	separate(input, pins);
	if (target) {
		folder(target, true);
		separate(target, input);
		separate(target, pins);
	}
	const transient = [];
	try {
		if (saving) {
			check(join(input, "archive"), true);
			check(join(input, "keys"), true);
			assertEncryptedVolume(join(input, "keys"));
			for (const name of keys) {
				const file = join(input, "keys", name);
				assert.equal(check(file), 32);
				transient.push(file);
			}
		}
		phase = "reading the recovery passphrase";
		assert(!process.stdin.isTTY);
		let size = 0;
		for await (const bytes of process.stdin) {
			assert(size + bytes.length <= password.length);
			size += bytes.copy(password, size);
			bytes.fill(0);
		}
		const pass = password.subarray(0, size);
		assert(size >= 16 && ![0, 10, 13].some((c) => pass.includes(c)));
		if (saving) await save(input, pins, copy, pass);
		await verify(copy, pins, pass, action === "restore" ? target : undefined);
	} finally {
		password.fill(0);
		for (const file of transient) unlinkSync(file);
	}
	console.log(
		"PASS encrypted recovery copy, account restoration and original issuer identity verified.",
	);
	if (action === "restore")
		console.log(
			"Keep the recovered account store and signing key offline. Reestablish the owner before use.",
		);
}
run().catch(() => {
	console.error(
		`Recovery stopped while ${phase}. Keep the original server and secure any temporary files.`,
	);
	process.exitCode = 1;
});
