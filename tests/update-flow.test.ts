import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { updateFlow } from "../desktop/update-flow.cjs";

type State = {
	version: string;
	automatic: boolean;
	phase: string;
	percent?: number;
	next?: string;
};
const version = "0.2.7";
const release = "0.2.8";
const file = "/private/installer";
const token = "private-device-token";
function fixture(enabled = true) {
	const events: string[] = [];
	const notices: State[] = [];
	const client = {
		async check(value: string): Promise<{ version: string } | null> {
			events.push("check");
			assert.equal(value, token);
			return { version: release };
		},
		async download(
			value: string,
			progress: (n: number, total: number) => void,
			_signal: AbortSignal,
		) {
			events.push("download");
			assert.equal(value, token);
			progress(1, 2);
			progress(1, 2);
			progress(2, 2);
			return file;
		},
		async verifiedPath() {
			events.push("verify");
			return file;
		},
	};
	const settings = {
		client,
		version,
		enabled,
		persist(value: boolean) {
			events.push(`save ${value}`);
		},
		notify(state: State) {
			notices.push(state);
		},
		async credential(): Promise<string | null> {
			events.push("credential");
			return token;
		},
		async confirm(next: string) {
			events.push(`confirm ${next}`);
			return true;
		},
		async open(path: string) {
			events.push(`open ${path}`);
		},
	};
	return {
		client,
		events,
		notices,
		start: () => {
			const flow = updateFlow({
				...settings,
				credential: () => settings.credential(),
			});
			return {
				act: (action: string, value?: boolean) => flow.act(action, value),
				stop: flow.stop,
			};
		},
		settings,
	};
}

test("only opted-in, linked devices check on schedule and manual checks stay available", async () => {
	const { events, notices, start } = fixture(false);
	const { act } = start();
	assert.equal((await act("scheduled")).phase, "idle");
	assert.equal((await act("install")).phase, "idle");
	assert.deepEqual(events, []);
	assert.equal((await act("check")).phase, "ready");
	assert.deepEqual(
		notices.map((s) => [s.phase, s.percent]),
		[
			["checking", undefined],
			["downloading", 0],
			["downloading", 50],
			["downloading", 99],
			["ready", 100],
		],
	);
	assert.doesNotMatch(JSON.stringify(notices), /private/);
	await act("automatic", true);
	await act("scheduled");
	assert.deepEqual(events, ["credential", "check", "download", "save true"]);
});

test("opting in starts a check, missing or revoked access requests linking and an empty result means current", async () => {
	const f = fixture(false);
	f.settings.credential = async () => null;
	const { act } = f.start();
	assert.equal((await act("automatic", true)).phase, "link");
	assert.deepEqual(f.events, ["save true"]);
	const denied = fixture();
	denied.client.check = async () => {
		throw Object.assign(Error("private failure"), { code: "UPDATE_ACCESS" });
	};
	const flow = denied.start();
	assert.equal((await flow.act("scheduled")).phase, "link");
	denied.client.check = async () => null;
	assert.equal((await flow.act("check")).phase, "current");
	assert.deepEqual(denied.events, ["credential", "credential"]);
});

test("turning updates off or quitting cancels one in-flight download and ignores late progress", async () => {
	for (const quit of [false, true]) {
		const f = fixture();
		let started!: (signal: AbortSignal) => void;
		const pending = new Promise<AbortSignal>((resolve) => {
			started = resolve;
		});
		f.client.download = async (_token, progress, signal) => {
			f.events.push("download");
			started(signal);
			await new Promise<void>((resolve) =>
				signal.addEventListener("abort", () => resolve(), { once: true }),
			);
			progress(1, 2);
			return file;
		};
		const { act, stop } = f.start();
		const request = act("scheduled");
		const signal = await pending;
		await act("scheduled");
		await act("check");
		await act("install");
		if (quit) stop();
		else await act("automatic", false);
		assert.equal(signal.aborted, true);
		const count = f.notices.length;
		assert.equal((await request).phase, "idle");
		await act("scheduled");
		assert.equal(f.notices.length, count + (quit ? 0 : 1));
		assert.equal(
			f.notices.some((s) => s.percent === 50),
			false,
		);
		assert.deepEqual(f.events, [
			"credential",
			"check",
			"download",
			...(quit ? [] : ["save false"]),
		]);
	}
});

test("a deferred install stays ready and a confirmed install rechecks entitlement, version and cached file before opening", async () => {
	const f = fixture();
	let allow = false;
	f.settings.confirm = async (next) => {
		f.events.push(`confirm ${next}`);
		return allow;
	};
	const { act } = f.start();
	await act("scheduled");
	f.events.length = 0;
	assert.equal((await act("install")).phase, "ready");
	assert.deepEqual(f.events, [`confirm ${release}`]);
	allow = true;
	await act("install");
	assert.deepEqual(f.events, [
		`confirm ${release}`,
		`confirm ${release}`,
		"credential",
		"check",
		"verify",
		`open ${file}`,
	]);
	assert.deepEqual(
		f.notices.slice(-2).map((s) => s.phase),
		["opening", "ready"],
	);
});

