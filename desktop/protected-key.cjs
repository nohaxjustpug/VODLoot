// Only the Electron main process talks to the OS credential store.
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
function verify(file, directory = false) {
	const stat = fs.lstatSync(file);
	if (
		(directory
			? !stat.isDirectory()
			: !stat.isFile() || stat.nlink !== 1 || stat.size > 16384) ||
		(process.platform !== "win32" &&
			(stat.uid !== process.getuid() || stat.mode & 0o077)) ||
		fs.realpathSync.native(file) !== file
	)
		throw Error("Private profile unavailable.");
}
async function profileKey(root, storage) {
	fs.mkdirSync(root, { mode: 0o700, recursive: true });
	verify(root, true);
	const file = path.join(root, "profile.lockbox");
	if (!(await storage.isAsyncEncryptionAvailable()))
		throw Error("Unlock your computer account to open VODLoot.");
	if (!fs.existsSync(file)) {
		if (fs.readdirSync(root).some((name) => name.endsWith(".vls")))
			throw Error("Missing key. The workspace has been preserved.");
		const fresh = randomBytes(32).toString("hex");
		const sealed = await storage.encryptStringAsync(fresh);
		if ((await storage.decryptStringAsync(sealed)).result !== fresh)
			throw Error("Unable to verify saved key.");
		fs.writeFileSync(file, sealed, { flag: "wx", mode: 0o600, flush: true });
	}
	verify(file);
	const { result } = await storage.decryptStringAsync(fs.readFileSync(file));
	if (typeof result !== "string" || !/^[0-9a-f]{64}$/.test(result))
		throw Error("Workspace locked.");
	return result;
}
module.exports = { profileKey };
