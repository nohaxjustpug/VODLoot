// Run from a clean checkout offline on a second encrypted Mac or Linux host.
import { realpathSync } from "node:fs";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { restoreIssuer } from "./issuer-recovery.ts";

process.umask(0o077);
process.env.FIRSTCUT_BILLING = "off";
const [bundle, keys, pin, target, ...extra] = process.argv.slice(2);
if (
	extra.length ||
	![bundle, keys, pin, target].every((v) => v && isAbsolute(v))
)
	throw Error(
		"Pass four absolute paths for the archive folder, recovery keys, independent public pin and new output directory.",
	);
const root = realpathSync(
	fileURLToPath(
		new URL(import.meta.url.endsWith(".ts") ? ".." : ".", import.meta.url),
	),
);
const summary = await restoreIssuer(root, bundle, keys, pin, target);
console.log(
	"Verified a detached account database and matching signing key.",
	summary,
);
console.log(
	"Keep this copy offline. Reconcile changes and reestablish the owner before any restart.",
);
