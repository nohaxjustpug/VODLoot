// Standalone maintenance CLI. No listener, account actions or mail credentials.
// Use the key store to supply a dedicated 32-byte random key as hex on stdin.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	createCipheriv,
	createDecipheriv,
	createHash,
	randomBytes,
} from "node:crypto";
import {
	closeSync,
	constants,
	fstatSync,
	fsyncSync,
	linkSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	readSync,
	realpathSync,
	rmdirSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isatty } from "node:tty";

process.umask(0o077);
const names = ["forms.db", "passkeys.db"];
const maxDb = [32 * 1024 ** 2, 2 * 1024 ** 2];
const magic = Buffer.from("VODLoot-admin-1\0");
const maxBody = 4 + maxDb[0] + maxDb[1];
const maxFile = maxBody + magic.length + 12 + 8 + 16;
const uid = process.getuid?.();
const linux = process.platform === "linux";
const env = { PATH: "/usr/bin:/bin", LC_ALL: "C" };
const isolated = {
	timeout: 5000,
	env,
	stdio: ["pipe", "pipe", "ignore"],
	encoding: "utf8",
};

function privatePath(path, directory = false) {
	const st = lstatSync(path);
	assert.equal(realpathSync(path), path);
	assert.equal(st.uid, uid);
	assert.equal(st.mode & 0o7777, directory ? 0o700 : 0o600);
	assert(directory ? st.isDirectory() : st.isFile() && st.nlink === 1);
	return st;
}

// Only restore writes unencrypted SQLite files. Targets must be on a directly
// mounted LUKS volume or a FileVault volume. No environment overrides.
function protectedVolume(parent) {
	if (linux) {
		const device = execFileSync(
			"/usr/bin/findmnt",
			["-nro", "MAJ:MIN", "--target", parent],
			isolated,
		).trim();
		assert(/^\d+:\d+$/.test(device));
		const uuid = readFileSync(
			`/sys/dev/block/${device}/dm/uuid`,
			"utf8",
		).trim();
		assert(/^CRYPT-LUKS[12]-[0-9a-f]{32}-.+$/i.test(uuid));
	} else {
		const device = execFileSync("/bin/df", ["-P", parent], isolated)
			.split("\n")[1]
			?.match(/^\/dev\/(disk\d+(?:s\d+)*)\s/)?.[1];
		assert(device);
		const input = execFileSync(
			"/usr/sbin/diskutil",
			["info", "-plist", device],
			isolated,
		);
		const info = JSON.parse(
			execFileSync(
				"/usr/bin/plutil",
				["-convert", "json", "-o", "-", "--", "-"],
				{ ...isolated, input },
			),
		);
		assert(
			info.DeviceIdentifier === device &&
				info.FilesystemType === "apfs" &&
				info.FileVault === true,
		);
	}
}

function readKey() {
	// Accessing process.stdin can enable nonblocking I/O before the key store responds.
	assert(!isatty(0));
	const line = Buffer.alloc(66);
	try {
		let n = 0;
		while (n < line.length) {
			const read = readSync(0, line, n, line.length - n, null);
			if (!read) break;
			n += read;
		}
		assert(n === 64 || (n === 65 && line[64] === 10));
		const key = Buffer.from(line.toString("latin1", 0, 64), "hex");
		assert.equal(key.length, 32);
		return key;
	} finally {
		line.fill(0);
	}
}

