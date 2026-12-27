import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdtempSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { assertEncryptedVolume } from "./encrypted-volume.ts";

// Publish a complete, owner-only keypair. Trust remains an explicit OS user decision.
export function localCertificate(root: string, target: string) {
	const directory = resolve(target);
	const parent = realpathSync(dirname(directory));
	const actual = join(parent, basename(directory));
	const checkout = realpathSync(root);
	if (
		actual === checkout ||
		actual.startsWith(checkout + sep) ||
		checkout.startsWith(actual + sep)
	)
		throw new Error("Keep the local TLS identity outside the application.");
	assertEncryptedVolume(parent);
	if (!existsSync(actual)) {
		const staging = mkdtempSync(join(parent, ".firstcut-tls-"));
		try {
			const key = join(staging, "localhost.key");
			const cert = join(staging, "localhost.crt");
			const config = join(staging, "openssl.cnf");
			writeFileSync(
				config,
				"[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=FIRSTCUT local preview\n[ext]\nsubjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
				{ mode: 0o600 },
			);
			execFileSync(
				"/usr/bin/openssl",
				[
					"req",
					"-x509",
					"-newkey",
					"rsa:3072",
					"-nodes",
					"-days",
					"365",
					"-sha256",
					"-config",
					config,
					"-keyout",
					key,
					"-out",
					cert,
				],
				{ stdio: "ignore" },
			);
			chmodSync(key, 0o600);
			rmSync(config);
			renameSync(staging, actual);
		} finally {
			if (existsSync(staging))
				rmSync(staging, { recursive: true, force: true });
		}
	}
	const st = lstatSync(actual);
	if (
		!st.isDirectory() ||
		(st.mode & 0o077) !== 0 ||
		st.uid !== process.getuid?.()
	)
		throw new Error("Use an owner-only TLS directory.");
	const key = join(actual, "localhost.key"),
		cert = join(actual, "localhost.crt");
	for (const file of [key, cert]) {
		const info = lstatSync(file);
		if (
			!info.isFile() ||
			info.uid !== st.uid ||
			(file === key && (info.mode & 0o077) !== 0)
		)
			throw new Error("Check the local TLS identity's file permissions.");
	}
	return { key, cert };
}
