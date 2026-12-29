import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { billingSchema, billingStore } from "../server/billing.ts";
import { ownerAnalytics } from "../server/owner-analytics.ts";
import { proSchema } from "../server/publications.ts";

const now = Date.UTC(2027, 0, 1, 0, 0, 1);
const oldest = now - 90 * 86400000;

function fixture(t: TestContext) {
	const db = new DatabaseSync(":memory:");
	t.after(() => db.close());
	// Deliberately omit all profile and media fields. Even reading their
	// columns from these tables would make the tests fail.
	db.exec(`
		CREATE TABLE users(id TEXT PRIMARY KEY);
		CREATE TABLE projects(user_id TEXT,id TEXT,PRIMARY KEY(user_id,id));
		CREATE TABLE usage(user_id TEXT,month TEXT,seconds INTEGER);
		CREATE TABLE desktop_usage(user_id TEXT,month TEXT,seconds INTEGER,projects INTEGER,PRIMARY KEY(user_id,month));
		CREATE TABLE owner_feedback(user_id TEXT PRIMARY KEY,at INTEGER,worked TEXT,obstacle TEXT,change_request TEXT,next_use TEXT);
		ATTACH DATABASE ':memory:' AS owner_auth;
		CREATE TABLE owner_auth.desktop_devices(user_id TEXT PRIMARY KEY,id TEXT UNIQUE,linked_at INTEGER);
		${billingSchema}
		${proSchema}
	`);
	function report(mode = "local") {
		const billing = billingStore(
			db,
			(fn) => fn(),
			() => now,
			mode,
			undefined,
			(id) => id === "fixture-owner",
		);
		return ownerAnalytics(db, billing.view, now, mode);
	}
	return { db, report };
}

test("owner metrics use current access, isolate billing modes and never count free Pro as a subscription", (t) => {
	const { db, report } = fixture(t);
	db.exec(`
		INSERT INTO users VALUES ('fixture-owner'), ('fixture-tester'), ('fixture-trial'),
			('fixture-starter'), ('fixture-pro'), ('fixture-overdue'), ('fixture-expired');
		INSERT INTO tester_grants VALUES ('fixture-tester'), ('fixture-owner');
		INSERT INTO owner_auth.desktop_devices VALUES ('fixture-owner','device-one',1),
			('fixture-tester','device-two',2), ('fixture-removed','device-three',3);
	`);
	const add = db.prepare(
		"INSERT INTO subscriptions(user_id,mode,status,ends_at,revision,attempt,tier) VALUES(?,?,?,?,1,?,?)",
	);
	add.run("fixture-starter", "local", "canceling", now + 1, "a", "starter");
	add.run("fixture-pro", "local", "active", now + 1, "b", "pro");
	add.run("fixture-expired", "local", "active", now, "c", "pro");
	add.run("fixture-overdue", "local", "past_due", now + 1, "d", "starter");
	add.run("fixture-trial", "stripe-test", "active", now + 1, "e", "pro");
	const result = report();
	assert.equal(result.accounts, 7);
	assert.equal(result.linked, 2);
	assert.equal(result.mode, "local");
	assert.deepEqual(result.tiers, {
		trial: 3,
		starter: 1,
		pro: 1,
		tester: 1,
		owner: 1,
	});
	assert.deepEqual(result.billing, { pastDue: 1, canceling: 1 });
	assert.deepEqual(
		result.cohorts.map((r) => r.label),
		["Trial", "Starter", "Pro", "Testers", "Owner"],
	);
	assert.deepEqual(
		result.cohorts.map((r) => r.linked),
		[0, 0, 0, 1, 1],
	);
	assert.doesNotMatch(JSON.stringify(result), /device-|fixture-/);
	const disabled = report("off");
	assert.equal(disabled.mode, "off");
	assert.deepEqual(disabled.tiers, {
		trial: 5,
		starter: 0,
		pro: 0,
		tester: 1,
		owner: 1,
	});
	assert.deepEqual(disabled.billing, { pastDue: 0, canceling: 0 });
});

