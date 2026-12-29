import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { assertWindowsStorage } from "./windows-storage.ts";

// Linux rehearsal supports a filesystem mounted directly on a LUKS mapping.
// No operator flag or forwarded header can substitute for the kernel device identity.
export function directLuksDevice(device: string, uuid: string) {
	return (
		/^\d+:\d+$/.test(device) && /^CRYPT-LUKS[12]-[0-9a-f]{32}-.+$/i.test(uuid)
	);
}

function verifyLinux(path: string) {
	try {
		const device = execFileSync(
			"/usr/bin/findmnt",
			[
				"--noheadings",
				"--raw",
				"--output",
				"MAJ:MIN",
				"--target",
				realpathSync(path),
			],
			{ encoding: "utf8", timeout: 3000 },
		).trim();
		if (
			/^\d+:\d+$/.test(device) &&
			directLuksDevice(
				device,
				readFileSync(`/sys/dev/block/${device}/dm/uuid`, "utf8").trim(),
			)
		)
			return;
	} catch {}
	throw new Error(
		"Use a filesystem mounted directly on a verifiable Linux LUKS device.",
	);
}

/** Resolve the actual backing device, including paths reached through APFS firmlinks. */
export function assertEncryptedVolume(directory: string): void {
	if (process.platform === "win32") {
		assertWindowsStorage(directory);
		return;
	}
	if (process.platform === "linux") {
		verifyLinux(directory);
		return;
	}
	const reason =
		"Cannot verify encrypted APFS storage for this location. Choose a FileVault-protected volume.";
	if (process.platform !== "darwin") throw new Error(reason);
	try {
		const options = {
			timeout: 5000,
			encoding: "utf8",
			stdio: "pipe",
		} as const;
		const df = execFileSync(
			"/bin/df",
			["-P", realpathSync(directory)],
			options,
		);
		const device = df
			.split("\n")[1]
			?.match(/^(\/dev\/disk\d+(?:s\d+)*)\s/)?.[1];
		if (!device) throw new Error(reason);
		const plist = execFileSync(
			"/usr/sbin/diskutil",
			["info", "-plist", device],
			options,
		);
		const volume = JSON.parse(
			execFileSync(
				"/usr/bin/plutil",
				["-convert", "json", "-o", "-", "--", "-"],
				{ ...options, input: plist },
			),
		);
		if (
			volume.DeviceIdentifier !== device.slice(5) ||
			volume.FilesystemType !== "apfs" ||
			volume.FileVault !== true
		)
			throw new Error(reason);
	} catch {
		throw new Error(reason);
	}
}
