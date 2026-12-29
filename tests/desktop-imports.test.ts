import assert from "node:assert/strict";
import test from "node:test";
import type { RecordingJob } from "../src/account-client.ts";
import { desktopImports, type LocalRecording } from "../src/desktop-imports.ts";

function recording(id: string): LocalRecording {
	return { id, name: id, file: new File([id], `${id}.mp4`), owner: "alice" };
}

function fixture() {
	const calls: {
		item: LocalRecording;
		signal: AbortSignal;
		progress: (percent: number) => void;
		accept: () => void;
		fail: (error: Error) => void;
	}[] = [];
	const accepted: { id: string; canceled: boolean }[] = [];
	const failures: RecordingJob[] = [];
	const events = { paints: 0, refreshes: 0 };
	const queue = desktopImports(
		(item, signal, progress) =>
			new Promise<void>((accept, fail) => {
				calls.push({ item, signal, progress, accept, fail });
			}),
		(item, canceled) => accepted.push({ id: item.id, canceled }),
		(job) => failures.push(job),
		() => events.paints++,
		() => events.refreshes++,
	);
	return { queue, calls, accepted, failures, events };
}

test("desktop imports wait for the owner and a free engine, then run one file at a time in selection order", async () => {
	const { queue, calls, accepted } = fixture();
	const first = recording("first");
	queue.add([first, recording("second")]);
	await queue.advance("alice", false);
	await queue.advance("bob", true);
	assert.equal(calls.length, 0);

	const started = queue.advance("alice", true);
	queue.add([recording("third")]);
	await queue.advance("alice", true);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].item.file, first.file);
	assert.deepEqual(
		queue.rows().map(({ id, state, position }) => [id, state, position]),
		[
			["first", "running", null],
			["second", "queued", 1],
			["third", "queued", 2],
		],
	);
	calls[0].accept();
	await started;
	assert.equal(queue.owns("first"), false);
	await queue.advance("alice", false);
	assert.equal(calls.length, 1);
	for (const index of [1, 2]) {
		const work = queue.advance("alice", true);
		calls[index].accept();
		await work;
	}
	assert.deepEqual(accepted, [
		{ id: "first", canceled: false },
		{ id: "second", canceled: false },
		{ id: "third", canceled: false },
	]);
	assert.deepEqual(queue.rows(), []);
});

test("removing a waiting recording closes its position and leaves current progress alone", async () => {
	const { queue, calls, events } = fixture();
	queue.add(["first", "remove", "last"].map(recording));
	const work = queue.advance("alice", true);
	calls[0].progress(40);
	const paints = events.paints;
	calls[0].progress(40);
	assert.equal(events.paints, paints);
	assert.equal(queue.cancel("remove"), true);
	assert.equal(queue.cancel("remove"), false);
	assert.equal(calls[0].signal.aborted, false);
	assert.deepEqual(
		queue.rows().map(({ id, percent, position }) => [id, percent, position]),
		[
			["first", 40, null],
			["last", null, 1],
		],
	);
	calls[0].accept();
	await work;
	const last = queue.advance("alice", true);
	calls[0].progress(99);
	assert.equal(queue.rows()[0].percent, null);
	assert.equal(calls[1].item.id, "last");
	calls[1].accept();
	await last;
});

test("cancel during preparation waits for cleanup and skips the canceled file without an error", async () => {
	const { queue, calls, accepted, failures, events } = fixture();
	queue.add(["first", "second"].map(recording));
	const work = queue.advance("alice", true);
	assert.equal(queue.cancel("first"), true);
	assert.equal(calls[0].signal.aborted, true);
	calls[0].progress(60);
	assert.equal(queue.rows()[0].percent, null);
	await queue.advance("alice", true);
	assert.equal(calls.length, 1);
	calls[0].fail(new Error("Aborted"));
	await work;
	assert.deepEqual(failures, []);
	assert.deepEqual(accepted, []);
	assert.equal(events.refreshes, 2);
	assert.deepEqual(
		queue.rows().map((job) => job.id),
		["second"],
	);
});

test("a late cancel is forwarded with the matching accepted recording", async () => {
	const { queue, calls, accepted, failures } = fixture();
	queue.add([recording("first")]);
	const work = queue.advance("alice", true);
	calls[0].accept();
	queue.cancel("first");
	await work;
	assert.deepEqual(accepted, [{ id: "first", canceled: true }]);
	assert.deepEqual(failures, []);
	assert.equal(queue.owns("first"), false);
});

test("a preparation error marks just that file failed and requests the next engine check", async () => {
	const { queue, calls, accepted, failures, events } = fixture();
	queue.add(["broken", "good"].map(recording));
	const work = queue.advance("alice", true);
	calls[0].fail(new Error("Missing audio"));
	await work;
	assert.equal(events.refreshes, 2);
	assert.deepEqual(
		failures.map(({ id, state, stage, error }) => [id, state, stage, error]),
		[["broken", "failed", "done", "Missing audio"]],
	);
	const next = queue.advance("alice", true);
	calls[1].accept();
	await next;
	assert.deepEqual(accepted, [{ id: "good", canceled: false }]);
});

test("closing a workspace releases pending files and ignores late progress, success and failure", async () => {
	for (const outcome of ["success", "failure"]) {
		const { queue, calls, accepted, failures, events } = fixture();
		queue.add(["first", "second"].map(recording));
		const work = queue.advance("alice", true);
		queue.stop();
		const before = { ...events };
		assert.equal(calls[0].signal.aborted, true);
		calls[0].progress(90);
		if (outcome === "success") calls[0].accept();
		else calls[0].fail(new Error("Closed"));
		await work;
		await queue.advance("alice", true);
		assert.throws(() => queue.add([recording("third")]), /Reopen/);
		assert.deepEqual(queue.rows(), []);
		assert.equal(calls.length, 1);
		assert.deepEqual(events, before);
		assert.deepEqual(accepted, []);
		assert.deepEqual(failures, []);
	}
});
