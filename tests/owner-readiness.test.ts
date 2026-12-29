import assert from "node:assert/strict";
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	truncateSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { currentTesterEvidence } from "../deploy/owner-readiness.ts";

function fixture(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "vodloot-owner-ready-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const accounts = join(root, "accounts");
	const watch = join(root, "watch");
	mkdirSync(accounts);
	mkdirSync(watch);
	const start = 1_800_000_000_000;
	const now = start + 60_000;
	const id = "a".repeat(24);
	const file = { bytes: 64, sha256: "a".repeat(64) };
	const latest = {
		bundle: `issuer-${start}-abcdef`,
		when: start + 3000,
		files: { "accounts.fcb": file, "issuer.fcb": file },
	};
	for (const name of Object.keys(latest.files))
		writeFileSync(join(watch, name), Buffer.alloc(file.bytes));
	function set(path: string, value: unknown) {
		writeFileSync(join(root, path), JSON.stringify(value), { mode: 0o600 });
	}
	set("accounts/last-backup.json", { id, at: start + 1000 });
	set("accounts/last-restore.json", { id, at: start + 2000 });
	set("watch/latest.json", latest);
	set("watch/health.json", { checked: now, alerts: [] });
	return {
		id,
		now,
		start,
		set,
		watch,
		latest,
		ready: (at = now) => currentTesterEvidence(accounts, watch, at),
	};
}

test("tester invites need a current healthy check covering the completed restore", (t) => {
	const { ready, now, start, set } = fixture(t);
	assert(ready());
	assert(ready(now + 599_999));
	assert(!ready(now + 600_000));
	for (const invalid of [
		{ checked: start + 2999, alerts: [] },
		{ checked: now + 1, alerts: [] },
		{ checked: now, alerts: ["timers"] },
		{ checked: now, alerts: "" },
		{ checked: String(now), alerts: [] },
		null,
	]) {
		set("watch/health.json", invalid);
		assert(!ready());
	}
});

test("unmatched backup, restore or publication evidence closes invitation creation", (t) => {
	const { id, ready, start, set } = fixture(t);
	for (const invalid of [
		{ id: "b".repeat(24), at: start + 2000 },
		{ id, at: start + 999 },
		{ id, at: start + 3001 },
		null,
	]) {
		set("accounts/last-restore.json", invalid);
		assert(!ready());
	}
	set("accounts/last-restore.json", { id, at: start + 2000 });
	set("accounts/last-backup.json", { id, at: start - 1 });
	assert(!ready());
});

test("stale publications, missing metadata and incomplete files cannot qualify a backup", (t) => {
	const { latest, ready, set, watch } = fixture(t);
	const later = latest.when + 14 * 3600_000;
	set("watch/health.json", { checked: later, alerts: [] });
	assert(!ready(later));
	set("watch/health.json", { checked: later - 1, alerts: [] });
	assert(ready(later - 1));
	set("watch/latest.json", {});
	assert(!ready(later - 1));
	set("watch/latest.json", latest);
	truncateSync(join(watch, "issuer.fcb"), 10);
	assert(!ready(later - 1));
});