// Python exposes SQLite's in-memory backup/serialize/deserialize APIs. The
// subprocess gets only the two databases, never the archive key or a script
// from a backup. Pin both read transactions before copying either database.
const sqlite = String.raw`
import hashlib, json, pathlib, sqlite3, struct, sys
assert sys.version_info >= (3,11)
def connect(path=":memory:"):
    db = sqlite3.connect(path, uri=True, timeout=4)
    db.execute("pragma trusted_schema=off")
    db.execute("pragma temp_store=memory")
    return db

def snapshot():
    live=[]
    for name in ["forms.db","passkeys.db"]:
        path=pathlib.Path(sys.argv[1])/name
        src=connect(path.as_uri()+"?mode=ro")
        src.execute("begin")
        src.execute("select count(*) from sqlite_schema").fetchone()
        assert src.execute("pragma journal_mode").fetchone()==("delete",)
        live.append(src)
    images=[]
    for src in live:
        dst=connect()
        src.backup(dst)
        images.append(dst)
    for src in live:
        src.close()
    copies=[]
    for db in images:
        db.execute("vacuum")
        copies.append(db.serialize())
        db.close()
    sys.stdout.buffer.write(struct.pack(">I",len(copies[0]))+copies[0]+copies[1])

def verify():
    raw=sys.stdin.buffer.read()
    size=struct.unpack(">I",raw[:4])[0]
    stores=[]
    # Ordered, whitespace-normalized DDL from admin-forms.ts and admin-passkeys.ts.
    # A migration requires review before accepting a new version for restoration.
    schema=["cd794522b961f21e362e4f50122d4c5e29e1deb9d62b3784707eeda8a24994a0",
            "c8a43a021f065d2a4348273d72faff24e5f8a71b7c8a38323cdba0fecbaff15f"]
    for image, expected in zip((raw[4:4+size],raw[4+size:]),schema):
        db=connect()
        db.deserialize(image)
        db.execute("pragma query_only=on")
        definitions=db.execute("select sql from sqlite_schema where sql is not null order by name")
        ddl="\n".join(" ".join(row[0].split()) for row in definitions)
        assert hashlib.sha256(ddl.encode()).hexdigest()==expected
        assert db.execute("pragma integrity_check").fetchall()==[("ok",)]
        assert db.execute("pragma foreign_key_check").fetchone() is None
        stores.append(db)
    forms, keys = stores
    assert keys.execute("""select count(*) from owner_passkey where slot=1
        and length(handle)>0 and length(id)>0 and length(publicKey)>0
        and counter between 0 and 4294967295""").fetchone()==(1,)
    assert forms.execute("select length(removalKey) from inbox where id=1").fetchone()==(32,)
    assert forms.execute("""select 1 from invite_mail m left join requests r on r.id=m.requestId
        where r.id is null or r.program!='testers' or r.consent!=1 or m.started<=0
        or (m.state='sent' and (r.sentAt is null or r.sentAt<=0)) limit 1""").fetchone() is None
    requests,sent = forms.execute("select count(*),count(sentAt) from requests").fetchone()
    print(json.dumps(dict(requests=requests,sent=sent,passkeys=1)))

if len(sys.argv)==2: snapshot()
else: verify()
`;
function database(input, data) {
	const python = linux
		? "/usr/bin/python3"
		: "/Library/Frameworks/Python.framework/Versions/3.13/bin/python3";
	return execFileSync(
		python,
		["-I", "-S", "-B", "-c", sqlite, ...(data ? [data] : [])],
		{
			...isolated,
			timeout: 45000,
			encoding: "buffer",
			maxBuffer: maxBody,
			input,
		},
	);
}

function split(body) {
	const size = body.readUInt32BE();
	const parts = [body.subarray(4, 4 + size), body.subarray(4 + size)];
	for (const [index, part] of parts.entries()) {
		assert(part.length >= 512 && part.length <= maxDb[index]);
		assert.equal(part.subarray(0, 16).toString(), "SQLite format 3\0");
	}
	return parts;
}

function seal(key, data) {
	privatePath(data, true);
	for (const [i, name] of names.entries()) {
		const file = join(data, name);
		const { size } = privatePath(file);
		assert(size >= 512 && size <= maxDb[i]);
		for (const suffix of ["-journal", "-wal", "-shm"]) {
			if (lstatSync(file + suffix, { throwIfNoEntry: false }))
				privatePath(file + suffix);
		}
	}
	const header = Buffer.concat([magic, randomBytes(12), Buffer.alloc(8)]);
	header.writeBigUInt64BE(BigInt(Date.now()), magic.length + 12);
	const body = database(undefined, data);
	try {
		split(body);
		const aes = createCipheriv(
			"aes-256-gcm",
			key,
			header.subarray(magic.length, magic.length + 12),
			{ authTagLength: 16 },
		);
		aes.setAAD(header);
		return Buffer.concat([
			header,
			aes.update(body),
			aes.final(),
			aes.getAuthTag(),
		]);
	} finally {
		body.fill(0);
	}
}

