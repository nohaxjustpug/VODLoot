import { existsSync } from "node:fs";
import { generateBackupKey } from "../server/backup-envelope.ts";
import { workspaceStatus } from "../server/operations.ts";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	backupWorkspace,
	restoreWorkspace,
} from "../server/workspace-backup.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const [command, file, directory, ...extra] = process.argv.slice(2);
const source =
	process.env.FIRSTCUT_ACCOUNT_DIR || resolve(root, "..", ".firstcut-private");
try {
	if (command === "keygen" && !file && !directory && !extra.length) {
		generateBackupKey(root, existsSync(source) ? [source] : []);
		console.log("Created a private backup key at the configured location.");
	} else if (command === "status" && !file && !directory && !extra.length) {
		console.log(JSON.stringify(workspaceStatus(root, source), null, 2));
	} else if (command === "backup" && file && !directory && !extra.length) {
		await backupWorkspace(root, source, file);
		console.log("Workspace backup verified and saved.");
	} else if (
		(command === "restore" || command === "restore-legacy") &&
		file &&
		directory &&
		!extra.length
	) {
		await restoreWorkspace(root, file, directory, source, {
			legacy: command === "restore-legacy",
		});
		console.log(
			"Workspace restored. Set FIRSTCUT_ACCOUNT_DIR to the restored directory to open it.",
		);
	} else {
		throw new Error(
			"Usage: npm run workspace -- status | keygen | backup BACKUP_FILE | restore BACKUP_FILE NEW_DIRECTORY | restore-legacy TRUSTED_SQLITE NEW_DIRECTORY",
		);
	}
} catch (error) {
	console.error(
		error instanceof Error ? error.message : "Workspace copy failed.",
	);
	process.exitCode = 1;
}
