const { app, BrowserWindow, Menu, session, dialog } = require("electron");
const { spawn, execFile } = require("node:child_process");
const { X509Certificate, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const windows = process.platform === "win32";
const { licenseOrigin } = require("./package.json");
const qa = !!require("./package.json").qa && process.env.VODLOOT_SMOKE === "1";
let target = path.join(
	windows ? process.env.LOCALAPPDATA : app.getPath("appData"),
	licenseOrigin === "https://app.vodloot.com"
		? "VODLoot Beta"
		: licenseOrigin === "https://127.0.0.1:44240"
			? "VODLoot Private Host"
			: licenseOrigin
				? "VODLoot License Test"
				: "VODLoot Preview",
);
if (qa) {
	const dir = fs.realpathSync(process.env.VODLOOT_SMOKE_DIR);
	if (
		path.dirname(dir) !== fs.realpathSync(os.tmpdir()) ||
		!/^vodloot-smoke-[\w-]+$/.test(path.basename(dir))
	)
		throw Error("Invalid disposable profile");
	target = dir;
}
fs.mkdirSync(target, { recursive: true, mode: 0o700 });
app.setPath("userData", target);
app.setName(
	qa
		? licenseOrigin
			? "VODLoot License QA"
			: "VODLoot Preview QA"
		: licenseOrigin === "https://app.vodloot.com"
			? "VODLoot Beta"
			: "VODLoot",
);
if (windows) app.setAppUserModelId("com.vodloot.desktop.beta");
let main,
	engine,
	quitting = false;
if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		if (main && !main.isDestroyed()) {
			main.show();
			main.focus();
		}
	});
	app.on("window-all-closed", () => app.quit());
	// Let the window decide whether to keep working before stopping the engine.
	app.on("will-quit", (event) => {
		if (quitting) return;
		quitting = true;
		if (engine?.connected) {
			event.preventDefault();
			engine.once("exit", () => app.quit());
			engine.send("stop");
			setTimeout(() => {
				if (engine?.exitCode == null) engine.kill("SIGKILL");
				app.quit();
			}, 7500).unref();
		}
	});
	app
		.whenReady()
		.then(start)
		.catch((err) => {
			if (qa) console.error(err.message);
			problem("profile");
		});
}

function problem(reason) {
	if (quitting) return;
	const message =
		reason === "storage" || reason === "key"
			? "VODLoot couldn’t unlock your saved projects. Sign in to your usual computer account and allow access to the protected key. Your existing workspace has been kept."
			: reason === "space"
				? "Free at least 4 GB of disk space and try again."
				: "The local workspace could not start. Quit VODLoot and try again. Keep your VODLoot data folder intact.";
	if (qa) console.error(message);
	else dialog.showErrorBox("VODLoot", message);
	app.quit();
}

