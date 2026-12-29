import { once } from "node:events";
import {
	readFileSync,
	realpathSync,
	statSync,
	existsSync,
	readdirSync,
	mkdirSync,
	renameSync,
	unlinkSync,
	rmdirSync,
} from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { openPasskeys } from "./admin-passkeys.ts";
import { openForms } from "./admin-forms.ts";
import { resendSender } from "./invite-mail.ts";
import { createAdmin, privateOwner } from "./admin-gateway.ts";

process.umask(0o077);
const dir = "/srv/vodloot/administration/data";
const input = (name: string) => readFileSync(name, "utf8").trim();
function storage() {
	if (
		process.platform !== "linux" ||
		!process.getuid?.() ||
		realpathSync(dir) !== dir ||
		statSync(dir).uid !== process.getuid() ||
		statSync(dir).mode & 0o077 ||
		input("/proc/swaps").split("\n").length !== 1
	)
		throw Error("Private storage unavailable.");
	assertEncryptedVolume(dir);
}
function snapshot() {
	storage();
	const root = `${dir}/recovery`;
	mkdirSync(root, { recursive: true, mode: 0o700 });
	const now = Date.now();
	const stage = `${root}/.pending-${now}`;
	mkdirSync(stage);
	for (const name of ["forms", "passkeys"]) {
		const db = new DatabaseSync(`${dir}/${name}.db`, { readOnly: true });
		const dest = `${stage}/${name}.db`;
		try {
			db.prepare("VACUUM INTO ?").run(dest);
		} finally {
			db.close();
		}
		const test = new DatabaseSync(dest, { readOnly: true });
		try {
			if (test.prepare("PRAGMA quick_check").get()?.quick_check !== "ok")
				throw Error("Check admin backup.");
			test
				.prepare(
					name === "forms"
						? "SELECT count(*) FROM requests"
						: "SELECT count(*) FROM owner_passkey",
				)
				.get();
		} finally {
			test.close();
		}
	}
	renameSync(stage, `${root}/${now}`);
	const prior = readdirSync(root)
		.filter((x) => /^\d{13}$/.test(x))
		.sort();
	for (const old of prior.slice(0, -14)) {
		for (const name of ["forms", "passkeys"])
			unlinkSync(`${root}/${old}/${name}.db`);
		rmdirSync(`${root}/${old}`);
	}
}
async function main() {
	storage();
	const secret = input("signature");
	if (!/^[a-f0-9]{64}$/.test(secret)) throw Error();
	const forms = openForms(`${dir}/forms.db`, secret);
	const setup = existsSync("registration")
		? {
				secret: input("registration"),
				expiresAt: statSync("registration").mtimeMs + 1800000,
			}
		: null;
	if (setup) setup.expiresAt = Math.trunc(setup.expiresAt);
	const keys = openPasskeys(`${dir}/passkeys.db`, setup);
	if (existsSync("intake.json")) forms.seed(JSON.parse(input("intake.json")));
	snapshot();
	const call = privateOwner(readFileSync("issuer-cert.pem"));
	const check = await call(
		"/api/account/session",
		"GET",
		Buffer.alloc(0),
		"",
		"",
	);
	if (
		check.status !== 200 ||
		(check.data as { account: unknown }).account !== null
	)
		throw Error();
	const socket = "/run/vodloot-invites/resend.sock";
	const sendInvite = existsSync("outbound-key")
		? resendSender(input("outbound-key"), socket)
		: undefined;
	if (sendInvite && !statSync(socket).isSocket()) throw Error();
	const handler = createAdmin({ keys, forms, call, assets: ".", sendInvite });
	const http = createServer(
		{ headersTimeout: 10000, requestTimeout: 20000, maxHeaderSize: 16384 },
		handler,
	);
	http.maxConnections = 64;
	http.listen(44243, "127.0.0.1");
	await once(http, "listening");
	setInterval(snapshot, 12 * 3600000).unref();
	setInterval(storage, 60000).unref();
	const stop = () => {
		http.close(() => {
			forms.close();
			keys.close();
		});
	};
	process.once("SIGTERM", stop);
}
main().catch(() => {
	console.error("Admin startup checks failed.");
	process.exit(1);
});
