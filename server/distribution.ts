import { createHash, createPrivateKey } from "node:crypto";
import {
	closeSync,
	constants,
	createReadStream,
	fstatSync,
	lstatSync,
	openSync,
	readFileSync,
	readSync,
	realpathSync,
} from "node:fs";
import type { ServerResponse } from "node:http";
import { basename, resolve, sep } from "node:path";
import { pipeline } from "node:stream";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
export function issuerKey(root: string) {
	const path = process.env.VODLOOT_LICENSE_KEY;
	if (!path) return undefined;
	const info = lstatSync(path);
	if (
		!info.isFile() ||
		info.nlink !== 1 ||
		info.uid !== process.getuid?.() ||
		(info.mode & 0o077) !== 0 ||
		realpathSync(path).startsWith(realpathSync(root) + sep)
	)
		throw Error(
			"Use a private operator-only signing key outside the checkout.",
		);
	assertEncryptedVolume(path);
	return createPrivateKey(readFileSync(path));
}
export function macInstaller(root: string) {
	return openRelease(root, false);
}
export function desktopInstaller(root: string) {
	const windows =
		process.env.VODLOOT_WINDOWS_INSTALLER !== undefined ||
		process.env.VODLOOT_WINDOWS_SHA256 !== undefined;
	return openRelease(root, windows);
}
function openRelease(root: string, windows: boolean) {
	const file = windows
		? process.env.VODLOOT_WINDOWS_INSTALLER
		: process.env.VODLOOT_MAC_INSTALLER;
	const expected = windows
		? process.env.VODLOOT_WINDOWS_SHA256
		: process.env.VODLOOT_MAC_SHA256;
	if (file === undefined && expected === undefined) return;
	if (
		!file ||
		!expected ||
		!/^[a-f0-9]{64}$/.test(expected) ||
		realpathSync(file) !== resolve(file) ||
		realpathSync(file).startsWith(realpathSync(root) + sep)
	)
		throw Error("Expected an external, checksum-pinned desktop release.");
	const name = basename(file);
	if (
		!(
			windows
				? /^VODLoot-\d+\.\d+\.\d+-x64\.exe$/
				: /^VODLoot-\d+\.\d+\.\d+-arm64\.dmg$/
		).test(name) ||
		!lstatSync(file).isFile()
	)
		throw Error("Invalid desktop installer.");
	const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const stat = fstatSync(fd);
		if (
			!stat.isFile() ||
			!stat.size ||
			stat.nlink !== 1 ||
			stat.size > 512 * 1024 ** 2
		)
			throw Error("Invalid installer size or file identity.");
		const sha = createHash("sha256");
		const chunk = Buffer.alloc(1024 * 1024);
		let len = readSync(fd, chunk);
		while (len) {
			sha.update(chunk.subarray(0, len));
			len = readSync(fd, chunk);
		}
		if (sha.digest("hex") !== expected || !stat.size)
			throw Error("desktop release verification failed.");
		return {
			windows,
			info: { name, bytes: stat.size, sha256: expected },
			send(res: ServerResponse) {
				let handle: number;
				try {
					handle = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
				} catch {
					return res.writeHead(503).end();
				}
				const current = fstatSync(handle);
				if (
					current.ino !== stat.ino ||
					current.dev !== stat.dev ||
					current.size !== stat.size ||
					current.mtimeMs !== stat.mtimeMs ||
					current.ctimeMs !== stat.ctimeMs
				) {
					closeSync(handle);
					return res.writeHead(503).end();
				}
				res.writeHead(200, {
					"Cache-Control": "private, no-store",
					"Content-Type": "application/octet-stream",
					"Content-Disposition": `attachment; filename="${name}"`,
					"Content-Length": stat.size,
				});
				pipeline(
					createReadStream(file, {
						fd: handle,
						start: 0,
						end: stat.size - 1,
						autoClose: true,
					}),
					res,
					() => {},
				);
			},
			close: () => closeSync(fd),
		};
	} catch (error) {
		closeSync(fd);
		throw error;
	}
}
