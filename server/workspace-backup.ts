import {
	closeSync,
	fsyncSync,
	linkSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	realpathSync,
	rmdirSync,
	rmSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { accountDirectory, createAccounts } from "./accounts.ts";
import {
	openSnapshot,
	readBackupKey,
	sealSnapshot,
} from "./backup-envelope.ts";
import { readBackupMark, recordBackupMark } from "./backup-evidence.ts";
import { billingSchema } from "./billing.ts";
import { assertEncryptedVolume } from "./encrypted-volume.ts";
import { interruptRestoredTranscriptions } from "./transcription-jobs.ts";

const databaseName = "accounts.sqlite";

function inside(path: string, directory: string) {
	return path === directory || path.startsWith(directory + sep);
}

function outsideCheckout(path: string, root: string) {
	const absolute = resolve(path);
	const actual = join(realpathSync(dirname(absolute)), basename(absolute));
	if (inside(actual, realpathSync(root)))
		throw new Error("Use a private path outside the application checkout.");
	return actual;
}

function checkDestination(path: string) {
	if (lstatSync(path, { throwIfNoEntry: false }))
		throw new Error(
			"Choose a new destination. The requested path already exists.",
		);
	let directory = dirname(path);
	while (dirname(directory) !== directory) {
		if (lstatSync(join(directory, databaseName), { throwIfNoEntry: false }))
			throw new Error(
				"Choose a destination outside private workspace directories.",
			);
		directory = dirname(directory);
	}
}

function syncPath(path: string) {
	const fd = openSync(path, "r");
	try {
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

function version(db: DatabaseSync) {
	return Number(db.prepare("PRAGMA user_version").get()?.user_version);
}

function schema(db: DatabaseSync) {
	return db
		.prepare(
			"SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name",
		)
		.all();
}

// Compare to the app's own migrations, including constraints, indexes and triggers.
function validateSnapshot(db: DatabaseSync, reference: DatabaseSync) {
	const sourceVersion = version(db);
	if (sourceVersion < 1 || sourceVersion > version(reference))
		throw new Error("Unsupported VODLoot database version.");
	// A v5 backup must match the original subscriptions table exactly, before
	// the Pro migration added its tier column. Never relax the schema check.
	let baseline = schema(reference);
	if (sourceVersion === 5) {
		const previous = new DatabaseSync(":memory:");
		try {
			previous.exec(billingSchema);
			const original = schema(previous).find(
				(row) => row.tbl_name === "subscriptions",
			);
			if (!original) throw Error("Missing v5 subscription schema.");
			baseline = baseline.map((row) =>
				row.tbl_name === "subscriptions" ? original : row,
			);
		} finally {
			previous.close();
		}
	}
	const expected = baseline.filter((row) => {
		if (row.tbl_name === "desktop_usage" || row.tbl_name === "owner_feedback")
			return sourceVersion >= 7;
		if (
			["tester_grants", "tester_codes", "publications"].includes(
				String(row.tbl_name),
			)
		)
			return sourceVersion >= 6;
		if (row.tbl_name === "subscriptions" || row.tbl_name === "billing_events")
			return sourceVersion >= 5;
		if (row.tbl_name === "access_codes") return sourceVersion >= 2;
		if (row.tbl_name === "recording_queue") return sourceVersion >= 4;
		if (row.tbl_name === "transcription_jobs") return sourceVersion >= 3;
		return true;
	});
	if (JSON.stringify(schema(db)) !== JSON.stringify(expected))
		throw new Error("Database schema does not match a VODLoot workspace.");
	const checks = db.prepare("PRAGMA integrity_check").all();
	if (
		checks.length !== 1 ||
		checks[0]?.integrity_check !== "ok" ||
		db.prepare("PRAGMA foreign_key_check").get()
	)
		throw new Error("Workspace integrity or foreign-key validation failed.");
	return sourceVersion;
}

async function prepareCopy(source: string, stage: string) {
	if (!lstatSync(source).isFile())
		throw new Error("Choose a regular VODLoot database file.");
	const staged = join(stage, databaseName);
	closeSync(openSync(staged, "wx", 0o600));
	const input = new DatabaseSync(source, { readOnly: true });
	try {
		// SQLite's online backup copies a consistent committed image, including WAL pages.
		await backup(input, staged);
	} finally {
		input.close();
	}
	const referenceDir = join(stage, "schema");
	createAccounts(referenceDir).close();
	const reference = new DatabaseSync(join(referenceDir, databaseName), {
		readOnly: true,
	});
	const copy = new DatabaseSync(staged);
	try {
		copy.exec(
			"PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA foreign_keys=ON",
		);
		const current = validateSnapshot(copy, reference);
		copy.exec(
			"PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; BEGIN IMMEDIATE",
		);
		copy.exec("DELETE FROM sessions");
		if (current >= 2) copy.exec("DELETE FROM access_codes");
		if (current >= 5)
			copy.exec(
				"UPDATE subscriptions SET status='pending',ends_at=NULL,revision=revision+1 WHERE mode='stripe-test' AND status NOT IN ('expired','canceled')",
			);
		if (current >= 4) copy.exec("DELETE FROM recording_queue");
		if (current >= 3) interruptRestoredTranscriptions(copy);
		copy.exec("COMMIT");
		// Rebuild the detached file without free pages or stale credentials.
		copy.exec("VACUUM");
		validateSnapshot(copy, reference);
	} finally {
		copy.close();
		reference.close();
	}
	syncPath(staged);
	return staged;
}

function workspaceScratch(directory: string) {
	const work = join(directory, "recording-work");
	mkdirSync(work, { recursive: true, mode: 0o700 });
	if (!lstatSync(work).isDirectory() || lstatSync(work).mode & 0o077)
		throw new Error("Use a private recording work directory.");
	assertEncryptedVolume(work);
	return mkdtempSync(join(work, ".firstcut-backup-"));
}

export async function backupWorkspace(
	root: string,
	sourceDir: string,
	target: string,
	keyFile = process.env.FIRSTCUT_BACKUP_KEY_FILE,
) {
	const source = accountDirectory(root, realpathSync(sourceDir));
	const output = outsideCheckout(target, root);
	if (inside(output, source))
		throw new Error("Keep backups outside the live data directory.");
	checkDestination(output);
	if (
		["-wal", "-shm", "-journal"].some((suffix) =>
			lstatSync(output + suffix, { throwIfNoEntry: false }),
		)
	)
		throw new Error(
			"Choose a fresh backup name without existing SQLite sidecar files.",
		);
	assertEncryptedVolume(source);
	const key = readBackupKey(root, [source, dirname(output)], keyFile);
	const stage = workspaceScratch(source);
	try {
		const copy = await prepareCopy(join(source, databaseName), stage);
		const archive = mkdtempSync(join(dirname(output), ".firstcut-sealed-"));
		try {
			const sealed = join(archive, "archive");
			const id = await sealSnapshot(copy, sealed, key);
			await openSnapshot(sealed, join(stage, "verified.sqlite"), key);
			syncPath(sealed);
			linkSync(sealed, output);
			syncPath(dirname(output));
			recordBackupMark(source, stage, "backup", id);
		} finally {
			rmSync(archive, { recursive: true, force: true });
		}
	} finally {
		key.fill(0);
		rmSync(stage, { recursive: true, force: true });
	}
}

export async function restoreWorkspace(
	root: string,
	snapshot: string,
	target: string,
	liveDir = process.env.FIRSTCUT_ACCOUNT_DIR ||
		resolve(root, "..", ".firstcut-private"),
	options: { legacy?: boolean; keyFile?: string } = {},
) {
	const source = outsideCheckout(snapshot, root);
	const output = outsideCheckout(target, root);
	if (
		lstatSync(liveDir, { throwIfNoEntry: false }) &&
		inside(output, realpathSync(liveDir))
	)
		throw new Error("Restore into a new directory outside the live workspace.");
	checkDestination(output);
	assertEncryptedVolume(dirname(output));
	const key = options.legacy
		? null
		: readBackupKey(
				root,
				[
					dirname(source),
					...(lstatSync(liveDir, { throwIfNoEntry: false }) ? [liveDir] : []),
				],
				options.keyFile,
			);
	if (options.legacy) assertEncryptedVolume(source);
	const stage = mkdtempSync(join(dirname(output), ".firstcut-restore-"));
	try {
		const plain = key ? join(stage, "authenticated.sqlite") : source;
		const id = key ? await openSnapshot(source, plain, key) : null;
		const copy = await prepareCopy(plain, stage);
		// Reserve a fresh directory before publishing the validated database.
		mkdirSync(output, { mode: 0o700 });
		try {
			linkSync(copy, join(output, databaseName));
		} catch (error) {
			try {
				rmdirSync(output);
			} catch {
				/* Another writer may have claimed it. */
			}
			throw error;
		}
		syncPath(output);
		syncPath(dirname(output));
		if (id && readBackupMark(liveDir, "backup")?.id === id) {
			const evidenceStage = workspaceScratch(liveDir);
			try {
				recordBackupMark(liveDir, evidenceStage, "restore", id);
			} finally {
				rmSync(evidenceStage, { recursive: true, force: true });
			}
		}
	} finally {
		key?.fill(0);
		rmSync(stage, { recursive: true, force: true });
	}
}
