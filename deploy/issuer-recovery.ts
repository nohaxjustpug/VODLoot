// Operator-only helpers for the account issuer. Never read the application or
// billing environment to select destinations. Only a detached copy is restored.
import { createPrivateKey, createPublicKey } from "node:crypto";
import {
	closeSync,
	existsSync,
	fsyncSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statfsSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { accountDirectory, createAccounts } from "../server/accounts.ts";
import {
	generateBackupKey,
	readBackupKey,
	sealSnapshot,
	openSnapshot,
} from "../server/backup-envelope.ts";
import { readBackupMark, recordBackupMark } from "../server/backup-evidence.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import {
	backupWorkspace,
	restoreWorkspace,
} from "../server/workspace-backup.ts";

const accountKey = "accounts.key";
const issuerKey = "identity.key";
const accountArchive = "accounts.fcb";
const issuerArchive = "issuer.fcb";

function protectedItem(path: string, directory = false) {
	const st = lstatSync(path);
	if (
		realpathSync(path) !== path ||
		st.uid !== process.getuid?.() ||
		(directory
			? !st.isDirectory() || (st.mode & 0o777) !== 0o700
			: !st.isFile() || st.nlink !== 1 || (st.mode & 0o777) !== 0o600)
	) {
		throw Error("Use a private, unlinked item on protected storage.");
	}
}

export function checkPair(secret: string, pin: string) {
	protectedItem(secret);
	const bytes = readFileSync(secret);
	try {
		const key = createPrivateKey(bytes);
		if (
			key.asymmetricKeyType !== "ed25519" ||
			!createPublicKey(key).equals(createPublicKey(readFileSync(pin)))
		)
			throw Error(
				"Signing identity differs from the independently saved public key.",
			);
		return key;
	} finally {
		bytes.fill(0);
	}
}

function checkAccounts(data: string, fresh = false) {
	protectedItem(data, true);
	for (const name of ["accounts.sqlite", "owner.sqlite"])
		protectedItem(join(data, name));
	const db = new DatabaseSync(join(data, "accounts.sqlite"), {
		readOnly: true,
	});
	try {
		db.prepare("ATTACH DATABASE ? AS owner_auth").run(
			join(data, "owner.sqlite"),
		);
		db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
		if (
			db.prepare("PRAGMA user_version").get()?.user_version !== 7 ||
			db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
			db.prepare("PRAGMA owner_auth.integrity_check").get()?.integrity_check !==
				"ok" ||
			db.prepare("PRAGMA foreign_key_check").get() ||
			db.prepare("PRAGMA owner_auth.foreign_key_check").get() ||
			db
				.prepare(`SELECT user_id FROM owner_auth.desktop_devices WHERE NOT EXISTS
                     (SELECT 1 FROM users WHERE users.id=desktop_devices.user_id)
                     UNION ALL SELECT id FROM owner_auth.binding WHERE NOT EXISTS
                     (SELECT 1 FROM users WHERE users.id=binding.id) LIMIT 1`)
				.get()
		)
			throw Error("Issuer database integrity check failed.");
		const prohibited = [
			"projects",
			"usage",
			"recording_queue",
			"transcription_jobs",
			"publications",
			"subscriptions",
			"billing_events",
		];
		if (fresh)
			prohibited.push(
				"sessions",
				"access_codes",
				"tester_codes",
				"owner_auth.binding",
				"owner_auth.desktop_devices",
				"owner_auth.password_grants",
			);
		// Only fixed application table names are used here.
		if (
			prohibited.some((name) =>
				db.prepare(`SELECT 1 FROM ${name} LIMIT 1`).get(),
			)
		)
			throw Error(
				"Unexpected media, billing or restored authorizations in the private issuer.",
			);
		return {
			ownerBound: Boolean(db.prepare("SELECT 1 FROM owner_auth.binding").get()),
			accounts: Number(db.prepare("SELECT count(*) n FROM users").get()?.n),
			testers: Number(
				db.prepare("SELECT count(*) n FROM tester_grants").get()?.n,
			),
		};
	} finally {
		db.close();
	}
}

export function issuerStatus(base: string, now = Date.now()) {
	const data = join(base, "accounts"),
		identity = join(base, "identity");
	assertEncryptedVolume(data);
	assertEncryptedVolume(join(base, "identity"));
	checkPair(join(identity, "issuer.pem"), join(identity, "public.pem"));
	const disk = statfsSync(data);
	const backup = readBackupMark(data, "backup");
	const restore = readBackupMark(data, "restore");
	const proof = readBackupMark(join(base, "recovery"), "restore");
	return {
		...checkAccounts(data),
		diskReady: disk.bavail * disk.bsize >= 5 * 1024 ** 3,
		recentRestore:
			!!backup &&
			!!restore &&
			backup.id === restore.id &&
			proof?.id === backup.id &&
			backup.at <= restore.at &&
			restore.at <= now &&
			now - backup.at <= 86400000,
	};
}

