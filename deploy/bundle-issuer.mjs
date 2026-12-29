// From the repository root, after npm run build. No SSH or credentials here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { build } from "esbuild";

const scheduled = process.argv[2] === "--scheduled";
const offline = scheduled || process.argv[2] === "--recovery";
const [archive, ...extra] = process.argv.slice(offline ? 3 : 2);
assert(
	archive && isAbsolute(archive) && !extra.length,
	"Pass one new absolute output path for the private .tar.gz release.",
);
const bundle = await build({
	entryPoints: [
		scheduled
			? "deploy/run-scheduled.ts"
			: offline
				? "deploy/recover-issuer.ts"
				: "deploy/issuer.ts",
	],
	write: false,
	metafile: true,
	bundle: true,
	// The imported cohort-report module also has a standalone CLI.
	define: { "import.meta.main": "false" },
	platform: "node",
	format: "esm",
	target: "node24",
	legalComments: "inline",
	plugins: [
		{
			name: "billing-off",
			setup(builder) {
				builder.onLoad({ filter: /[/]server[/]stripe-test\.ts$/ }, () => ({
					contents:
						'export function stripeProvider() { throw Error("Billing is off."); }',
					loader: "js",
				}));
			},
		},
	],
});
assert.equal(bundle.outputFiles.length, 1);
assert(
	!Object.keys(bundle.metafile.inputs).some((name) =>
		name.includes("node_modules/"),
	),
);
if (offline) {
	assert(
		archive.endsWith(".mjs"),
		"Choose a new .mjs file in a separate tools folder.",
	);
	writeFileSync(archive, bundle.outputFiles[0].contents, {
		flag: "wx",
		mode: 0o600,
		flush: true,
	});
	console.log(
		scheduled
			? "Restricted schedule worker packaged."
			: "Offline account restoration utility created. Keep its digest separately.",
	);
	process.exit(0);
}
const files = new Map([["issuer.mjs", bundle.outputFiles[0].contents]]);
for (const folder of ["dist", "dist/assets"])
	assert(lstatSync(folder).isDirectory());
for (const file of [
	"dist/index.html",
	"dist/third-party.txt",
	"dist/vodloot.svg",
	"dist/vodloot-icon.png",
	"dist/vodloot-preview.png",
	...readdirSync("dist/assets")
		.sort()
		.map((name) => {
			assert(/^[a-zA-Z0-9_-]{1,80}\.(js|css)$/.test(name), "Unexpected asset.");
			return `dist/assets/${name}`;
		}),
]) {
	const stat = lstatSync(file);
	assert(
		stat.isFile() &&
			stat.nlink === 1 &&
			stat.size > 0 &&
			stat.size < 4096 * 1024,
	);
	files.set(file, readFileSync(file));
}
for (const bytes of files.values()) {
	assert(
		!/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk|rk)_(?:live|test)_[a-zA-Z0-9]{12,}|whsec_[a-zA-Z0-9]{12,}/.test(
			Buffer.from(bytes).toString("utf8"),
		),
		"Review release contents for credentials.",
	);
}
// Fixed order, metadata and gzip time keep identical builds reusable.
const bytes = execFileSync(
	"python3",
	[
		"-I",
		"-S",
		"-c",
		`
import base64, gzip, io, json, sys, tarfile
with gzip.GzipFile(fileobj=sys.stdout.buffer, mode="wb", filename="", mtime=0) as out:
    with tarfile.open(fileobj=out, mode="w|", format=tarfile.USTAR_FORMAT) as archive:
        for name, content in json.load(sys.stdin):
            data = base64.b64decode(content, validate=True)
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            entry.mode = 0o640
            archive.addfile(entry, io.BytesIO(data))
`,
	],
	{
		input: JSON.stringify(
			[...files].map(([path, data]) => [
				path,
				Buffer.from(data).toString("base64"),
			]),
		),
		maxBuffer: 4 * 1024 * 1024,
	},
);
writeFileSync(archive, bytes, { flag: "wx", mode: 0o600 });
console.log(
	"Private account bundle ready. No accounts, keys or installer included.",
);
