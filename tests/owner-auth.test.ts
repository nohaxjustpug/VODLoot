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

test("approval is single-use, session bound, time limited and emits only fixed audit data", (t) => {
	const { auth, signIn, advance, db } = fixture(t);
	auth.designate("owner-id");
	signIn("A");
	signIn("B");
	const first = auth.challenge("A");
	assert.equal(auth.challenge("A"), first);
	const second = auth.challenge("B");
	const firstCode = auth.authorize(first);
	assert.equal(auth.verify("B", first, firstCode), 403);
	assert.equal(auth.expires("B"), 0);
	assert.equal(auth.verify("A", first, firstCode), 200);
	assert.equal(auth.verify("A", first, firstCode), 403);
	assert.ok(auth.expires("A") > 0);
	advance(121000);
	assert.throws(() => auth.authorize(second));
	advance(180000);
	assert.equal(auth.expires("A"), 0);
	const fresh = auth.challenge("A");
	db.prepare("DELETE FROM sessions WHERE digest=?").run("A");
	assert.throws(() => auth.authorize(fresh));
	const events = auth.events();
	assert.ok(events.some((row) => row.event === "owner.verified"));
	assert.ok(
		events.every((row) => Object.keys(row).sort().join(",") === "at,event"),
	);
	assert.ok(!JSON.stringify(events).includes(firstCode));
});

test("five failed checks throttle all sessions until cooldown, including after code reissue", (t) => {
	const { auth, signIn, advance } = fixture(t);
	auth.designate("owner-id");
	signIn("A");
	signIn("B");
	const first = auth.challenge("A");
	for (let n = 0; n < 5; n++) assert.equal(auth.verify("A", first, "bad"), 403);
	const second = auth.challenge("B");
	assert.equal(auth.verify("B", second, auth.authorize(second)), 429);
	advance(300001);
	const fresh = auth.challenge("B");
	assert.equal(auth.verify("B", fresh, auth.authorize(fresh)), 200);
	auth.revoke();
	assert.equal(auth.expires("B"), 0);
});
