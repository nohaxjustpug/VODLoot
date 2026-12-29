import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, statfs } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, normalize } from "node:path";
import { pipeline } from "node:stream/promises";
import { byteRange } from "../server/byte-range.ts";
import { windowsProbe } from "../server/windows-storage.ts";
import { maxRecordingBytes } from "../src/recording-limits.ts";

const types = new Map([
	[".mp4", "video/mp4"],
	[".m4v", "video/mp4"],
	[".mov", "video/quicktime"],
	[".webm", "video/webm"],
]);
const windows = process.platform === "win32";
const invalid = () =>
	Error("Choose a local MP4, M4V, MOV or WebM video up to 32 GiB.");
const keyFor = (id, role) =>
	typeof id === "string" &&
	/^[A-Za-z0-9_-]{1,80}$/.test(id) &&
	(role === "source" || role === "background")
		? `${id}:${role}`
		: null;

function videoType(file) {
	if (
		typeof file !== "string" ||
		!isAbsolute(file) ||
		normalize(file) !== file ||
		/\p{Cc}/u.test(file) ||
		/^[/\\]{2}/.test(file)
	)
		throw invalid();
	if (windows) {
		if (
			!/^[a-z]:\\[^:]+$/i.test(file) ||
			/(?:^|\\)(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|\\|$)|[. ]\\/i.test(
				file,
			)
		)
			throw invalid();
	} else if (/^\/(?:net|Network|dev|proc|sys)(?:\/|$)/.test(file))
		throw invalid();
	const type = types.get(extname(file).toLowerCase());
	if (!type) throw invalid();
	return type;
}

// Drive letters can refer to shares. Check every parent for junctions and
// reparse points. The fixed script receives the path through the environment.
const driveCheck = `
$path = $env:VODLOOT_PROBE_INPUT
$root = [IO.Path]::GetPathRoot($path)
if ([IO.DriveInfo]::new($root).DriveType -notin @("Fixed","Removable")) { throw "drive" }
$entry = $root
foreach ($part in $path.Substring($root.Length).Split([char]92)) {
  $entry = [IO.Path]::Combine($entry, $part)
  if ([IO.File]::GetAttributes($entry) -band [IO.FileAttributes]::ReparsePoint) { throw "redirect" }
}
"local"`;
async function verifyLocal(file, initial) {
	const { type } = await statfs(file);
	if (process.platform === "darwin") {
		// The kernel assigns Darwin filesystem IDs at boot. Identify APFS
		// using the system volume rather than hardcoding a numeric type.
		if (type === (await statfs("/")).type) return;
		// A removable ExFAT or HFS+ disk must identify as a disk device.
		// Ask macOS about the open directory, keeping paths out of argv.
		if (!file.startsWith("/Volumes/")) throw invalid();
		const dir = await open(
			dirname(file),
			constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
		);
		try {
			if ((await dir.stat({ bigint: true })).dev !== initial.dev)
				throw invalid();
			const device = execFileSync("/usr/bin/stat", ["-f", "%Sd"], {
				stdio: [dir.fd, "pipe", "ignore"],
				encoding: "utf8",
				timeout: 3000,
				maxBuffer: 256,
			}).trim();
			if (!/^disk\d+(?:s\d+)*$/.test(device)) throw invalid();
		} finally {
			await dir.close();
		}
	} else if (
		![
			0xef53, 0x58465342, 0x9123683e, 0x01021994, 0x794c7630, 0x2fc12fc1,
		].includes(type >>> 0)
	)
		throw invalid();
}

function sameFile(a, b) {
	return (
		a.dev === b.dev &&
		a.ino === b.ino &&
		a.size === b.size &&
		a.mtimeNs === b.mtimeNs &&
		a.ctimeNs === b.ctimeNs
	);
}

async function stablePath(file, initial) {
	const actual = await realpath(file);
	if (windows ? actual.toLowerCase() !== file.toLowerCase() : actual !== file)
		throw invalid();
	const stat = await lstat(file, { bigint: true });
	if (
		!stat.isFile() ||
		stat.nlink !== 1n ||
		stat.size <= 0n ||
		stat.size > BigInt(maxRecordingBytes) ||
		(initial && !sameFile(initial, stat))
	)
		throw invalid();
	return stat;
}

function looksLikeVideo(sample, type) {
	if (sample.length < 12) return false;
	if (type === "video/webm")
		return (
			sample.readUInt32BE(0) === 0x1a45dfa3 &&
			sample.subarray(0, 256).includes("webm")
		);
	const box = sample.toString("latin1", 4, 8);
	const length = sample.readUInt32BE(0);
	if (box === "ftyp") {
		if (length < 16 || length > sample.length || length % 4 !== 0) return false;
		// ISO base media is also used by still images and audio files.
		return !/^(avif|avis|heic|heix|mif1|M4A |M4B )$/.test(
			sample.toString("latin1", 8, 12),
		);
	}
	return (
		type === "video/quicktime" &&
		["wide", "moov", "mdat"].includes(box) &&
		(length === 1 || length >= 8)
	);
}

// Byte-identical to identifySource in src/cut-draft.ts. Short files are
// deliberately sampled three times. Never load an entire long recording.
async function fingerprint(handle, size, type) {
	const chunk = 65536;
	const hash = createHash("sha256");
	const sample = Buffer.alloc(Math.min(size, chunk));
	for (const start of [
		0,
		Math.max(0, Math.floor((size - chunk) / 2)),
		Math.max(0, size - chunk),
	]) {
		let offset = 0;
		while (offset < sample.length) {
			const { bytesRead } = await handle.read(
				sample,
				offset,
				sample.length - offset,
				start + offset,
			);
			if (!bytesRead) throw invalid();
			offset += bytesRead;
		}
		if (start === 0 && !looksLikeVideo(sample, type)) throw invalid();
		hash.update(sample);
	}
	return hash.digest("hex");
}

