import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { SAMPLE } from "../src/engine.ts";
import { compareCuts } from "../src/compare-cuts.ts";
import {
	importProject,
	listProjects,
	runAnalysis,
	saveMoment,
	listSaved,
	exportSaved,
	feedback,
	removeProject,
	unsaveMoment,
} from "../src/store.ts";

class MemoryStorage {
	data = new Map<string, string>();
	get length() {
		return this.data.size;
	}
	key(i: number) {
		return [...this.data.keys()][i] ?? null;
	}
	getItem(k: string) {
		return this.data.get(k) ?? null;
	}
	setItem(k: string, v: string) {
		this.data.set(k, v);
	}
	removeItem(k: string) {
		this.data.delete(k);
	}
}
beforeEach(() =>
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: new MemoryStorage(),
	}),
);

test("import requires attestation, a project name and timestamp evidence", () => {
	assert.throws(() => importProject("sample", SAMPLE, false), /permission/);
	assert.throws(() => importProject(" ", SAMPLE, true), /name/);
	assert.throws(() => importProject("sample", "plain notes", true));
	assert.equal(listProjects().length, 0);
});

test("project-scoped analysis, repeat saves, feedback, safe exports and deletion", async () => {
	const a = importProject("=Original", SAMPLE, true, true);
	const b = importProject("Other", SAMPLE, true, true);
	const pending = runAnalysis(a.id);
	assert.equal(pending, runAnalysis(a.id));
	const result = await pending;
	assert.equal(result.status, "succeeded");
	assert.deepEqual((await runAnalysis(a.id)).moments, result.moments);
	const m = result.moments[0];
	assert.ok(m);
	assert.throws(() => saveMoment(b.id, m.id));
	saveMoment(a.id, m.id);
	saveMoment(a.id, m.id, {
		status: "used",
		notes: '@cell, "quoted"',
		tags: ["x", "x", "  "],
	});
	feedback(a.id, m.id, true, "reviewed", 3);
	assert.throws(() => feedback(a.id, m.id, true, "", Infinity));
	assert.equal(listSaved(b.id).length, 0);
	assert.equal(listSaved().length, 1);
	const row = JSON.parse(exportSaved(a.id, "json"))[0];
	assert.deepEqual(row.tags, ["x"]);
	assert.equal(row.start_ms, m.start_ms);
	assert.equal(row.feedback.minutes, 3);
	assert.match(exportSaved(a.id, "csv"), /"'=Original"/);
	assert.match(exportSaved(a.id, "csv"), /"'@cell, ""quoted"""/);
	unsaveMoment(a.id, m.id);
	assert.deepEqual(listSaved(), []);
	saveMoment(a.id, m.id);
	removeProject(a.id);
	assert.deepEqual(listSaved(), []);
	assert.deepEqual(
		listProjects().map((p) => p.id),
		[b.id],
	);
});

test("deletion during analysis never resurrects a project", async () => {
	const p = importProject("sample", SAMPLE, true);
	const job = runAnalysis(p.id);
	removeProject(p.id);
	await assert.rejects(job, /removed/);
	assert.deepEqual(listProjects(), []);
});

test("storage errors surface without claiming a successful import", () => {
	Object.defineProperty(localStorage, "setItem", {
		value: () => {
			throw new Error("full");
		},
	});
	assert.throws(() => importProject("sample", SAMPLE, true), /storage/);
	assert.deepEqual(listProjects(), []);
});

test("failed result write persists retryable job and retry yields one result", async () => {
	const p = importProject("retry", SAMPLE, true);
	const setItem = localStorage.setItem.bind(localStorage);
	let failOnce = true;
	localStorage.setItem = (key, value) => {
		if (failOnce && JSON.parse(value).project.status === "succeeded") {
			failOnce = false;
			throw new Error("temporary quota failure");
		}
		setItem(key, value);
	};
	await assert.rejects(runAnalysis(p.id), /storage/);
	assert.equal(listProjects()[0].status, "failed");
	assert.equal(listProjects()[0].moments.length, 0);
	await runAnalysis(p.id);
	assert.equal(listProjects()[0].status, "succeeded");
	assert.equal(listProjects().length, 1);
});


