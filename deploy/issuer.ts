// Linux account service. The default launcher remains private. No inherited billing, proxy, or installer settings.
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { accountDirectory, createAccounts } from "../server/accounts.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { startHost } from "../server/host.ts";
import { operatorMatches } from "../server/operator.ts";
import {
	configureAccounts,
	configureHosted,
	startHosted,
	verifyRunningBeta,
} from "./hosted.ts";
import { testerInvitation } from "./issuer-admission.ts";
import { startOwnerHost } from "./owner-host.ts";
import { testerReadiness } from "./owner-readiness.ts";
import {
	backupDrill,
	createRecoveryKeys,
	issuerStatus,
} from "./issuer-recovery.ts";

process.umask(0o077);
const base = "/srv/vodloot/issuer-v1";
const root = dirname(fileURLToPath(import.meta.url));
const data = join(base, "accounts");
const identity = join(base, "identity");

function trusted(path: string) {
	const info = lstatSync(path);
	if (info.uid !== 0 || info.mode & 0o022 || realpathSync(path) !== path)
		throw Error("Review the protected issuer installation.");
	return info;
}

function pinnedId(name: string) {
	const file = join(base, name);
	const info = trusted(file);
	if (!info.isFile() || info.nlink !== 1 || info.size > 16)
		throw Error("Review the operator and service account bindings.");
	return readFileSync(file, "utf8").trim();
}

function validate() {
	if (
		process.platform !== "linux" ||
		!process.getuid?.() ||
		dirname(root) !== base ||
		!trusted(base).isDirectory() ||
		!trusted(root).isDirectory() ||
		!trusted(identity).isDirectory() ||
		!trusted(fileURLToPath(import.meta.url)).isFile() ||
		String(process.getuid()) !== pinnedId("service.uid") ||
		readFileSync("/proc/swaps", "utf8").trim().split("\n").length !== 1
	)
		throw Error("Check the private issuer installation, user and swap status.");

	for (const dir of [data, join(base, "tmp")]) {
		const info = lstatSync(dir);
		if (
			!info.isDirectory() ||
			info.uid !== process.getuid() ||
			info.mode & 0o077
		)
			throw Error("Check the issuer data directories.");
		assertEncryptedVolume(dir);
	}
	// The first launch creates both databases. Never silently reinitialize an
	// installed issuer if the account or owner database has disappeared.
	if (readdirSync(base).includes("current") || readdirSync(data).length > 0) {
		for (const name of ["accounts.sqlite", "owner.sqlite"]) {
			const file = lstatSync(join(data, name));
			if (
				!file.isFile() ||
				file.nlink !== 1 ||
				file.uid !== process.getuid() ||
				file.size === 0 ||
				file.mode & 0o077
			)
				throw Error("Review the private issuer databases before restarting.");
		}
	}
	process.chdir(root);
	delete process.env.VODLOOT_WINDOWS_INSTALLER;
	delete process.env.VODLOOT_WINDOWS_SHA256;
	delete process.env.VODLOOT_MAC_INSTALLER;
	delete process.env.VODLOOT_MAC_SHA256;
	delete process.env.VODLOOT_PRIVATE_ORIGIN;
	delete process.env.FIRSTCUT_PORTABLE_AUDIO;
	process.env.FIRSTCUT_BILLING = "off";
	process.env.FIRSTCUT_ACCOUNT_DIR = data;
	process.env.FIRSTCUT_TLS_CERT = join(identity, "cert.pem");
	process.env.FIRSTCUT_TLS_KEY = join(identity, "tls.pem");
	process.env.VODLOOT_LICENSE_KEY = join(identity, "issuer.pem");
	process.env.TMPDIR = join(base, "tmp");
}

