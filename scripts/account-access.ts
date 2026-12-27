import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { fileURLToPath } from "node:url";
import { accountDirectory, createAccounts } from "../server/accounts.ts";

const [kind, email, ...extra] = process.argv.slice(2);
if ((kind !== "invite" && kind !== "recover") || !email || extra.length) {
	console.error("Usage: npm run access -- invite|recover EMAIL");
	process.exitCode = 1;
} else {
	try {
		const root = fileURLToPath(new URL("..", import.meta.url));
		const directory=accountDirectory(root);
		assertEncryptedVolume(directory);
		const api = createAccounts(directory);
		try {
			const code = api.issueCode(kind, email);
			console.log(code);
		} finally {
			api.close();
		}
	} catch (error) {
		console.error(
			error instanceof Error
				? error.message
				: "Could not issue the access code.",
		);
		process.exitCode = 1;
	}
}
