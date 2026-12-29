import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { ownerAuth } from "../server/owner-auth.ts";

function fixture(t: TestContext) {
	const directory = mkdtempSync(join(tmpdir(), "firstcut-owner-state-"));
	const db = new DatabaseSync(":memory:");
	db.exec(
		"CREATE TABLE sessions(digest TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires INTEGER NOT NULL)",
	);
	let time = Date.UTC(2026, 11, 27);
	const auth = ownerAuth(db, directory, () => time);
	t.after(() => {
		db.close();
		rmSync(directory, { recursive: true, force: true });
	});
	return {
		auth,
		directory,
		db,
		advance: (ms: number) => {
			time += ms;
		},
		signIn: (session: string, id = "owner-id") =>
			db
				.prepare("INSERT INTO sessions VALUES(?,?,?)")
				.run(session, id, time + 3600000),
	};
}

test("owner binding is exclusive, invalidates prior sessions, and can be revoked locally", (t) => {
	const { auth, signIn, db, directory } = fixture(t);
	assert.equal(auth.ownerId(), undefined);
	signIn("old");
	signIn("tester", "tester-id");
	auth.designate("owner-id");
	assert.equal(auth.isOwner("owner-id"), true);
	assert.equal(auth.isOwner("tester-id"), false);
	assert.throws(() => auth.designate("tester-id"));
	assert.equal(
		db.prepare("SELECT 1 FROM sessions WHERE digest='old'").get(),
		undefined,
	);
	signIn("new");
	auth.revoke();
	assert.equal(auth.ownerId(), undefined);
	assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions").get()?.n, 1);
	assert.equal(statSync(join(directory, "owner.sqlite")).mode & 0o777, 0o600);
});

test("fresh grants require a live owner session, expire separately and never restore on role changes", (t) => {
	const { auth, signIn, advance, db } = fixture(t);
	auth.designate("owner-id");
	signIn("tester", "tester-id");
	signIn("A");
	signIn("B");
	assert.throws(() => auth.grant("tester"));
	assert.throws(() => auth.grant("absent"));
	auth.grant("A");
	assert.equal(auth.expires("B"), 0);
	assert.ok(auth.expires("A") > 0);
	advance(299999);
	assert.ok(auth.expires("A") > 0);
	auth.grant("B");
	advance(1);
	assert.equal(auth.expires("A"), 0);
	assert.ok(auth.expires("B") > 0);
	db.prepare("DELETE FROM sessions WHERE digest=?").run("B");
	assert.equal(auth.expires("B"), 0);
	assert.throws(() => auth.grant("B"));
	const events = auth.events();
	assert.ok(events.some((row) => row.event === "owner.verified"));
	assert.ok(
		events.every((row) => Object.keys(row).sort().join(",") === "at,event"),
	);
	assert.ok(!JSON.stringify(events).includes("owner-id"));
});
test("failed password checks throttle across sessions and revocation cancels existing grants", (t) => {
	const { auth, signIn, advance } = fixture(t);
	auth.designate("owner-id");
	signIn("A");
	signIn("B");
	for (let i = 0; i < 5; i++) {
		assert.equal(auth.throttled(), false);
		auth.failed();
	}
	assert.equal(auth.throttled(), true);
	advance(300001);
	assert.equal(auth.throttled(), false);
	auth.grant("B");
	auth.revoke();
	assert.equal(auth.expires("B"), 0);
	auth.designate("owner-id");
	assert.equal(auth.expires("B"), 0);
});