async function provision(action: string) {
	if (
		!process.stdin.isTTY ||
		!process.stdout.isTTY ||
		!operatorMatches(
			pinnedId("operator.uid"),
			readFileSync("/proc/self/loginuid", "utf8").trim(),
			process.env.SUDO_UID,
			process.getuid?.(),
		)
	)
		throw Error("Use the designated administrator in an interactive session.");
	if (action === "status") {
		console.log("Issuer database and public key verified.", issuerStatus(base));
		return;
	}
	if (action === "create-backup-keys") {
		createRecoveryKeys(root, base);
		console.log(
			"Two recovery keys created. Save a separate offline copy before relying on backups.",
		);
		return;
	}
	if (action === "backup-drill") {
		console.log(
			"Detached restore and signing identity verified.",
			await backupDrill(root, base),
		);
		return;
	}
	if (
		![
			"invite",
			"designate",
			"tester",
			"end-test",
			"recover-owner",
			"recover-tester",
		].includes(action)
	)
		throw Error("Unknown issuer action.");
	const terminal = createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	try {
		const tester =
			action === "tester" ||
			action === "end-test" ||
			action === "recover-tester";
		if (action === "recover-tester")
			console.log(
				"Verify the recovery request with the tester at their registered address before continuing.",
			);
		const email = await terminal.question(
			tester ? "Tester email address? " : "Owner email address? ",
		);
		if (
			(tester || action === "recover-owner") &&
			(
				await terminal.question(
					"Confirm the same email address, or press Return to cancel. ",
				)
			).trim() !== email.trim()
		)
			throw Error("Cancelled.");
		const api = createAccounts(accountDirectory(root));
		try {
			if (action === "tester") {
				const approved = configureHosted(base, root);
				await verifyRunningBeta(
					approved,
					readFileSync(join(identity, "cert.pem")),
				);
				console.log(
					"Private email-bound link. Expires in 24 hours. Do not publish.",
				);
				console.log(testerInvitation(api, base, email));
				return;
			}
			if (action === "end-test") {
				if (!api.endTest(email))
					throw Error("No active tester invitation or grant for this address.");
				console.log(
					"Tester access ended. Existing offline licenses can last up to 24 hours.",
				);
				return;
			}
			if (action === "recover-tester") {
				const code = api.recoverTester(email);
				console.log(
					"Single-use reset code. Expires in 30 minutes. Deliver only to the verified account address.",
				);
				console.log(code);
				return;
			}
			if (action === "recover-owner") {
				console.log(
					"Private one-time recovery code. Expires in 30 minutes. Do not share.",
				);
				console.log(api.recoverOwner(email));
				return;
			}
			if (api.hasOwner()) throw Error("The owner is already designated.");
			if (action === "invite") {
				console.log(
					"Use this private code once to create your account. Do not share it.",
				);
				console.log(api.issueCode("invite", email));
			} else {
				api.designateOwner(email);
				console.log(
					"Owner designated. Sign in again through the private account link.",
				);
			}
		} finally {
			api.close();
		}
	} finally {
		terminal.close();
	}
}

validate();
const [action, ...extra] = process.argv.slice(2);
if (extra.length) throw Error("Unexpected issuer arguments.");
if (
	action === "serve" ||
	action === "serve-accounts" ||
	action === "serve-hosted" ||
	action === "serve-owner"
) {
	const ready = () => testerReadiness(base, "/srv/vodloot/watch");
	if (action === "serve-owner") {
		// The private dashboard never reads the issuer signing key or backup keys.
		process.env.VODLOOT_PRIVATE_ORIGIN = "https://app.vodloot.com";
		if (!(await ready()))
			throw Error("Check the paired service and restore evidence.");
	} else if (action !== "serve") {
		if (action === "serve-accounts") configureAccounts(base);
		else configureHosted(base, root);
		const accounts = createAccounts(accountDirectory(root));
		try {
			if (!accounts.hasOwner())
				throw Error("Set the private owner before serving the beta.");
		} finally {
			accounts.close();
		}
	}
	const host =
		action === "serve-owner"
			? await startOwnerHost(44242, ready)
			: action !== "serve"
				? await startHosted(44241, 44238, action)
				: await startHost(
						44238,
						undefined,
						"native",
						(request) =>
							(request.headers.host === "127.0.0.1:44238" ||
								request.headers.host === "localhost:44240") &&
							request.headersDistinct.host?.length === 1 &&
							(request.headersDistinct.origin?.length ?? 0) <= 1,
					);
	let stopping = false;
	function stop() {
		if (stopping) return;
		stopping = true;
		void host.close();
	}
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
} else {
	await provision(action);
}
