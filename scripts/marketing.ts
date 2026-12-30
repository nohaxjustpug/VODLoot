import { once } from "node:events";
import {
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { type PublicDetails, pages } from "../marketing/pages.ts";
import { pagePath } from "../marketing/search.ts";
import { SAMPLE } from "../src/engine.ts";

const mime: Record<string, string> = {
	".xml": "application/xml",
	".txt": "text/plain",
	".html": "text/html; charset=utf-8",
	".css": "text/css",
	".js": "text/javascript",
	".vtt": "text/vtt; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
};
export function publicDetails(env: NodeJS.ProcessEnv): PublicDetails {
	// Netlify supplies the primary URL, including after the custom domain is assigned.
	const origin =
		env.VODLOOT_SITE_ORIGIN || (env.NETLIFY === "true" ? env.URL : "") || "";
	const email = env.VODLOOT_SUPPORT_EMAIL ?? "";
	const reviewed = env.VODLOOT_POLICY_DATE ?? "";
	const address = /^[a-z0-9._%+-]+@([a-z0-9.-]+)$/i.exec(email);
	const domain =
		/^(?!(?:.*\.)?(?:example\.(?:org|com|net)|local|internal|invalid|localhost|test|example)$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
	if (
		!address ||
		!domain.test(address[1]) ||
		email.includes("..") ||
		email.length > 254
	)
		throw Error("Provide the monitored public VODLOOT_SUPPORT_EMAIL.");
	if (
		!origin.startsWith("https://") ||
		!URL.canParse(origin) ||
		new URL(origin).origin !== origin ||
		!domain.test(origin.slice(8))
	)
		throw Error(
			"Set VODLOOT_SITE_ORIGIN to the approved HTTPS website origin.",
		);
	if (
		!/^\d{4}-\d\d-\d\d$/.test(reviewed) ||
		!Number.isFinite(Date.parse(reviewed)) ||
		new Date(reviewed).toISOString().slice(0, 10) !== reviewed ||
		Date.parse(reviewed) > Date.now()
	)
		throw Error(
			"Set VODLOOT_POLICY_DATE to the content revision date (YYYY-MM-DD).",
		);
	const app = env.VODLOOT_PUBLIC_APP;
	if (app && app !== "https://app.vodloot.com")
		throw Error("Unexpected public application address.");
	const noIndex =
		env.NETLIFY === "true" && !!env.CONTEXT && env.CONTEXT !== "production";
	return { origin, email, reviewed, app: Boolean(app), noIndex };
}
const headers = {
	"Content-Security-Policy":
		"default-src 'self'; frame-ancestors 'none'; connect-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'",
	"Referrer-Policy": "no-referrer",
	"X-Content-Type-Options": "nosniff",
	"Permissions-Policy": "camera=(), microphone=(), geolocation=()",
	"X-Frame-Options": "DENY",
};
export function publicFiles(details?: PublicDetails) {
	const files = new Map<string, string | Buffer>(pages(details));
	for (const name of ["vodloot.svg", "vodloot-preview.png", "vodloot-icon.png"])
		files.set(name, readFileSync(join("public", name)));
	files.set("desktop-radar.png", readFileSync("marketing/desktop-radar.png"));
	files.set("windows-radar.png", readFileSync("marketing/windows-radar.png"));
	const tokens = readFileSync("style.css", "utf8").match(
		/^:root\s*\{[^}]+\}/,
	)?.[0];
	if (!tokens) throw Error("VODLoot design tokens missing.");
	files.set(
		"site.css",
		`${tokens}\n${readFileSync("marketing/site.css", "utf8")}\n${readFileSync("src/controls.css", "utf8")}\n${readFileSync("src/plan-summary.css", "utf8")}\n${readFileSync("src/motion.css", "utf8")}`,
	);
	files.set("motion.js", readFileSync("marketing/motion.js"));
	files.set("reveal.js", readFileSync("src/reveal.js"));
	files.set("demo.js", readFileSync("marketing/demo.js"));
	files.set("sample.vtt", SAMPLE);
	files.set("interest.js", readFileSync("marketing/interest.js"));
	if (details) {
		files.set(
			"_headers",
			"/*\n" +
				Object.entries(headers)
					.map(([name, value]) => `  ${name}: ${value}\n`)
					.join(""),
		);
		if (details.noIndex) return files;
		const urls = [...files.keys()]
			.filter((n) => n.endsWith(".html"))
			.map((n) => details.origin + pagePath(n));
		files.set(
			"sitemap.xml",
			`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `<url><loc>${url}</loc></url>`).join("\n")}\n</urlset>\n`,
		);
		files.set(
			"robots.txt",
			`User-agent: *\nAllow: /\nSitemap: ${details.origin}/sitemap.xml\n`,
		);
	}
	return files;
}
export async function startMarketing(port = 44177, files = publicFiles()) {
	const server = createServer((req, res) => {
		const path = req.url?.split("?")[0] ?? "";
		// Exercise the same extensionless links people will use in invitations
		// and campaigns. Keep all responses restricted to the public file map.
		const clean = /^\/([a-z-]+)\/?$/.exec(path);
		const name =
			path === "/" ? "index.html" : clean ? `${clean[1]}.html` : path.slice(1);
		const file = name.startsWith("_") ? undefined : files.get(name);
		if (
			!path.startsWith("/") ||
			file === undefined ||
			!["GET", "HEAD"].includes(req.method ?? "")
		)
			return res.writeHead(404).end();
		res.writeHead(200, {
			"Content-Type": mime[extname(name)],
			...headers,
			"Cache-Control": "no-store",
		});
		res.end(req.method === "HEAD" ? undefined : file);
	});
	server.listen(port, "127.0.0.1");
	await once(server, "listening");
	return server;
}
export function writeSite(dest: string, files: ReturnType<typeof publicFiles>) {
	mkdirSync(dest, { recursive: true });
	if (!lstatSync(dest).isDirectory())
		throw Error("Expected a site output directory, not a link.");
	for (const name of readdirSync(dest)) {
		const entry = lstatSync(join(dest, name));
		if (!files.has(name) || !entry.isFile() || entry.nlink !== 1)
			throw Error(
				"Unexpected file or link in the site output. Move the old directory aside before rebuilding.",
			);
	}
	for (const [name, content] of files) writeFileSync(join(dest, name), content);
}

if (import.meta.main) {
	if (process.argv[2] === "build") {
		const preview = process.argv.includes("--preview");
		const files = publicFiles(preview ? undefined : publicDetails(process.env));
		const dest = preview ? "marketing-preview" : "marketing-dist";
		writeSite(dest, files);
		console.log(`Wrote ${files.size} files to ${dest}. Nothing was published.`);
	} else {
		await startMarketing(
			44177,
			process.argv.includes("--candidate")
				? publicFiles(publicDetails(process.env))
				: publicFiles(),
		);
		console.log("VODLoot local marketing preview on http://127.0.0.1:44177");
	}
}