test("the installer cannot open after unlinking, a changed offer, or a failed integrity check", async () => {
	for (const failure of ["unlinked", "withdrawn", "changed", "tampered"]) {
		const f = fixture();
		const { act } = f.start();
		await act("check");
		if (failure === "unlinked") f.settings.credential = async () => null;
		if (failure === "withdrawn") f.client.check = async () => null;
		if (failure === "changed")
			f.client.check = async () => ({ version: "0.3.0" });
		if (failure === "tampered")
			f.client.verifiedPath = async () => {
				throw Error(file);
			};
		const state = await act("install");
		assert.equal(
			state.phase,
			failure === "unlinked"
				? "link"
				: failure === "withdrawn"
					? "current"
					: "error",
		);
		assert.equal(
			f.events.some((e) => e.startsWith("open")),
			false,
		);
		assert.doesNotMatch(JSON.stringify(f.notices), /private/);
	}
});

test("native scheduler checks at launch, on linking and every six hours, respects preferences, and cleans up on quit", async (t) => {
	const target = mkdtempSync(join(tmpdir(), "vodloot-update-flow-"));
	t.after(() => rmSync(target, { recursive: true, force: true }));
	// Replace the platform-specific client before the CommonJS module captures it.
	const require = createRequire(import.meta.url);
	const id = require.resolve("../desktop/update-flow.cjs");
	const previous = require.cache[id];
	const f = fixture();
	f.client.check = async () => null;
	t.mock.method(
		require("../desktop/update-client.cjs"),
		"createUpdater",
		() => f.client,
	);
	delete require.cache[id];
	const { attachUpdates } = require(
		id,
	) as typeof import("../desktop/update-flow.cjs");
	require.cache[id] = previous;
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
	const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
	const origin = "https://127.0.0.1:4444";
	const app = new EventEmitter();
	const webContents = {
		mainFrame: { url: `${origin}/#settings` },
		send: (_channel: string, state: State) => f.notices.push(state),
	};
	const event = { sender: webContents, senderFrame: webContents.mainFrame };
	let invoke!: (
		from: typeof event,
		action: string,
		value?: boolean,
	) => Promise<State>;
	let removed = false;
	const ipcMain = {
		handle: (_channel: string, fn: typeof invoke) => {
			invoke = fn;
		},
		removeHandler: () => {
			removed = true;
		},
	};
	const engine = Object.assign(new EventEmitter(), {
		connected: true,
		send({ updateRequest }: { updateRequest: string }, cb: () => void) {
			engine.emit("message", { updateReply: updateRequest, token });
			cb();
		},
	});
	attachUpdates({
		electron: { app, ipcMain },
		main: { webContents, isDestroyed: () => false },
		origin,
		engine,
		target,
		version,
	});
	assert.throws(
		() =>
			invoke({ ...event, senderFrame: { ...webContents.mainFrame } }, "check"),
		/unavailable/,
	);
	assert.throws(() => invoke(event, "scheduled"), /unavailable/);
	webContents.mainFrame.url = "https://invalid.example/";
	assert.throws(() => invoke(event, "check"), /unavailable/);
	webContents.mainFrame.url = `${origin}/`;
	t.mock.timers.tick(29999);
	await flush();
	assert.equal(f.notices.length, 0);
	t.mock.timers.tick(1);
	await flush();
	assert.equal(f.notices.at(-1)?.phase, "current");
	engine.emit("message", { deviceLinked: true });
	await flush();
	const interval = 6 * 3600000;
	t.mock.timers.tick(interval);
	await flush();
	assert.equal(f.notices.filter((s) => s.phase === "current").length, 3);
	await invoke(event, "automatic", false);
	assert.equal(existsSync(join(target, "disable-auto-updates")), true);
	engine.emit("message", { deviceLinked: true });
	t.mock.timers.tick(interval);
	await flush();
	assert.equal(f.notices.filter((s) => s.phase === "checking").length, 3);
	await invoke(event, "automatic", true);
	assert.equal(existsSync(join(target, "disable-auto-updates")), false);
	assert.equal(f.notices.filter((s) => s.phase === "checking").length, 4);
	app.emit("will-quit");
	assert.equal(engine.listenerCount("message"), 0);
	assert.equal(removed, true);
	t.mock.timers.tick(interval);
	await flush();
	assert.equal(f.notices.filter((s) => s.phase === "checking").length, 4);
});