function recoveryPath(base: string) {
	const work = join(base, "recovery");
	protectedItem(work, true);
	assertEncryptedVolume(work);
	return work;
}

export function createRecoveryKeys(root: string, base: string) {
	const work = recoveryPath(base);
	if (existsSync(join(work, "archives")))
		throw Error("Recover the existing keys before using this archive store.");
	const keys = join(work, "keys");
	// Never generate replacement keys into a previously initialized location.
	mkdirSync(keys, { mode: 0o700 });
	for (const name of [accountKey, issuerKey])
		generateBackupKey(root, [join(base, "accounts")], join(keys, name));
}

function sync(path: string) {
	const fd = openSync(path, "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

// A blank target on an independent encrypted machine is also supported.
// The caller must supply the public pin separately from the recovery archives.
export async function restoreIssuer(
	root: string,
	bundle: string,
	keys: string,
	pin: string,
	target: string,
	live?: string,
) {
	const parent = realpathSync(dirname(target));
	const resolved = resolve(target);
	if (
		join(parent, basename(target)) !== resolved ||
		existsSync(resolved) ||
		[root, bundle, keys, ...(live ? [live] : [])].some((path) => {
			const dir = realpathSync(path);
			return resolved === dir || resolved.startsWith(dir + sep);
		})
	)
		throw Error(
			"Use a fresh restore directory outside the checkout, keys, archive and live accounts.",
		);
	assertEncryptedVolume(parent);
	protectedItem(keys, true);
	protectedItem(bundle, true);
	for (const file of [issuerArchive, accountArchive])
		protectedItem(join(bundle, file));
	const key = readBackupKey(
		root,
		[bundle, ...(live ? [live] : [])],
		join(keys, issuerKey),
	);
	const stage = mkdtempSync(join(parent, ".vl-recovery-"));
	try {
		const secret = join(stage, "issuer.pem"),
			copy = join(stage, "accounts");
		await openSnapshot(join(bundle, issuerArchive), secret, key);
		const signingKey = checkPair(secret, pin);
		sync(secret);
		await restoreWorkspace(
			root,
			join(bundle, accountArchive),
			copy,
			live ?? join(stage, "absent"),
			{ keyFile: join(keys, accountKey) },
		);
		const api = createAccounts(
			accountDirectory(root, copy),
			Date.now,
			undefined,
			{ signingKey },
		);
		try {
			if (!api.licensing || api.billing.enabled || api.hasOwner())
				throw Error("Review the restored issuer mode and owner policy.");
		} finally {
			api.close();
		}
		const counts = checkAccounts(copy, true);
		// Reserve the target atomically. Do not replace any preexisting directory.
		mkdirSync(resolved, { mode: 0o700 });
		try {
			// Keep the staging area hidden until all checks have passed.
			renameSync(secret, join(resolved, "issuer.pem"));
			renameSync(copy, join(resolved, "accounts"));
			sync(resolved);
			sync(parent);
		} catch (error) {
			rmSync(resolved, { recursive: true, force: true });
			throw error;
		}
		return counts;
	} finally {
		key.fill(0);
		rmSync(stage, { recursive: true, force: true });
	}
}

export async function backupDrill(root: string, base: string) {
	const work = recoveryPath(base),
		keys = join(work, "keys"),
		data = join(base, "accounts");
	const pin = join(base, "identity", "public.pem"),
		secret = join(base, "identity", "issuer.pem");
	if (!issuerStatus(base).diskReady)
		throw Error("Free at least 5 GiB before making a backup.");
	protectedItem(keys, true);
	const archives = join(work, "archives");
	mkdirSync(archives, { recursive: true, mode: 0o700 });
	protectedItem(archives, true);
	const key = readBackupKey(root, [data, archives], join(keys, issuerKey));
	const bundle = mkdtempSync(join(archives, `issuer-${Date.now()}-`));
	const scratch = mkdtempSync(join(work, ".drill-"));
	try {
		const identity = join(bundle, issuerArchive);
		await sealSnapshot(secret, identity, key);
		sync(identity);
		await backupWorkspace(
			root,
			data,
			join(bundle, accountArchive),
			join(keys, accountKey),
		);
		sync(bundle);
		sync(archives);
		const counts = await restoreIssuer(
			root,
			bundle,
			keys,
			pin,
			join(scratch, "restored"),
			data,
		);
		const backup = readBackupMark(data, "backup");
		if (!backup || readBackupMark(data, "restore")?.id !== backup.id)
			throw Error("Backup evidence changed. Repeat the drill.");
		recordBackupMark(work, scratch, "restore", backup.id);
		return {
			bundle: basename(bundle),
			accounts: counts.accounts,
			testers: counts.testers,
		};
	} finally {
		key.fill(0);
		rmSync(scratch, { recursive: true, force: true });
	}
}
