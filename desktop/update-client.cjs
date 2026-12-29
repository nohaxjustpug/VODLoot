// Only the desktop's trusted process may import this module. No URLs, commands,
// installer names or tokens are accepted from the renderer.
const {
	createHash,
	createPublicKey,
	randomUUID,
	verify,
} = require("node:crypto");
const { constants } = require("node:fs");
const {
	lstat,
	mkdir,
	open,
	readdir,
	realpath,
	rename,
	unlink,
} = require("node:fs/promises");
const https = require("node:https");
const { isAbsolute, join } = require("node:path");

const origin = "https://app.vodloot.com";
const limit = 512 * 1024 ** 2;
const envelopeLimit = 4096;
const versionPattern = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
const targets = {
	windows: { os: "win32", arch: "x64", suffix: "-x64.exe" },
	mac: { os: "darwin", arch: "arm64", suffix: "-arm64.dmg" },
};

function failure(code = "UPDATE_FAILED") {
	return Object.assign(new Error("VODLoot could not verify the update."), {
		code,
	});
}
function requireValid(ok) {
	if (!ok) throw failure();
}
function compare(a, b) {
	const left = a.split(".").map(Number),
		right = b.split(".").map(Number);
	return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}
function exact(value, keys) {
	return (
		!!value &&
		typeof value === "object" &&
		Object.keys(value).length === keys.length &&
		keys.every((k) => Object.hasOwn(value, k))
	);
}
function decode(value, max) {
	requireValid(
		typeof value === "string" && value.length > 0 && value.length <= max,
	);
	const data = Buffer.from(value, "base64url");
	requireValid(data.toString("base64url") === value);
	return data;
}
function verificationKey(pem) {
	requireValid(
		(typeof pem === "string" || Buffer.isBuffer(pem)) &&
			pem.length <= 4096 &&
			/^-----BEGIN PUBLIC KEY-----[\r\na-zA-Z0-9+/=]+-----END PUBLIC KEY-----\s*$/.test(
				pem.toString(),
			),
	);
	const key = createPublicKey(pem);
	requireValid(key.asymmetricKeyType === "ed25519");
	return key;
}

// The release key is distinct from the online account service's license key.
function verifyManifest(envelope, publicKey, platform) {
	requireValid(
		Object.hasOwn(targets, platform) &&
			exact(envelope, ["payload", "signature"]),
	);
	const encoded = decode(envelope.payload, 2048);
	const sig = decode(envelope.signature, 86);
	requireValid(
		sig.length === 64 &&
			verify(
				null,
				Buffer.from(envelope.payload),
				verificationKey(publicKey),
				sig,
			),
	);
	const claim = JSON.parse(encoded.toString("utf8"));
	requireValid(
		exact(claim, [
			"aud",
			"channel",
			"platform",
			"arch",
			"version",
			"name",
			"bytes",
			"sha256",
		]) &&
			claim.aud === "vodloot-desktop-update-v1" &&
			claim.channel === "beta" &&
			claim.platform === platform &&
			claim.arch === targets[platform].arch &&
			typeof claim.version === "string" &&
			versionPattern.test(claim.version) &&
			claim.name === `VODLoot-${claim.version}${targets[platform].suffix}` &&
			Number.isSafeInteger(claim.bytes) &&
			claim.bytes > 0 &&
			claim.bytes <= limit &&
			typeof claim.sha256 === "string" &&
			/^[0-9a-f]{64}$/.test(claim.sha256),
	);
	return Object.freeze(claim);
}

