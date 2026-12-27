import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { accountDirectory } from "../server/accounts.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";

const [period, amount, ...extra] = process.argv.slice(2);
try {
	if (
		extra.length ||
		!/^\d{4}-(0[1-9]|1[012])$/.test(period ?? "") ||
		period >= new Date().toISOString().slice(0, 7) ||
		!/^\d{1,8}(\.\d{1,2})?$/.test(amount ?? "")
	)
		throw Error(
			"Use a closed UTC month and the actual total USD bill, e.g. npm run owner:bill -- YYYY-MM USD.",
		);
	const directory = accountDirectory(
		fileURLToPath(new URL("..", import.meta.url)),
	);
	assertEncryptedVolume(directory);
	const db = new DatabaseSync(join(directory, "ops.sqlite"));
	try {
		db.prepare(
			"INSERT INTO bills VALUES(?,?) ON CONFLICT(month) DO UPDATE SET cents=excluded.cents",
		).run(period, Math.round(Number(amount) * 100));
	} finally {
		db.close();
	}
	console.log("Monthly operating cost recorded.");
} catch (error) {
	console.error(
		error instanceof Error ? error.message : "Unable to record bill.",
	);
	process.exitCode = 1;
}
