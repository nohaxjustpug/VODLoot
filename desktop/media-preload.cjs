// This isolated world is the only place a native path can enter the link API.
// Never take a path from the renderer, or return a path or IPC object to it.
const { contextBridge, ipcRenderer, webUtils } = require("electron");
if (process.isMainFrame) {
	const call = (action, id, role, value) =>
		ipcRenderer.invoke("vodloot:project-media", action, id, role, value);
	contextBridge.exposeInMainWorld("vodlootMedia", {
		link(id, role, file) {
			const local = webUtils.getPathForFile(file);
			if (!local) return false;
			return call("link", id, role, local);
		},
		lookup: (id, role) => call("lookup", id, role),
		remove: (id, role) => call("remove", id, role),
		settings: (id) => call("settings", id),
		save: (id, style) => call("save", id, undefined, style),
	});
}
