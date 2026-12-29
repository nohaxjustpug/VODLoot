import { execFileSync } from "node:child_process";
import {
	createPrivateKey,
	generateKeyPairSync,
	X509Certificate,
} from "node:crypto";

// An anonymous pipe delivers the session key to Apple's openssl. No key file,
// user-controlled shell text, browser trust change or persistent certificate.
export function macIdentity() {
	if (process.platform !== "darwin") throw Error("Expected macOS.");
	const { privateKey: key } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
		privateKeyEncoding: { type: "pkcs8", format: "pem" },
	});
	try {
		const cert = execFileSync(
			"/bin/bash",
			[
				"-o",
				"pipefail",
				"-c",
				"/bin/cat | /usr/bin/openssl req -new -x509 -days 2 -key /dev/stdin -subj '/CN=VODLoot local workspace' -addext 'subjectAltName=IP:127.0.0.1' -addext 'basicConstraints=critical,CA:FALSE'",
			],
			{
				input: key,
				env: { PATH: "/usr/bin:/bin" },
				stdio: ["pipe", "pipe", "ignore"],
				timeout: 10000,
				maxBuffer: 16384,
			},
		);
		const parsed = new X509Certificate(cert);
		if (
			!parsed.checkPrivateKey(createPrivateKey(key)) ||
			!parsed.verify(parsed.publicKey) ||
			parsed.ca ||
			!parsed.checkIP("127.0.0.1")
		)
			throw Error();
		return { key, cert };
	} catch {
		throw Error("Could not establish the local session.");
	}
}