test("monthly UTC activity combines committed service usage and current desktop snapshots without fanout", (t) => {
	const { db, report } = fixture(t);
	const empty = report();
	assert.equal(empty.accounts, 0);
	assert.equal(empty.months.length, 6);
	assert.ok(empty.months.every((r) => !r.seconds && !r.testerSeconds));
	db.exec(`
		INSERT INTO users VALUES ('fixture-trial'), ('fixture-tester');
		INSERT INTO tester_grants VALUES ('fixture-tester');
		INSERT INTO projects VALUES ('fixture-tester','a'), ('fixture-tester','b'), ('fixture-trial','a');
		INSERT INTO usage VALUES ('fixture-tester','2027-01',101), ('fixture-trial','2027-01',50),
			('fixture-tester','2026-07',900), ('fixture-tester','2026-08',51);
		INSERT INTO desktop_usage VALUES ('fixture-tester','2026-12',63,40),
			('fixture-tester','2027-01',40,3), ('fixture-trial','2027-02',900,40);
		UPDATE desktop_usage SET seconds=41 WHERE month='2027-01';
	`);
	const result = report();
	assert.deepEqual(
		result.months.map((r) => r.month),
		["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"],
	);
	assert.deepEqual(
		result.months.map((r) => r.seconds),
		[51, 0, 0, 0, 63, 192],
	);
	assert.deepEqual(
		result.months.map((r) => r.testerSeconds),
		[51, 0, 0, 0, 63, 142],
	);
	assert.deepEqual(
		result.cohorts.map((r) => r.projects),
		[1, 0, 0, 5, 0],
	);
	assert.deepEqual(
		result.cohorts.map((r) => r.seconds),
		[50, 0, 0, 142, 0],
	);
});

test("only recent shared feedback is counted, separating skipped votes and limiting comments", (t) => {
	const { db, report } = fixture(t);
	const submit = db.prepare(
		"INSERT OR REPLACE INTO owner_feedback VALUES (?,?,?,?,?,?)",
	);
	const user = db.prepare("INSERT INTO users VALUES (?)");
	for (let n = 0; n < 14; n++) {
		user.run(`fixture-${n}`);
		submit.run(`fixture-${n}`, now - 20 + n, `Comment ${n}`, "", "", "yes");
	}
	db.exec("INSERT INTO tester_grants VALUES ('fixture-13')");
	submit.run("fixture-0", oldest - 1, "STALE", "", "", "no");
	submit.run("fixture-1", oldest, "", "", "", "no");
	submit.run("fixture-2", now, "", "", "", "unsure");
	submit.run(
		"fixture-13",
		now,
		"<b>Untrusted</b>",
		"Slow exports",
		"Faster",
		"",
	);
	const result = report();
	const { recent, ...totals } = result.feedback;
	assert.deepEqual(totals, { total: 13, yes: 10, no: 1, unsure: 1 });
	assert.deepEqual(
		result.cohorts.map((r) => r.respondents),
		[12, 0, 0, 1, 0],
	);
	assert.equal(recent.length, 10);
	assert.deepEqual(recent[0], {
		at: now,
		tester: true,
		worked: "<b>Untrusted</b>",
		obstacle: "Slow exports",
		change: "Faster",
	});
	assert.equal(recent[9].worked, "Comment 4");
	assert.doesNotMatch(JSON.stringify(result), /fixture-|STALE|Comment 13/);
	db.exec("DELETE FROM owner_feedback WHERE user_id='fixture-13'");
	assert.equal(report().feedback.total, 12);
	assert.equal(report().cohorts[3].respondents, 0);
});

test("an opt-in snapshot is bounded, can be withdrawn and expires alongside the UTC chart", async (t) => {
	const { sharedInsights } = await import("../server/shared-insights.ts");
	const { db } = fixture(t);
	let clock = now;
	const shared = sharedInsights(db, () => clock);
	db.exec("INSERT INTO users VALUES('self'),('other')");
	const report = {
		action: "share",
		worked: "  Good cut  ",
		next_use: "yes",
		includeUsage: true,
		month: "2027-01",
		projects: 4,
		seconds: 168,
	};
	shared.submit("self", report, true);
	assert.equal(shared.read("other"), undefined);
	assert.equal(shared.read("self")?.feedback?.worked, "Good cut");
	assert.equal(shared.read("self")?.snapshots.length, 1);
	assert.throws(() => shared.submit("self", { ...report, seconds: -1 }, true));
	assert.throws(() =>
		shared.submit("self", { ...report, month: "2027-02" }, true),
	);
	assert.throws(() =>
		shared.submit("self", { ...report, change: "!".repeat(1001) }, true),
	);
	shared.submit("self", { action: "clear" });
	assert.equal(shared.read("self"), undefined);
	shared.submit("self", report, true);
	clock += 90 * 86400000;
	assert.equal(shared.read("self")?.feedback, undefined);
	assert.equal(shared.read("self")?.snapshots.length, 1);
	clock = Date.UTC(2027, 6, 1);
	assert.equal(shared.read("self"), undefined);
});
