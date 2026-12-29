import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { accountDirectory, createAccounts } from "../server/accounts.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { linuxOwner } from "../server/operator.ts";

try {
	const [command, value, ...extra] = process.argv.slice(2);
	const valid =
		((command === "designate" || command === "recover") && value) ||
		(command === "revoke" && !value);
	if (!valid || extra.length)
		throw Error(
			"Usage: npm run owner -- designate EMAIL | recover EMAIL | revoke",
		);
	if (!process.stdin.isTTY || !process.stdout.isTTY)
		throw Error("Open a terminal on the account host.");
	if (process.platform === "linux") {
		if (!process.env.FIRSTCUT_ACCOUNT_DIR || !linuxOwner())
			throw Error(
				"Use the designated operator login and service account on the private host.",
			);
	} else if (process.platform === "darwin") {
		const check = spawnSync(
			"/usr/bin/swift",
			[
				fileURLToPath(new URL("./owner-presence.swift", import.meta.url)),
				command,
			],
			{ stdio: "inherit" },
		);
		if (check.status !== 0)
			throw Error(
				"Mac user verification was unsuccessful. No owner operation was performed.",
			);
	} else throw Error("Unsupported account host.");
	const root = fileURLToPath(new URL("..", import.meta.url));
	const directory = accountDirectory(root);
	assertEncryptedVolume(directory);
	const api = createAccounts(directory);
	try {
		if (command === "designate") {
			api.designateOwner(value);
			console.log("Owner account designated. Sign in again over HTTPS.");
		} else if (command === "recover") {
			console.log(api.recoverOwner(value));
		} else {
			api.revokeOwner();
			console.log("Owner designation and its sessions revoked.");
		}
	} finally {
		api.close();
	}
} catch (error) {
	console.error(
		error instanceof Error ? error.message : "Owner operation failed.",
	);
	process.exitCode = 1;
}