// Native HTTPS has no redirect following. Do not carry the device token in a
// URL, browser session, update file, exception message or progress report.
async function post(token, platform, binary, signal, consume) {
	if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
		throw failure("UPDATE_ACCESS");
	const body = JSON.stringify({ token, platform });
	const deadline = AbortSignal.timeout(binary ? 30 * 60 * 1000 : 15000);
	const stop = signal ? AbortSignal.any([deadline, signal]) : deadline;
	stop.throwIfAborted();
	const res = await new Promise((resolve, reject) => {
		const req = https.request(
			`${origin}/api/account/device/update${binary ? "/download" : ""}`,
			{
				method: "POST",
				agent: false,
				minVersion: "TLSv1.2",
				rejectUnauthorized: true,
				signal: stop,
				headers: {
					Origin: origin,
					"Content-Type": "application/json",
					"Content-Length": Buffer.byteLength(body),
					"Accept-Encoding": "identity",
					Accept: binary ? "application/octet-stream" : "application/json",
				},
			},
			resolve,
		);
		req.on("error", reject);
		req.setTimeout(45000, () => req.destroy(failure()));
		req.end(body);
	});
	try {
		if (res.statusCode === 401 || res.statusCode === 403)
			throw failure("UPDATE_ACCESS");
		if (!binary && res.statusCode === 204) return null;
		requireValid(
			res.statusCode === 200 &&
				!res.headers.location &&
				(!res.headers["content-encoding"] ||
					res.headers["content-encoding"] === "identity") &&
				res.headers["content-type"]?.split(";")[0].trim().toLowerCase() ===
					(binary ? "application/octet-stream" : "application/json"),
		);
		const result = await consume(res);
		stop.throwIfAborted();
		requireValid(res.complete);
		return result;
	} finally {
		res.destroy();
	}
}

