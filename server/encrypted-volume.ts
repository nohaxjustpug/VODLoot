import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";

/** Resolve the actual backing device, including paths reached through APFS firmlinks. */
export function assertEncryptedVolume(directory: string): void {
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
