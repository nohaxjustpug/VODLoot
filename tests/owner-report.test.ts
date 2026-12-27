import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createAccounts } from "../server/accounts.ts";
import { buildOwnerReport } from "../server/owner-report.ts";
import { openOperations } from "../server/owner-metrics.ts";

test("owner metrics report aggregate actual activity and withhold costs without a complete period", () => {
	const dir = mkdtempSync(join(tmpdir(), "firstcut-ops-test-"));
	try {
		createAccounts(dir).close();
		const ops = openOperations(dir);
		ops.observe("account.register", 200);
		ops.observe("account.register", 403);
		ops.observe("recording.import", 429);
		ops.observe("recording.import", 503);
		ops.observe("recording.import", 429, true);
		ops.close();
		const report = () =>
			new Map(
				buildOwnerReport(dir, []).sections.flatMap((s) =>
					s.rows.map((r) => [r.label, r.value] as const),
				),
			);
		assert.equal(
			report().get("Invitations redeemed this month since counters started"),
			"1",
		);
		assert.equal(
			report().get("Size, duration or quota refusals this month"),
			"1",
		);
		assert.equal(
			report().get("Operating cost per completed import"),
			"No actual bill recorded",
		);
		assert.equal(report().get("Busy import requests this month"), "1");
		const db = new DatabaseSync(join(dir, "ops.sqlite"));
		try {
			db.exec(
				"INSERT INTO bills VALUES('2025-01', 2400); INSERT INTO counts VALUES('2025-01','import.completed',4)",
			);
			assert.equal(
				report().get("Operating cost per completed import"),
				"Unavailable for this billing period",
			);
			db.exec("UPDATE measurement SET since=0");
			assert.equal(
				report().get("Operating cost per completed import"),
				"$6.00 USD (4 imports)",
			);
		} finally {
			db.close();
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
