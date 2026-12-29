import {
	createCipheriv,
	createDecipheriv,
	randomBytes,
	randomUUID,
} from "node:crypto";
import {
	existsSync,
	lstatSync,
	readFileSync,
	realpathSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	desktopSnapshotLimit,
	readLegacyDesktop,
} from "../server/desktop-snapshot.ts";

function verify(file, limit, dir = false) {
	const stat = lstatSync(file);
	if (
		(dir
			? !stat.isDirectory()
			: !stat.isFile() || stat.nlink !== 1 || stat.size > limit) ||
		(process.platform !== "win32" &&
			(stat.uid !== process.getuid() || stat.mode & 0o077)) ||
		realpathSync.native(file) !== file
	)
		throw Error("Invalid workspace entry.");
}
export function protectedStore(home, key) {
	if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key))
		throw Error("Invalid workspace key.");
	verify(home, 0, true);
	const secret = Buffer.from(key, "hex");
	function slot(name, limit) {
		const path = join(home, `${name}.vls`);
		const aad = Buffer.from(`vodloot.desktop.v1/${name}`);
		function load() {
			if (!existsSync(path)) return;
			verify(path, limit + 28);
			const data = readFileSync(path);
			if (data.length < 28) throw Error("Truncated workspace.");
			const cipher = createDecipheriv(
				"aes-256-gcm",
				secret,
				data.subarray(0, 12),
			);
			cipher.setAAD(aad);
			cipher.setAuthTag(data.subarray(12, 28));
			return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
		}
		function save(value) {
			if (!Buffer.isBuffer(value) || value.length > limit)
				throw Error("Invalid workspace size.");
			if (existsSync(path)) verify(path, limit + 28);
			const iv = randomBytes(12);
			const cipher = createCipheriv("aes-256-gcm", secret, iv);
			cipher.setAAD(aad);
			const data = Buffer.concat([cipher.update(value), cipher.final()]);
			const staging = join(home, `.${randomUUID()}.vls`);
			writeFileSync(staging, Buffer.concat([iv, cipher.getAuthTag(), data]), {
				mode: 0o600,
				flag: "wx",
				flush: true,
			});
			renameSync(staging, path);
		}
		return { load, save };
	}
	const profile = slot("credentials", 64);
	const activation = slot("activation", 16384);
	const records = slot("projects", desktopSnapshotLimit);
	const prior = join(home, "device.key");
	const priorActivation = join(home, "activation.json");
	const legacy = join(home, "projects", "accounts.sqlite");
	if (!profile.load()) {
		if (
			existsSync(join(home, "projects.vls")) ||
			existsSync(join(home, "activation.vls"))
		)
			throw Error("Missing profile.");
		if (existsSync(prior)) verify(prior, 64);
		else if (existsSync(legacy) || existsSync(priorActivation))
			throw Error("Missing legacy profile.");
		const credential = existsSync(prior)
			? readFileSync(prior)
			: Buffer.from(randomBytes(32).toString("hex"));
		if (!/^[0-9a-f]{64}$/.test(credential.toString("utf8")))
			throw Error("Invalid profile.");
		profile.save(credential);
	}
	const password = profile.load().toString("utf8");
	if (!/^[0-9a-f]{64}$/.test(password)) throw Error("Invalid profile.");
	if (!activation.load() && existsSync(priorActivation)) {
		verify(priorActivation, 16384);
		activation.save(readFileSync(priorActivation));
	}
	function load() {
		const stored = records.load();
		if (stored || !existsSync(legacy)) return stored;
		verify(join(home, "projects"), 0, true);
		verify(legacy, 256 * 1024 ** 2);
		for (const suffix of ["-wal", "-shm", "-journal"])
			if (existsSync(legacy + suffix)) verify(legacy + suffix, 256 * 1024 ** 2);
		const db = new DatabaseSync(legacy, { readOnly: true });
		try {
			db.exec(
				"PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY;",
			);
			const archive = readLegacyDesktop(db);
			records.save(archive);
			return archive;
		} finally {
			db.close();
		}
	}
	return {
		password,
		activation,
		records: { load, save: records.save },
		media: slot("media", 4 * 1024 ** 2),
		styles: slot("styles", 1024 ** 2),
	};
}