async function start() {
	const cwd = path.join(process.resourcesPath, "engine");
	const workspace = path.join(fs.realpathSync(target), "Workspace");
	const firstLaunch =
		licenseOrigin === "https://app.vodloot.com" &&
		!fs.existsSync(path.join(workspace, "device.key")) &&
		!fs.existsSync(path.join(workspace, "projects.vls"));
	let key;
	try {
		key = await require("./protected-key.cjs").profileKey(
			workspace,
			require("electron").safeStorage,
		);
	} catch {
		return problem("key");
	}
	engine = spawn(
		path.join(cwd, windows ? "node.exe" : "node"),
		[path.join(cwd, "engine.mjs"), workspace],
		{
			cwd,
			windowsHide: true,
			env: {
				VODLOOT_QA: qa ? "1" : "0",
				FIRSTCUT_WORKERS: "1",
				// Queue limits are read on module import, before engine boot.
				FIRSTCUT_THREADS: String(
					Math.max(
						1,
						Math.min(
							os.availableParallelism() - 1,
							windows && os.availableParallelism() >= 12 ? 6 : 4,
						),
					),
				),
				HOME: app.getPath("home"),
				TMPDIR: os.tmpdir(),
				...(windows
					? {
							SystemRoot: process.env.SystemRoot,
							WINDIR: process.env.SystemRoot,
							USERPROFILE: process.env.USERPROFILE,
							LOCALAPPDATA: process.env.LOCALAPPDATA,
							PATH: [
								path.join(process.env.SystemRoot, "System32"),
								process.env.SystemRoot,
							].join(";"),
							TEMP: os.tmpdir(),
							TMP: os.tmpdir(),
						}
					: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }),
				LC_ALL: "C",
			},
			stdio: ["ignore", "ignore", qa ? "inherit" : "ignore", "ipc"],
		},
	);
	engine.send({ key });
	key = undefined;
	const timeout = setTimeout(() => problem("timeout"), windows ? 75000 : 30000);
	engine.on("error", () => problem("engine"));
	engine.on("exit", () => {
		if (!quitting) problem("stopped");
	});
	engine.once("message", (msg) => {
		clearTimeout(timeout);
		if (msg.error) return problem(msg.error);
		showWorkspace(msg, firstLaunch).catch((err) => {
			if (qa) console.error(err.message);
			problem("open");
		});
	});
}
async function showWorkspace({ origin, gate, token, cert }, firstLaunch) {
	if (!/^https:\/\/127\.0\.0\.1:\d+$/.test(origin))
		throw Error("Invalid app URL");
	const isolated = session.fromPartition(`vodloot-${randomUUID()}`, {
		cache: false,
	});
	isolated.setPermissionRequestHandler((_wc, _perm, callback) =>
		callback(false),
	);
	isolated.setPermissionCheckHandler(() => false);
	isolated.setCertificateVerifyProc((details, cb) => {
		let ok = false;
		try {
			ok =
				details.hostname === "127.0.0.1" &&
				new X509Certificate(details.certificate.data).fingerprint256 === cert;
		} catch {}
		cb(ok ? 0 : -2);
	});
	isolated.webRequest.onBeforeRequest((d, cb) => {
		cb({
			cancel: !(
				d.url.startsWith(`${origin}/`) ||
				d.url.startsWith(`blob:${origin}/`) ||
				d.url.startsWith("data:")
			),
		});
	});
	isolated.webRequest.onBeforeSendHeaders((d, cb) => {
		if (d.url.startsWith(`${origin}/`))
			d.requestHeaders["X-VODLoot-Device"] = gate;
		cb({ requestHeaders: d.requestHeaders });
	});
	await isolated.cookies.set({
		url: `${origin}/api/`,
		path: "/api/",
		name: "firstcut_session",
		value: token,
		httpOnly: true,
		secure: true,
		sameSite: "strict",
	});
	isolated.on("will-download", (event, item) => {
		if (
			!item.getURL().startsWith(`blob:${origin}/`) ||
			!/[.](csv|json|mp4|mov|webm|mkv|txt)$/i.test(item.getFilename())
		)
			return event.preventDefault();
		const name = path.basename(item.getFilename());
		if (qa) item.setSavePath(path.join(target, name));
		else
			item.setSaveDialogOptions({
				title: "Export from VODLoot",
				defaultPath: path.join(app.getPath("downloads"), name),
			});
	});
	const work = require("electron").screen.getPrimaryDisplay().workAreaSize;
	main = new BrowserWindow({
		width: Math.min(1440, work.width),
		height: Math.min(930, work.height),
		minWidth: 900,
		minHeight: 650,
		show: false,
		title: "VODLoot",
		// Native controls share the workspace header on both platforms.
		titleBarStyle: "hidden",
		...(windows
			? {
					autoHideMenuBar: true,
					titleBarOverlay: {
						color: "#111113",
						symbolColor: "#f5f5f7",
						height: 52,
					},
				}
			: { trafficLightPosition: { x: 16, y: 19 }, titleBarOverlay: true }),
		backgroundColor: "#0b0b0d",
		webPreferences: {
			session: isolated,
			preload: path.join(__dirname, "media-preload.cjs"),
			additionalArguments:
				!qa && licenseOrigin === "https://app.vodloot.com"
					? ["--vodloot-updates"]
					: [],
			nodeIntegration: false,
			contextIsolation: true,
			sandbox: true,
			webSecurity: true,
			webviewTag: false,
			devTools: qa,
			spellcheck: false,
		},
	});
	if (!qa && licenseOrigin === "https://app.vodloot.com") {
		require("./update-flow.cjs").attachUpdates({
			electron: require("electron"),
			main,
			origin,
			engine,
			target,
			version: require("./package.json").version,
		});
	}
	const requests = new Map();
	engine.on("message", ({ mediaReply, ok, result }) => {
		requests.get(mediaReply)?.(ok, result);
	});
	require("electron").ipcMain.handle(
		"vodloot:project-media",
		(event, action, id, role, value) => {
			if (
				!main ||
				main.isDestroyed() ||
				event.sender !== main.webContents ||
				!event.senderFrame ||
				event.senderFrame !== main.webContents.mainFrame ||
				!event.senderFrame.url.startsWith(`${origin}/`) ||
				!engine.connected ||
				requests.size >= 64 ||
				!["link", "lookup", "remove", "settings", "save"].includes(action) ||
				typeof id !== "string" ||
				!/^[A-Za-z0-9_-]{1,80}$/.test(id) ||
				(role !== undefined && !["source", "background"].includes(role)) ||
				(action === "link" &&
					(typeof value !== "string" || !path.isAbsolute(value))) ||
				(value !== undefined && JSON.stringify(value).length > 32768)
			)
				throw Error("This video link is unavailable.");
			return new Promise((resolve, reject) => {
				const mediaRequest = randomUUID();
				const finish = (ok, result) => {
					clearTimeout(timeout);
					requests.delete(mediaRequest);
					if (ok) resolve(result);
					else reject(Error("This video link is unavailable."));
				};
				const timeout = setTimeout(() => finish(false), 15000);
				requests.set(mediaRequest, finish);
				engine.send({ mediaRequest, action, id, role, value }, (error) => {
					if (error) finish(false);
				});
			});
		},
	);
	main.webContents.on("will-prevent-unload", (event) => {
		const choice = dialog.showMessageBoxSync(main, {
			type: "question",
			buttons: ["Keep processing", "Stop and quit"],
			defaultId: 0,
			cancelId: 0,
			message: "Recordings are still in the queue",
			detail:
				"Quitting stops the current import and clears waiting recordings. Finished projects stay saved.",
		});
		if (choice === 1) event.preventDefault();
	});
	main.webContents.setWindowOpenHandler(({ url }) => {
		const route =
			licenseOrigin && url.startsWith(licenseOrigin)
				? url.slice(licenseOrigin.length)
				: "";
		const allowed =
			route === "/#desktop" ||
			route === "/#plans" ||
			(route === "/#owner" && licenseOrigin !== "https://app.vodloot.com") ||
			/^\/#desktop\/link\/[A-Z2-9]{12}$/.test(route);
		if (!qa && allowed) {
			if (
				licenseOrigin === "https://127.0.0.1:44240" ||
				licenseOrigin === "https://127.0.0.1:44238"
			) {
				// Safari honors this Mac's host-scoped trust. Leave the default browser unchanged.
				execFile("/usr/bin/open", ["-b", "com.apple.Safari", url], (error) => {
					if (error)
						dialog.showErrorBox(
							"VODLoot",
							"Open your private account in Safari.",
						);
				});
			} else if (licenseOrigin === "https://app.vodloot.com") {
				void require("electron")
					.shell.openExternal(url)
					.catch(() =>
						dialog.showErrorBox(
							"VODLoot",
							"Open your web account in your browser.",
						),
					);
			}
		}
		return { action: "deny" };
	});
	main.webContents.on("will-navigate", (e, url) => {
		if (!url.startsWith(`${origin}/#`)) e.preventDefault();
	});
	main.webContents.on("will-attach-webview", (e) => e.preventDefault());
	main.webContents.on("page-title-updated", (e) => e.preventDefault());
	main.webContents.on("render-process-gone", () => problem("render"));
	Menu.setApplicationMenu(
		Menu.buildFromTemplate([
			...(windows ? [] : [{ role: "appMenu" }]),
			{ label: "File", submenu: [{ role: "close" }] },
			{ role: "editMenu" },
			{
				label: "View",
				submenu: [
					{ role: "resetZoom" },
					{ role: "zoomIn" },
					{ role: "zoomOut" },
					{ type: "separator" },
					{ role: "togglefullscreen" },
				],
			},
			{ role: "windowMenu" },
		]),
	);
	main.once("ready-to-show", () => main.show());
	await main.loadURL(`${origin}/#${firstLaunch ? "desktop" : "radar"}`);
}
