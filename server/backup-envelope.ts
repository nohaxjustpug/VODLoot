import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
	constants,
	createReadStream,
	createWriteStream,
	closeSync,
	fstatSync,
	openSync,
	readSync,
	writeSync,
	writeFileSync,
	lstatSync,
	readFileSync,
	realpathSync,
} from "node:fs";
import { dirname, basename, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { assertEncryptedVolume } from "./encrypted-volume.ts";

// Keep the original signature so existing VODLoot installations can restore earlier backups.
const magic = Buffer.from("FIRSTCUT-BACKUP-v1\0", "ascii");
const headerSize = magic.length + 12;
const tagSize = 16;

function keyPath(root: string, forbidden: string[], path: string | undefined) {
	if (!path)
		throw new Error(
			"Set FIRSTCUT_BACKUP_KEY_FILE to a private file in a separate key directory.",
		);
	const parent = realpathSync(dirname(resolve(path)));
	const actual = join(parent, basename(path));
	for (const dir of [root, ...forbidden]) {
		const resolved = realpathSync(dir);
		if (actual === resolved || actual.startsWith(resolved + sep))
			throw new Error(
				"Keep the backup key outside the checkout, workspace and snapshot directories.",
			);
	}
	const dirStat = lstatSync(parent);
	if ((dirStat.mode & 0o777) !== 0o700 || dirStat.uid !== process.getuid?.())
		throw new Error(
			"The backup key directory must belong to you and have mode 0700.",
		);
	assertEncryptedVolume(parent);
	return actual;
}
export function generateBackupKey(
	root: string,
	forbidden: string[],
	path = process.env.FIRSTCUT_BACKUP_KEY_FILE,
) {
	const actual = keyPath(root, forbidden, path);
	const key = randomBytes(32);
	try {
		writeFileSync(actual, key, { flag: "wx", mode: 0o600, flush: true });
	} finally {
		key.fill(0);
	}
}
export function readBackupKey(
	root: string,
	forbidden: string[],
	path = process.env.FIRSTCUT_BACKUP_KEY_FILE,
) {
	const actual = keyPath(root, forbidden, path);
	const fd = openSync(
		actual,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const stat = fstatSync(fd);
		if (
			!stat.isFile() ||
			stat.nlink !== 1 ||
			stat.uid !== process.getuid?.() ||
			(stat.mode & 0o777) !== 0o600 ||
			stat.size !== 32
		)
			throw new Error(
				"Choose a valid owner-only VODLoot backup key file (0600).",
			);
		const key = readFileSync(fd);
		if (key.length !== 32) throw new Error("Invalid backup key length.");
		return key;
	} finally {
		closeSync(fd);
	}
}
export async function sealSnapshot(input: string, output: string, key: Buffer) {
	const nonce = randomBytes(12);
	const header = Buffer.concat([magic, nonce]);
	const cipher = createCipheriv("aes-256-gcm", key, nonce, {
		authTagLength: tagSize,
	});
	cipher.setAAD(header);
	writeFileSync(output, header, { flag: "wx", mode: 0o600 });
	await pipeline(
		createReadStream(input),
		cipher,
		createWriteStream(output, { flags: "a" }),
	);
	const fd = openSync(output, "a");
	try {
		writeSync(fd, cipher.getAuthTag());
	} finally {
		closeSync(fd);
	}
	return nonce.toString("hex");
}
export async function openSnapshot(input: string, output: string, key: Buffer) {
	const fd = openSync(
		input,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const stat = fstatSync(fd);
		if (!stat.isFile() || stat.size <= headerSize + tagSize)
			throw new Error("Invalid encrypted backup.");
		const header = Buffer.alloc(headerSize),
			tag = Buffer.alloc(tagSize);
		if (
			readSync(fd, header, 0, header.length, 0) !== header.length ||
			!header.subarray(0, magic.length).equals(magic) ||
			readSync(fd, tag, 0, tagSize, stat.size - tagSize) !== tagSize
		)
			throw new Error(
				"Expected an encrypted VODLoot backup. For an older trusted SQLite copy, use restore-legacy.",
			);
		const nonce = header.subarray(magic.length);
		const decipher = createDecipheriv("aes-256-gcm", key, nonce, {
			authTagLength: tagSize,
		});
		decipher.setAAD(header);
		decipher.setAuthTag(tag);
		// Output stays under a mode-0700 staging directory on verified encrypted storage
		// until final authentication succeeds and SQLite integrity checks complete.
		await pipeline(
			createReadStream(input, {
				fd,
				autoClose: false,
				start: headerSize,
				end: stat.size - tagSize - 1,
			}),
			decipher,
			createWriteStream(output, { flags: "wx", mode: 0o600 }),
		);
		return nonce.toString("hex");
	} finally {
		closeSync(fd);
	}
}
