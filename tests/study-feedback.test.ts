import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { sharedInsights, sharedSchema } from "../server/shared-insights.ts";
import { sharedReview } from "../src/study-feedback.ts";

test("review prompts fit the existing account store and keep willingness to pay separate from repeat use", (t) => {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY);
INSERT INTO users VALUES('tester');
${sharedSchema}`);
	const shared = sharedInsights(db, () => Date.UTC(2026, 11, 29));
	for (const desktop of [true, false]) {
		const reviews = sharedReview({
			source: "both",
			worked: "w".repeat(450),
			captions: "c".repeat(450),
			obstacle: "o".repeat(1000),
			change: "f".repeat(950),
			would_pay: "unsure",
			next_use: "yes",
		});
		assert.equal(
			shared.submit("tester", { action: "share", ...reviews }, desktop).shared,
			true,
		);
		const saved = shared.read("tester");
		assert.deepEqual(saved?.snapshots, []);
		assert.equal(saved?.feedback?.next_use, "yes");
		assert.equal(
			saved?.feedback?.worked,
			`${"w".repeat(450)}\n\nCaptions and backgrounds — ${"c".repeat(450)}\n\nMaterial tried — Sample and own material`,
		);
		assert.equal(
			saved?.feedback?.change,
			`${"f".repeat(950)}\n\nWould pay for VODLoot — Unsure`,
		);
		assert.equal(saved?.feedback?.obstacle, "o".repeat(1000));
		for (const [input, expected] of [
			["yes", "Yes"],
			["no", "No"],
			["unsure", "Unsure"],
		]) {
			shared.submit(
				"tester",
				{ action: "share", ...sharedReview({ would_pay: input }) },
				desktop,
			);
			assert.equal(
				shared.read("tester")?.feedback?.change,
				`Would pay for VODLoot — ${expected}`,
			);
			assert.equal(shared.read("tester")?.feedback?.next_use, "");
		}
	}
});

test("a review with skipped prompts preserves previous field meanings and excludes unrelated data", () => {
	const previous = {
		worked: "Found the moment",
		obstacle: "Could not trim",
		change: "Simplify editing",
		next_use: "no",
	};
	assert.deepEqual(
		sharedReview({ ...previous, includeUsage: "true", password: "private" }),
		previous,
	);
	assert.equal(
		sharedReview({ source: "sample" }).worked,
		"Material tried — VODLoot sample",
	);
	assert.equal(
		sharedReview({ captions: "More colors" }).worked,
		"Captions and backgrounds — More colors",
	);
});