function loadArchive(path) {
	const expected = privatePath(path);
	const fd = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		const stat = fstatSync(fd);
		assert(
			stat.ino === expected.ino &&
				stat.dev === expected.dev &&
				stat.size <= maxFile,
		);
		const bytes = readFileSync(fd);
		assert.equal(bytes.length, stat.size);
		return bytes;
	} finally {
		closeSync(fd);
	}
}

function syncDir(path) {
	const fd = openSync(path, "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

function restore(folder, parts) {
	const parent = dirname(folder);
	privatePath(parent, true);
	protectedVolume(parent);
	mkdirSync(folder, { mode: 0o700 });
	const created = [];
	try {
		for (const [i, name] of names.entries()) {
			const path = join(folder, name);
			const fd = openSync(path, "wx", 0o600);
			created.push(path);
			try {
				writeFileSync(fd, parts[i]);
				fsyncSync(fd);
			} finally {
				closeSync(fd);
			}
			privatePath(path);
			assert(readFileSync(path).equals(parts[i]));
		}
		syncDir(folder);
		syncDir(parent);
	} catch (error) {
		for (const file of created) unlinkSync(file);
		rmdirSync(folder);
		throw error;
	}
}
function check(key, bytes, target) {
	assert(
		bytes.length <= maxFile && bytes.subarray(0, magic.length).equals(magic),
	);
	const header = bytes.subarray(0, magic.length + 20);
	const aes = createDecipheriv(
		"aes-256-gcm",
		key,
		header.subarray(magic.length, magic.length + 12),
		{ authTagLength: 16 },
	);
	aes.setAAD(header);
	aes.setAuthTag(bytes.subarray(-16));
	const body = aes.update(bytes.subarray(header.length, -16));
	try {
		assert.equal(aes.final().length, 0);
		const when = Number(header.readBigUInt64BE(magic.length + 12));
		assert(
			Number.isSafeInteger(when) && when > 0 && when <= Date.now() + 300000,
		);
		const parts = split(body);
		const counts = JSON.parse(database(body).toString("utf8"));
		if (target) restore(target, parts);
		return {
			version: 1,
			when,
			...counts,
			sha256: createHash("sha256").update(bytes).digest("hex"),
		};
	} finally {
		body.fill(0);
	}
}

function main() {
	assert((linux || process.platform === "darwin") && uid > 0);
	const [action, first, second, ...extra] = process.argv.slice(2);
	assert(
		first && !extra.length && ["backup", "verify", "restore"].includes(action),
	);
	assert(action === "verify" ? second === undefined : second);
	const backup = action === "backup";
	const archive = resolve(backup ? second : first);
	const parent = dirname(archive);
	privatePath(parent, true);
	const key = readKey();
	try {
		if (!backup)
			return check(key, loadArchive(archive), second && resolve(second));
		assert(!lstatSync(archive, { throwIfNoEntry: false }));
		const encrypted = seal(key, resolve(first));
		const temp = mkdtempSync(join(parent, ".sealing-"));
		const stage = join(temp, "admin");
		try {
			writeFileSync(stage, encrypted, { mode: 0o600, flag: "wx", flush: true });
			const report = check(key, loadArchive(stage));
			linkSync(stage, archive);
			return report;
		} finally {
			if (lstatSync(stage, { throwIfNoEntry: false })) unlinkSync(stage);
			rmdirSync(temp);
			syncDir(parent);
		}
	} finally {
		key.fill(0);
	}
}
try {
	console.log(JSON.stringify(main()));
} catch {
	// Never forward SQL, key material, filenames, request values or child output.
	console.error(
		"Admin recovery failed. Check the key, protected paths, schema and archive integrity.",
	);
	process.exitCode = 1;
}
