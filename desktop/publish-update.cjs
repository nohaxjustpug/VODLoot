// Offline release tool. Never bundle with the desktop application or server.
// node desktop/publish-update.cjs <private.pem|-> <public.pem> <installer> <manifest.json>
const { createHash, createPrivateKey, sign } = require("node:crypto");
const { constants, readFileSync, realpathSync } = require("node:fs");
const { lstat, open, writeFile } = require("node:fs/promises");
const { basename, join, resolve, sep } = require("node:path");
const { verifyManifest } = require("./update-client.cjs");

function check(condition) {
	if (!condition) throw new Error("Invalid release input.");
}
async function signingKey(path) {
	let raw;
	if (path === "-") {
		check(!process.stdin.isTTY);
		const chunks = [];
		let size = 0;
		for await (const chunk of process.stdin) {
			size += chunk.length;
			check(size <= 4096);
			chunks.push(chunk);
		}
		raw = Buffer.concat(chunks);
		for (const chunk of chunks) chunk.fill(0);
	} else {
		const info = await lstat(path);
		check(
			info.isFile() &&
				info.nlink === 1 &&
				info.size <= 4096 &&
				info.uid === process.getuid?.() &&
				!(info.mode & 0o077) &&
				!realpathSync(path).startsWith(
					realpathSync(join(__dirname, "..")) + sep,
				),
		);
		raw = readFileSync(path, {
			flag: constants.O_RDONLY | constants.O_NOFOLLOW,
		});
	}
	try {
		const key = createPrivateKey(raw);
		check(key.asymmetricKeyType === "ed25519");
		return key;
	} finally {
		raw.fill(0);
	}
}
async function publish(args) {
	check(args.length === 4);
	const [secret, pin, file, out] = args;
	const name = basename(file);
	const match = /^VODLoot-(\d+\.\d+\.\d+)-(arm64\.dmg|x64\.exe)$/.exec(name);
	check(match && realpathSync(file) === resolve(file));
	const mac = match[2] === "arm64.dmg";
	const platform = mac ? "mac" : "windows";
	const publicKey = readFileSync(pin);
	const sha = createHash("sha256");
	const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
	let bytes = 0;
	try {
		const before = await handle.stat();
		check(
			before.isFile() &&
				before.nlink === 1 &&
				before.size > 0 &&
				before.size <= 512 * 1024 ** 2,
		);
		for await (const chunk of handle.createReadStream({ autoClose: false })) {
			bytes += chunk.length;
			check(bytes <= before.size);
			sha.update(chunk);
		}
		const after = await handle.stat();
		check(
			bytes === before.size &&
				after.size === bytes &&
				after.ctimeMs === before.ctimeMs &&
				after.mtimeMs === before.mtimeMs,
		);
	} finally {
		await handle.close();
	}
	const payload = Buffer.from(
		JSON.stringify({
			aud: "vodloot-desktop-update-v1",
			channel: "beta",
			platform,
			arch: mac ? "arm64" : "x64",
			version: match[1],
			name,
			bytes,
			sha256: sha.digest("hex"),
		}),
	).toString("base64url");
	const signature = sign(
		null,
		Buffer.from(payload),
		await signingKey(secret),
	).toString("base64url");
	const envelope = { payload, signature };
	verifyManifest(envelope, publicKey, platform);
	await writeFile(out, `${JSON.stringify(envelope)}\n`, {
		mode: 0o600,
		flag: "wx",
		flush: true,
	});
	console.log("Verified signed metadata for", name);
}
publish(process.argv.slice(2)).catch(() => {
	console.error(
		"Could not sign release. Check the protected key, public pin, installer and unused output path.",
	);
	process.exitCode = 1;
});
