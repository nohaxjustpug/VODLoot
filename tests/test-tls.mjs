import { X509Certificate, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localCertificate } from "../server/local-certificate.ts";

export function testTls(root) {
	const { cert, key } = localCertificate(process.cwd(), join(root, "tls"));
	const x509 = new X509Certificate(readFileSync(cert));
	return {
		cert,
		key,
		pin: createHash("sha256")
			.update(x509.publicKey.export({ format: "der", type: "spki" }))
			.digest("base64"),
	};
}
