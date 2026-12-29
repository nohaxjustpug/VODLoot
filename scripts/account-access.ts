import { fileURLToPath } from "node:url";
import { accountDirectory, createAccounts } from "../server/accounts.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { privateOrigin } from "../server/local-origin.ts";

const [kind, email, ...extra] = process.argv.slice(2);
if (
	(kind !== "invite" &&
		kind !== "recover" &&
		kind !== "tester" &&
		kind !== "end-test") ||
	!email ||
	extra.length
) {
	console.error(
		"Usage: npm run access -- invite|recover|tester|end-test EMAIL",
	);
	process.exitCode = 1;
} else {
	try {
		const root = fileURLToPath(new URL("..", import.meta.url));
		const directory = accountDirectory(root);
		assertEncryptedVolume(directory);
		const api = createAccounts(directory);
		try {
			if (kind === "end-test") {
				if (!api.endTest(email))
					throw Error("No tester link or grant found for this email.");
				console.log("Tester access ended. No subscription was created.");
			} else if (kind === "tester") {
				const url = new URL(
					process.env.VODLOOT_INVITE_ORIGIN ||
						privateOrigin() ||
						(process.env.VODLOOT_LICENSE_KEY
							? "https://127.0.0.1:44238"
							: "https://127.0.0.1:44174"),
				);
				if (
					url.protocol !== "https:" ||
					url.href !== `${url.origin}/` ||
					(privateOrigin() && url.origin !== privateOrigin())
				)
					throw Error(
						"Use only the trusted HTTPS workspace origin for tester links.",
					);
				url.hash = `tester/${api.issueCode(kind, email)}`;
				console.log(url.href);
			} else console.log(api.issueCode(kind, email));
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
