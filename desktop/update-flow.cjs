// Only the native process can start the verified installer. The renderer receives
// version and progress, never a device credential, file path or download URL.
const fs = require("node:fs");
const path = require("node:path");
const { createUpdater } = require("./update-client.cjs");
const { publicKey } = require("./update-key.json");

function updateFlow({
	client,
	version,
	enabled,
	persist,
	notify,
	credential,
	confirm,
	open,
}) {
	let state = { version, automatic: enabled, phase: "idle" };
	let running = false,
		controller,
		closed = false;
	function set(phase, extra = {}) {
		state = { version, automatic: state.automatic, phase, ...extra };
		if (!closed) notify(state);
	}
	async function act(action, value) {
		if (closed || action === "status") return state;
		if (action === "automatic" && typeof value === "boolean") {
			try {
				persist(value);
			} catch {
				return state;
			}
			state = { ...state, automatic: value };
			notify(state);
			if (!value && controller && state.phase !== "opening") controller.abort();
			if (!value || running || state.phase === "ready") return state;
			action = "check";
		}
		const install = action === "install";
		if (
			running ||
			(install
				? state.phase !== "ready"
				: action !== "check" && action !== "scheduled") ||
			(action === "scheduled" && (!state.automatic || state.phase === "ready"))
		)
			return state;
		running = true;
		controller = new AbortController();
		const signal = controller.signal;
		try {
			const next = state.next;
			if (install && !(await confirm(next))) return state;
			set(install ? "opening" : "checking", install ? { next } : {});
			const token = await credential();
			signal.throwIfAborted();
			if (!token) {
				set("link");
				return state;
			}
			const update = await client.check(token, signal);
			signal.throwIfAborted();
			if (!update) {
				set("current");
				return state;
			}
			if (install) {
				if (next !== update.version) throw Error("Changed update");
				const file = await client.verifiedPath();
				signal.throwIfAborted();
				await open(file);
				set("ready", { next });
			} else {
				const next = update.version;
				set("downloading", { next, percent: 0 });
				await client.download(
					token,
					(bytes, total) => {
						const percent = Math.min(99, Math.floor((bytes * 100) / total));
						if (!signal.aborted && state.percent !== percent)
							set("downloading", { next, percent });
					},
					signal,
				);
				signal.throwIfAborted();
				set("ready", { next, percent: 100 });
			}
		} catch (error) {
			set(
				signal.aborted
					? "idle"
					: error?.code === "UPDATE_ACCESS"
						? "link"
						: "error",
			);
		} finally {
			running = false;
			controller = undefined;
		}
		return state;
	}
	return {
		act,
		stop() {
			closed = true;
			controller?.abort();
		},
	};
}

function attachUpdates({ electron, main, origin, engine, target, version }) {
	const { app, ipcMain, dialog, shell } = electron;
	const directory = fs.realpathSync(target);
	const off = path.join(directory, "disable-auto-updates");
	const client = createUpdater({
		publicKey,
		currentVersion: version,
		directory,
	});
	const flow = updateFlow({
		client,
		version,
		enabled: !fs.existsSync(off),
		persist(enable) {
			if (enable) {
				if (fs.existsSync(off)) fs.unlinkSync(off);
			} else if (!fs.existsSync(off))
				fs.writeFileSync(off, "", { mode: 0o600, flag: "wx" });
		},
		notify(state) {
			if (!main.isDestroyed())
				main.webContents.send("vodloot:update-status", state);
		},
		credential() {
			return new Promise((resolve) => {
				const request = require("node:crypto").randomUUID();
				const timer = setTimeout(() => finish(null), 8000);
				function receive(msg) {
					if (msg?.updateReply === request) finish(msg.token);
				}
				function finish(token) {
					clearTimeout(timer);
					engine.off("message", receive);
					resolve(token);
				}
				if (!engine.connected) {
					finish(null);
					return;
				}
				engine.on("message", receive);
				engine.send({ updateRequest: request }, (err) => {
					if (err) finish(null);
				});
			});
		},
		async confirm(next) {
			const { response } = await dialog.showMessageBox(main, {
				type: "question",
				buttons: ["Open installer", "Later"],
				defaultId: 1,
				cancelId: 1,
				message: "Install VODLoot " + next + "?",
				detail:
					"Finish any edits and exports first. VODLoot will open the verified installer and ask to quit. " +
					(process.platform === "win32"
						? "Choose Update in Setup."
						: "Drag VODLoot to Applications and choose Replace.") +
					" Your projects stay on this computer. If the system blocks installation, stop and contact support.",
			});
			return response === 0;
		},
		async open(file) {
			if (await shell.openPath(file)) throw Error("Open failed");
			if (!main.isDestroyed()) main.close();
		},
	});
	ipcMain.handle("vodloot:updates", (event, action, value) => {
		if (
			main.isDestroyed() ||
			event.sender !== main.webContents ||
			!event.senderFrame ||
			event.senderFrame !== main.webContents.mainFrame ||
			!event.senderFrame.url.startsWith(origin + "/") ||
			!["check", "status", "automatic", "install"].includes(action)
		)
			throw Error("Updates unavailable.");
		return flow.act(action, value);
	});
	const check = () => void flow.act("scheduled");
	const first = setTimeout(check, 30000);
	const repeat = setInterval(check, 6 * 3600000);
	// A device may be linked long after first launch.
	const listen = (msg) => {
		if (msg?.deviceLinked === true) check();
	};
	engine.on("message", listen);
	app.once("will-quit", () => {
		flow.stop();
		clearTimeout(first);
		clearInterval(repeat);
		engine.off("message", listen);
		ipcMain.removeHandler("vodloot:updates");
	});
}
module.exports = { attachUpdates, updateFlow };
