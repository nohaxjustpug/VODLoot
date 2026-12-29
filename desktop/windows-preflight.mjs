// Run from the Windows checkout with Node 24.x. No install, network access,
// privilege changes or account data. Only the temporary test folder is used.
import assert from "node:assert/strict";
import { once } from "node:events";
import {
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	unlinkSync,
} from "node:fs";
import { createServer, get } from "node:https";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	assertWindowsStorage,
	windowsProcessStart,
} from "../server/windows-storage.ts";
import { windowsIdentity } from "./windows-identity.mjs";

assert(
	process.platform === "win32" &&
		process.arch === "x64" &&
		process.env.LOCALAPPDATA,
	"Run on Windows x64 using a standard user account.",
);
const root = mkdtempSync(
	join(process.env.LOCALAPPDATA, "VODLoot Windows check "),
);
try {
	assertWindowsStorage(root);
	const testPath = join(root, "Desktop test");
	mkdirSync(testPath);
	const database = new DatabaseSync(join(testPath, "temporary.sqlite"));
	try {
		database.exec(
			"PRAGMA journal_mode=WAL; CREATE TABLE verification(id INTEGER PRIMARY KEY); INSERT INTO verification VALUES(1)",
		);
		assert.equal(
			database.prepare("PRAGMA integrity_check").get().integrity_check,
			"ok",
		);
		assertWindowsStorage(testPath);
	} finally {
		database.close();
	}
	const link = join(root, "junction");
	symlinkSync(testPath, link, "junction");
	try {
		assert.throws(() => assertWindowsStorage(root), /private, encrypted/);
	} finally {
		unlinkSync(link);
	}
	assert.match(windowsProcessStart(process.pid), /^\d{15,20}$/);
	console.log(
		"PASS private BitLocker storage, SQLite journal, junction refusal and worker identity",
	);
	const identity = windowsIdentity();
	const other = windowsIdentity();
	const server = createServer(identity, (_req, res) =>
		res.writeHead(204).end(),
	);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	try {
		const read = (ca) =>
			new Promise((resolve, reject) => {
				const request = get(
					`https://127.0.0.1:${server.address().port}/`,
					{
						agent: false,
						ca,
						rejectUnauthorized: true,
						signal: AbortSignal.timeout(5000),
					},
					(res) => {
						res.resume();
						resolve(res.statusCode);
					},
				);
				request.once("error", reject);
			});
		assert.equal(await read(identity.cert), 204);
		await assert.rejects(read(other.cert), /certificate|self.signed/i);
		console.log(
			"PASS HTTPS on localhost accepted the current identity and rejected another",
		);
	} finally {
		const done = once(server, "close");
		server.close();
		await done;
	}
} finally {
	rmSync(root, { recursive: true, force: true });
}
