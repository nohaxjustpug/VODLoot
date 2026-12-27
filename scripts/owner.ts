import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { accountDirectory, createAccounts } from "../server/accounts.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";

try {
	const [command, value, ...extra] = process.argv.slice(2);
	const valid =
		((command === "designate" ||
			command === "authorize" ||
			command === "recover") &&
			value) ||
		(command === "revoke" && !value);
	if (!valid || extra.length)
		throw Error(
			"Usage: npm run owner -- designate EMAIL | authorize CHALLENGE | recover EMAIL | revoke",
		);
	if (
		process.platform !== "darwin" ||
		!process.stdin.isTTY ||
		!process.stdout.isTTY
	)
		throw Error("Run this command in a Terminal window on the workspace Mac.");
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
		} else if (command === "authorize") {
			console.log(api.authorizeOwner(value));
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
