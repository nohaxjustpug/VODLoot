import assert from "node:assert/strict";
import test from "node:test";
import {
	identifySource,
	validateCutDraft,
	validateRange,
} from "../src/cut-draft.ts";
test("sequence retains explicit order and rejects ambiguous IDs or out-of-source cuts", async () => {
	const source = await identifySource(
		new File(["example bytes"], "example.mp4"),
		18000,
	);
	const first = { id: "a", title: "Opening", start_ms: 1000, end_ms: 5000 };
	const last = { id: "b", title: "Ending", start_ms: 12000, end_ms: 17000 };
	assert.deepEqual(
		validateCutDraft({ version: 1, source, cuts: [last, first] }).cuts,
		[last, first],
	);
	assert.throws(() =>
		validateCutDraft({ version: 1, source, cuts: [first, first] }),
	);
	assert.throws(() => validateRange({ ...last, end_ms: 18001 }, 18000));
	assert.throws(() => validateRange({ ...first, start_ms: 5000 }, 18000));
});
test("reattachment identity distinguishes same-size source files", async () => {
	const a = await identifySource(new File(["aa"], "source.mp4"), 1000);
	const b = await identifySource(new File(["bb"], "source.mp4"), 1000);
	assert.notEqual(a.fingerprint, b.fingerprint);
	assert.equal(
		a.fingerprint,
		(await identifySource(new File(["aa"], "renamed.mp4"), 1000)).fingerprint,
	);
});