async function readEnvelope(res) {
	const length = res.headers["content-length"];
	if (length !== undefined) requireValid(Number(length) <= envelopeLimit);
	const chunks = [];
	let bytes = 0;
	for await (const chunk of res) {
		bytes += chunk.length;
		requireValid(bytes <= envelopeLimit);
		chunks.push(chunk);
	}
	if (length !== undefined) requireValid(length === String(bytes));
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function privateFile(info) {
	return (
		info.isFile() &&
		info.nlink === 1 &&
		(process.platform === "win32" ||
			(info.uid === process.getuid() && !(info.mode & 0o077)))
	);
}

async function trustedFolder(path, existing = false) {
	if (!existing)
		await mkdir(path, { mode: 0o700 }).catch((err) => {
			if (err.code !== "EEXIST") throw err;
		});
	const info = await lstat(path);
	requireValid(
		info.isDirectory() &&
			(await realpath(path)) === path &&
			(process.platform === "win32" ||
				(info.uid === process.getuid() &&
					!(info.mode & (existing ? 0o022 : 0o077)))),
	);
}

async function verifyFile(path, update, signal) {
	const before = await lstat(path);
	requireValid(
		privateFile(before) &&
			before.size === update.bytes &&
			(await realpath(path)) === path,
	);
	const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
	try {
		const start = await file.stat();
		requireValid(
			privateFile(start) &&
				start.dev === before.dev &&
				start.ino === before.ino,
		);
		const hash = createHash("sha256");
		let bytes = 0;
		for await (const chunk of file.createReadStream({
			autoClose: false,
			signal,
		})) {
			bytes += chunk.length;
			requireValid(bytes <= update.bytes);
			hash.update(chunk);
		}
		const after = await lstat(path);
		requireValid(
			privateFile(after) &&
				start.dev === after.dev &&
				start.ino === after.ino &&
				start.mtimeMs === after.mtimeMs &&
				start.ctimeMs === after.ctimeMs &&
				bytes === update.bytes &&
				hash.digest("hex") === update.sha256,
		);
	} finally {
		await file.close();
	}
}

// The app is downloading an internet file outside the browser. Preserve the
// operating system's normal checks independently of our release signature.
async function markDownload(path, write) {
	if (process.platform === "win32") {
		const { writeFile, readFile } = require("node:fs/promises");
		const zone = `${path}:Zone.Identifier`;
		if (write)
			await writeFile(
				zone,
				`[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${origin}/\r\n`,
				{ flag: "wx" },
			);
		requireValid(/^ZoneId=3\r?$/m.test(await readFile(zone, "utf8")));
	} else if (process.platform === "darwin") {
		const run = require("node:util").promisify(
			require("node:child_process").execFile,
		);
		const attr = "com.apple.quarantine";
		const options = { timeout: 5000, maxBuffer: 4096 };
		if (write)
			await run(
				"/usr/bin/xattr",
				[
					"-w",
					attr,
					"0083;" +
						Math.floor(Date.now() / 1000).toString(16) +
						";VODLoot;" +
						randomUUID(),
					path,
				],
				options,
			);
		const { stdout } = await run("/usr/bin/xattr", ["-p", attr, path], options);
		requireValid(/^0083;[0-9a-f]+;VODLoot;[0-9a-f-]+\s*$/i.test(stdout));
	}
}

function createUpdater({
	publicKey,
	currentVersion,
	directory,
	platform = process.platform,
	arch = process.arch,
}) {
	const target = Object.keys(targets).find(
		(k) => targets[k].os === platform && targets[k].arch === arch,
	);
	requireValid(
		target &&
			typeof currentVersion === "string" &&
			versionPattern.test(currentVersion) &&
			isAbsolute(directory),
	);
	verificationKey(publicKey);
	const cache = join(directory, "Updates");
	async function folder() {
		await trustedFolder(directory, true);
		await trustedFolder(cache);
	}
	let latest,
		highest,
		device,
		busy = false;
	async function exclusive(operation) {
		if (busy) throw failure();
		busy = true;
		try {
			return await operation();
		} catch (err) {
			throw failure(
				["UPDATE_ACCESS", "UPDATE_ROLLBACK"].includes(err?.code)
					? err.code
					: undefined,
			);
		} finally {
			busy = false;
		}
	}
	async function prune(except) {
		await folder();
		for (const name of await readdir(cache)) {
			if (
				name === except ||
				!/^(?:VODLoot-\d+\.\d+\.\d+-(?:arm64\.dmg|x64\.exe)|\.partial-[0-9a-f-]{36})$/.test(
					name,
				)
			)
				continue;
			const path = join(cache, name);
			requireValid(privateFile(await lstat(path)));
			await unlink(path);
		}
	}
	async function check(token, signal) {
		latest = undefined;
		device = undefined;
		const envelope = await post(token, target, false, signal, readEnvelope);
		if (!envelope) return null;
		const candidate = verifyManifest(envelope, publicKey, target);
		if (compare(candidate.version, highest?.version ?? currentVersion) < 0)
			throw failure("UPDATE_ROLLBACK");
		if (highest && highest.version === candidate.version)
			requireValid(
				highest.sha256 === candidate.sha256 &&
					highest.bytes === candidate.bytes,
			);
		highest = candidate;
		if (candidate.version === currentVersion) {
			await prune();
			return null;
		}
		latest = candidate;
		device = createHash("sha256").update(token).digest("hex");
		const { version, name, bytes, sha256 } = candidate;
		return { version, name, bytes, sha256 };
	}
	async function verifiedPath(signal) {
		requireValid(latest);
		await folder();
		const path = join(cache, latest.name);
		await verifyFile(path, latest, signal);
		await markDownload(path, false);
		signal?.throwIfAborted();
		return path;
	}
	async function download(token, onProgress, signal) {
		requireValid(
			latest &&
				typeof token === "string" &&
				device === createHash("sha256").update(token).digest("hex"),
		);
		signal?.throwIfAborted();
		await prune(latest.name);
		const path = join(cache, latest.name);
		const cached = await lstat(path).catch((err) => {
			if (err.code !== "ENOENT") throw err;
		});
		if (cached) {
			requireValid(privateFile(cached));
			try {
				return await verifiedPath(signal);
			} catch {
				signal?.throwIfAborted();
				await unlink(path);
			}
		}
		const part = join(cache, `.partial-${randomUUID()}`);
		let created = false;
		try {
			await post(token, target, true, signal, async (res) => {
				requireValid(res.headers["content-length"] === String(latest.bytes));
				const file = await open(part, "wx", 0o600);
				created = true;
				try {
					const hash = createHash("sha256");
					let received = 0;
					for await (const chunk of res) {
						signal?.throwIfAborted();
						received += chunk.length;
						requireValid(received <= latest.bytes);
						hash.update(chunk);
						await file.writeFile(chunk);
						onProgress?.(received, latest.bytes);
					}
					requireValid(
						received === latest.bytes && hash.digest("hex") === latest.sha256,
					);
					await file.sync();
				} finally {
					await file.close();
				}
			});
			await folder();
			requireValid(privateFile(await lstat(part)));
			await markDownload(part, true);
			signal?.throwIfAborted();
			await rename(part, path);
			created = false;
			return await verifiedPath(signal);
		} finally {
			if (created) await unlink(part).catch(() => {});
		}
	}
	return {
		check: (token, signal) => exclusive(() => check(token, signal)),
		download: (token, onProgress, signal) =>
			exclusive(() => download(token, onProgress, signal)),
		verifiedPath: () => exclusive(() => verifiedPath()),
		clear: () =>
			exclusive(async () => {
				latest = undefined;
				device = undefined;
				await prune();
			}),
	};
}

module.exports = { createUpdater, verifyManifest };