// Avoid a PowerShell launch on each Chromium seek. Bind the successful
// device check to the exact entry and its process-local filesystem identity.
// A restored link has no cached identity until its first verified open.
const verified = new WeakMap();
async function withVideo(file, visit, entry) {
	const type = videoType(file);
	const cached = verified.get(entry);
	if (windows && !cached && windowsProbe(driveCheck, file) !== "local")
		throw invalid();
	const initial = await stablePath(file, cached);
	if (!windows && !cached) await verifyLocal(file, initial);
	const handle = await open(
		file,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		if (!sameFile(initial, await handle.stat({ bigint: true })))
			throw invalid();
		const size = Number(initial.size);
		const digest = await fingerprint(handle, size, type);
		await stablePath(file, initial);
		if (!sameFile(initial, await handle.stat({ bigint: true })))
			throw invalid();
		const metadata = {
			file,
			name: basename(file),
			size,
			fingerprint: digest,
			modified: String(initial.mtimeNs),
		};
		if (
			entry &&
			(!matches(metadata, entry) || metadata.modified !== entry.modified)
		)
			throw invalid();
		verified.set(entry ?? metadata, initial);
		return await visit(handle, type, metadata);
	} finally {
		await handle.close();
	}
}

const headers = {
	"Cache-Control": "no-store",
	"X-Content-Type-Options": "nosniff",
	"Cross-Origin-Resource-Policy": "same-origin",
	"Content-Security-Policy": "default-src 'none'; sandbox",
};
const matches = (a, b) => a.size === b.size && a.fingerprint === b.fingerprint;

export function mediaLinks(slot) {
	const links = new Map();
	const pending = new Map();
	try {
		const saved = slot.load();
		if (saved) {
			for (const [key, entry] of JSON.parse(saved.toString("utf8"))) {
				const [id, role] = key.split(":");
				if (
					key !== keyFor(id, role) ||
					entry.name !== basename(entry.file) ||
					!Number.isSafeInteger(entry.size) ||
					entry.size < 1 ||
					entry.size > maxRecordingBytes ||
					!/^[a-f0-9]{64}$/.test(entry.fingerprint) ||
					typeof entry.modified !== "string"
				)
					throw invalid();
				videoType(entry.file);
				links.set(key, entry);
			}
		}
	} catch {
		throw Error("Cannot read saved video links.");
	}
	function save(next) {
		try {
			slot.save(Buffer.from(JSON.stringify([...next])));
		} catch {
			throw Error("Cannot save video links.");
		}
	}
	async function link(id, role, file) {
		const key = keyFor(id, role);
		if (!key) throw invalid();
		const request = Symbol();
		pending.set(key, request);
		try {
			const entry = await withVideo(
				file,
				(_handle, _type, metadata) => metadata,
			).catch(() => {
				throw invalid();
			});
			if (pending.get(key) !== request) throw Error("Video selection changed.");
			const old = links.get(key);
			if (role === "source" && old && !matches(old, entry))
				throw Error("Choose the original recording for this project.");
			save(new Map(links).set(key, entry));
			links.set(key, entry);
			return true;
		} finally {
			if (pending.get(key) === request) pending.delete(key);
		}
	}
	function forget(id, role) {
		const keys = (role === undefined ? ["source", "background"] : [role]).map(
			(item) => keyFor(id, item),
		);
		const next = new Map(links);
		for (const key of keys) {
			pending.delete(key);
			next.delete(key);
		}
		if (next.size === links.size) return false;
		save(next);
		for (const key of keys) links.delete(key);
		return true;
	}
	function lookup(id, role) {
		const entry = links.get(keyFor(id, role));
		if (!entry) return null;
		const { name, size, fingerprint } = entry;
		return { name, size, fingerprint };
	}
	async function stream(id, role, req, res) {
		function empty(code, extra = {}) {
			res.writeHead(code, { ...headers, ...extra, "Content-Length": 0 });
			res.end();
		}
		if (req.method !== "GET" && req.method !== "HEAD")
			return empty(405, { Allow: "GET, HEAD" });
		const key = keyFor(id, role);
		const entry = links.get(key);
		if (!entry) return empty(404);
		try {
			await withVideo(
				entry.file,
				async (handle, type) => {
					if (links.get(key) !== entry) return empty(404);
					const { size } = entry;
					const range = req.headers.range;
					const span = byteRange(range, size);
					if (!span) return empty(416, { "Content-Range": `bytes */${size}` });
					const [start, end] = span;
					const partial = range !== undefined;
					if (res.destroyed) return;
					res.writeHead(partial ? 206 : 200, {
						...headers,
						"Accept-Ranges": "bytes",
						"Content-Type": type,
						"Content-Length": end - start + 1,
						...(partial
							? { "Content-Range": `bytes ${start}-${end}/${size}` }
							: {}),
					});
					if (req.method === "HEAD") {
						res.end();
						return;
					}
					await pipeline(
						handle.createReadStream({ start, end, autoClose: false }),
						res,
					);
				},
				entry,
			);
		} catch {
			if (res.destroyed) return;
			if (res.headersSent) res.destroy();
			else empty(404);
		}
	}
	return { link, forget, lookup, stream };
}
