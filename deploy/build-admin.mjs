import { mkdirSync, copyFileSync } from "node:fs";
import { build } from "esbuild";

const out = ".tools/admin-dist";
mkdirSync(out, { recursive: true, mode: 0o700 });
for (const [src, name] of [
	["src/admin.html", "index.html"],
	["public/vodloot.svg", "vodloot.svg"],
])
	copyFileSync(src, `${out}/${name}`);
await build({
	entryPoints: ["src/admin.ts"],
	bundle: true,
	target: ["safari16", "chrome108", "firefox115"],
	format: "esm",
	minify: true,
	outfile: `${out}/admin.js`,
});
await build({
	entryPoints: ["deploy/admin-service.ts"],
	bundle: true,
	platform: "node",
	target: "node24",
	format: "esm",
	outfile: `${out}/service.mjs`,
	banner: {
		js: 'import {createRequire as makeRequire} from "node:module";const require=makeRequire(import.meta.url);',
	},
});
