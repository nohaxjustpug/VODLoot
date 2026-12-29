// Generate an operator-only rehearsal identity once. Only public verification
// material is copied to the private desktop build configuration.
import {
	createPublicKey,
	generateKeyPairSync,
	X509Certificate,
} from "node:crypto";
import { existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { issuerKey } from "../server/distribution.ts";
import { assertEncryptedVolume } from "../server/encrypted-volume.ts";
import { localTls } from "../server/workspace.ts";

process.umask(0o077);
const dir = resolve("../.vodloot-licensing");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const info = lstatSync(dir);
if (!info.isDirectory() || info.uid !== process.getuid?.() || info.mode & 0o077)
	throw Error("Use an operator-only key directory.");
assertEncryptedVolume(dir);
const path = join(dir, "issuer.pem");
if (!existsSync(path))
	writeFileSync(
		path,
		generateKeyPairSync("ed25519").privateKey.export({
			type: "pkcs8",
			format: "pem",
		}),
		{ mode: 0o600, flag: "wx" },
	);
process.env.VODLOOT_LICENSE_KEY = path;
process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
const signingKey = issuerKey(process.cwd());
const tls = localTls();
if (!signingKey || !tls) throw Error("Missing test identity");
const config = {
	origin: "https://127.0.0.1:44238",
	ca: new X509Certificate(tls.cert).toString(),
	publicKey: createPublicKey(signingKey).export({
		type: "spki",
		format: "pem",
	}),
};
writeFileSync(".tools/desktop-issuer.json", JSON.stringify(config), {
	mode: 0o600,
});
console.log(
	"Prepared the private Mac verification key and local account address.",
);
