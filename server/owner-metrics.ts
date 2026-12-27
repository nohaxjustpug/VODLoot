import { chmodSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function openOperations(directory: string) {
	const path = join(directory, "ops.sqlite");
	const db = new DatabaseSync(path);
	chmodSync(path, 0o600);
	db.exec(`PRAGMA busy_timeout=3000;
		CREATE TABLE IF NOT EXISTS counts (month TEXT NOT NULL, event TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(month,event));
		CREATE TABLE IF NOT EXISTS bills (month TEXT PRIMARY KEY, cents INTEGER NOT NULL);
		CREATE TABLE IF NOT EXISTS measurement (since INTEGER NOT NULL);`);
	db.prepare(
		"INSERT INTO measurement SELECT ? WHERE NOT EXISTS(SELECT 1 FROM measurement)",
	).run(Date.now());
	const increase = db.prepare(
		"INSERT INTO counts VALUES(?,?,1) ON CONFLICT(month,event) DO UPDATE SET n=n+1",
	);
	return {
		observe(event: string, status: number | "disconnected", busy = false) {
			let category: string | undefined;
			if (event === "account.register" && status === 200)
				category = "invite.redeemed";
			if (event === "recording.import") {
				if (status === 200) category = "import.completed";
				else if (busy && status === 429) category = "import.busy";
				else if (status === 429 || status === 413) category = "import.limited";
				else if (typeof status === "number" && status >= 500)
					category = "import.server-error";
			}
			if (category)
				increase.run(new Date().toISOString().slice(0, 7), category);
		},
		close: () => db.close(),
	};
}