test("Compare Cuts saves exactly one source-grounded handoff and preserves the rank", async () => {
	const p = importProject("Compare", SAMPLE, true, true);
	const analyzed = await runAnalysis(p.id);
	const original = analyzed.moments.find((m) => m.start_ms === 88000);
	assert.ok(original);
	saveMoment(p.id, original.id, { notes: "Keep the reason.", cutChoice: "context" });
	let rows = JSON.parse(exportSaved(p.id, "json"));
	assert.equal(rows.length, 1);
	assert.equal(rows[0].source_id, p.id);
	assert.equal(rows[0].start_ms, 88000);
	assert.equal(rows[0].end_ms, 113000);
	assert.equal(rows[0].notes, "Keep the reason.");
	assert.deepEqual(rows[0].evidence, ["s7", "s8"]);
	assert.equal(listProjects()[0].moments.find((m) => m.id === original.id)?.end_ms, 125000);
	saveMoment(p.id, original.id, { cutChoice: "tight" });
	rows = JSON.parse(exportSaved(p.id, "json"));
	assert.equal(rows.length, 1);
	assert.equal(rows[0].end_ms, 99000);
	assert.equal(rows[0].notes, "Keep the reason.");
	assert.match(exportSaved(p.id, "csv"), /"88000","99000"/);
	assert.throws(() => saveMoment(p.id, original.id, { cutChoice: "bogus" as never }), /available/);
});


test("Compare Cuts can restore a full setup, turn and payoff without losing its annotation", async () => {
	const transcript = `WEBVTT

00:00.000 --> 00:11.000
Why did the repair team keep an old bell on a shelf? The workshop had lost its front door.

00:11.000 --> 00:20.000
Instead of buying a replacement, they attached a spare string to the bell.

00:20.000 --> 00:36.000
Finally they rang it when the last repair was complete. The whole neighborhood could celebrate with them.`;
	const p = importProject("Full story", transcript, true, false, { minMs: 30000, maxMs: 90000 });
	const analyzed = await runAnalysis(p.id);
	const original = analyzed.moments.find((m) => m.start_ms === 0 && m.end_ms === 36000);
	assert.ok(original);
	saveMoment(p.id, original.id, { notes: "Retain the payoff.", tags: ["Story"], status: "used" });
	const before = exportSaved(p.id, "json");
	// Reading/previewing a cut does not persist it.
	const preview = compareCuts(analyzed.segments, original);
	assert.ok(preview);
	assert.equal(preview.tight.end_ms, 11000);
	assert.equal(preview.context.end_ms, 20000);
	assert.equal(preview.original.end_ms, 36000);
	assert.equal(exportSaved(p.id, "json"), before);
	saveMoment(p.id, original.id, { cutChoice: "tight" });
	assert.equal(JSON.parse(exportSaved(p.id, "json"))[0].end_ms, 11000);
	saveMoment(p.id, original.id, { cutChoice: "context" });
	assert.equal(JSON.parse(exportSaved(p.id, "json"))[0].end_ms, 20000);
	saveMoment(p.id, original.id, { cutChoice: "original" });
	const rows = JSON.parse(exportSaved(p.id, "json"));
	assert.equal(rows.length, 1);
	assert.equal(rows[0].source_id, p.id);
	assert.equal(rows[0].start_ms, 0);
	assert.equal(rows[0].end_ms, 36000);
	assert.equal(rows[0].notes, "Retain the payoff.");
	assert.deepEqual(rows[0].tags, ["Story"]);
	assert.equal(rows[0].status, "used");
	assert.deepEqual(rows[0].evidence, ["s1", "s2", "s3"]);
	assert.match(exportSaved(p.id, "csv"), /"0","36000"/);
	assert.deepEqual(listProjects()[0].moments[0], original);
});
