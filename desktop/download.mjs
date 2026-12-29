// Private installation rehearsal. No remote services, route parameters or file listing.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createReadStream, lstatSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

export function release(folder) {
	const { version, licensed = false } = JSON.parse(
		readFileSync(join(folder, ".download/package.json"), "utf8"),
	);
	if (
		!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version) ||
		typeof licensed !== "boolean"
	)
		throw Error("Invalid preview package");
	return { version, licensed, filename: `VODLoot-${version}-arm64.dmg` };
}
export async function digest(file) {
	const sha = createHash("sha256");
	for await (const block of createReadStream(file)) sha.update(block);
	return sha.digest("hex");
}
export async function serve(folder) {
	const { version, licensed, filename } = release(folder);
	const file = join(folder, filename);
	const st = lstatSync(file);
	if (!st.isFile() || !st.size) throw Error("Missing installer");
	const sha = await digest(file);
	const prefix = `/${randomUUID()}/`;
	const mark = readFileSync(join(folder, ".download/vodloot.svg"), "utf8");
	const screen = readFileSync(join(folder, ".download/radar.png"));
	const connection = licensed
		? "<h2>Connect this Mac</h2><p>Sign in to VODLoot in your browser. Open Desktop and enter the code from your Mac. Never use a code sent by someone else.</p>"
		: "<h2>Try Radar</h2><p>Open the sample transcript or import a recording you have permission to use. This offline preview includes Pro tools.</p>";
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="description" content="Install the private VODLoot preview for Apple Silicon and find highlights in your own recordings.">
 <title>Download VODLoot for Mac</title>
 <style>
 *{box-sizing:border-box}
 body{margin:0;background:#0b0b0d;color:#f5f5f7;font:16px/1.55 system-ui,sans-serif;color-scheme:dark}
 header,main,footer{width:min(1160px,90%);margin:auto}
 header{display:flex;align-items:center;gap:8px;padding:20px 0;border-bottom:1px solid #333337;font:600 22px Menlo,monospace;letter-spacing:-1.4px}
 header svg{width:32px}small,b,code,li::before{font:500 13px/1.55 ui-monospace,Menlo,monospace;letter-spacing:normal;color:#c9b5ff;font-variant-numeric:slashed-zero}
 small{margin-left:auto;color:#aaaab4;letter-spacing:normal}
 section{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,6fr);gap:5%;align-items:center;padding:clamp(48px,7vh,98px) 0}
 h1{font-size:clamp(3rem,5.7vw,4.8rem);line-height:1.02;letter-spacing:-.035em;font-weight:550;margin:.25em 0}
 p{color:#c8c8d0;max-width:43ch}
 a{display:inline-flex;gap:20px;align-items:center;background:#b69bff;color:#100a1f;text-decoration:none;border-radius:8px;font-weight:550;padding:12px 20px;margin:12px 0}
 a:hover{background:#c9b5ff}a:focus-visible,summary:focus-visible{outline:3px solid #c9b5ff;outline-offset:4px}
 section div div b{color:#aaaab4;font-size:12px}
 figure{margin:0;border:1px solid #414146;border-radius:12px;overflow:hidden;background:#19191d;}
 figcaption{display:flex;gap:6px;align-items:center;padding:7px 12px;font-weight:600;color:#c8c8d0;font-size:12px}
 figcaption span{margin:auto;padding-right:39px}
 i{border-radius:100%;width:9px;height:9px;background:#646369}img{width:100%;display:block;aspect-ratio:1.62;object-fit:cover;object-position:top}
 ol{border-top:1px solid #333337;list-style:none;margin:0;padding:32px 0;display:grid;grid-template-columns:repeat(3,1fr);gap:36px;counter-reset:step}
 li{counter-increment:step}
 li::before{content:counter(step);margin-right:10px}
 h2{display:inline;font-size:20px;letter-spacing:-.02em;font-weight:550}
 li p{margin:8px 0 0;font-size:15px}
 aside{color:#c9b5ff;margin-bottom:24px;font-weight:560}
 footer{border-top:1px solid #333337;padding:24px 0;color:#aaaab4;font-size:14px}
 strong{color:#f5f5f7}
 details{margin-top:12px}summary{cursor:pointer;color:#c9b5ff;min-height:44px;display:flex;width:fit-content;gap:10px;align-items:center;font-weight:600}
 summary::-webkit-details-marker{display:none}
 summary::after{content:"";width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}
 details[open] summary::after{transform:translateY(2px) rotate(225deg)}
 code{overflow-wrap:anywhere}
 @media(max-width:840px){section{display:block}figure{margin-top:30px;max-width:620px}ol{grid-template-columns:1fr;gap:20px}li p{max-width:60ch}}
 @media(max-width:490px){small{font-size:11px}header{font-size:19px}header svg{width:26px}section{padding:32px 0}figcaption span{padding-right:0}a{justify-content:center;width:100%}}
 @media(prefers-reduced-motion:no-preference){a{transition:background-color .18s}a svg{transition:transform .18s}a:is(:hover,:focus-visible) svg{transform:translateY(2px)}}
 </style></head><body>
 <header>${mark} VODLoot <small>Private preview</small></header>
 <main><section aria-labelledby="title"><div><b>macOS · Apple silicon</b><h1 id="title">VODLoot<br>for Mac</h1>
 <p>Find highlights, trim clips and build a sequence. Your recording stays on this Mac.</p>
 <a href="${prefix}${filename}" download>Download for Mac <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v11M5 8l5 5 5-5M3 15v2h14v-2"/></svg></a>
 <div><b>v${version} &nbsp;·&nbsp; ${(st.size / 1e6).toFixed(1)} MB &nbsp;·&nbsp; DMG</b></div>
 </div><figure><figcaption><i></i><i></i><i></i><span>Radar · Sample project</span></figcaption><img src="${prefix}radar.png" alt="A sample transcript with ranked highlights in VODLoot Radar"></figure></section>
 <ol aria-label="Installation steps">
 <li><h2>Open the disk image</h2><p>Open the downloaded DMG. You’ll see VODLoot and a shortcut to Applications.</p></li>
 <li><h2>Drag to Applications</h2><p>Drag VODLoot onto the shortcut. Keep any existing copy if prompted. Eject the disk, then open the app.</p></li>
 <li>${connection}</li></ol>
 ${licensed ? "<aside>The owner account and accounts created through a tester link get Pro for free. No card required.</aside>" : ""}
 </main>
 <footer><strong>Private installation test.</strong> This build has a local development signature only. If macOS blocks the download, keep security settings intact and use the original local app.
 <details><summary>Verify the download</summary><code>SHA-256 &nbsp; ${sha}</code></details></footer></body></html>`;
	const server = createServer((req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader(
			"Content-Security-Policy",
			"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
		);
		res.setHeader("X-Content-Type-Options", "nosniff");
		res.setHeader("Referrer-Policy", "no-referrer");
		if (
			req.headers.host !== `127.0.0.1:${server.address().port}` ||
			!["GET", "HEAD"].includes(req.method)
		)
			return res.writeHead(403).end();
		if (req.url === prefix)
			return res
				.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
				.end(html);
		if (req.url === `${prefix}radar.png`)
			return res.writeHead(200, { "Content-Type": "image/png" }).end(screen);
		if (req.url !== prefix + filename) return res.writeHead(404).end();
		res.writeHead(200, {
			"Content-Type": "application/octet-stream",
			"Content-Length": st.size,
			"Content-Disposition": `attachment; filename="${filename}"`,
		});
		if (req.method === "HEAD") return res.end();
		pipeline(createReadStream(file), res).catch(() => res.destroy());
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	return {
		server,
		sha,
		url: `http://127.0.0.1:${server.address().port}${prefix}`,
	};
}
if (
	process.argv[1] &&
	resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const { server, url } = await serve(resolve(process.argv[2]));
	console.log(
		"Private preview available on this Mac for 15 minutes. Keep this window open until the download finishes. Press Control+C to stop.",
	);
	setTimeout(() => server.close(), 900000).unref();
	execFileSync("/usr/bin/open", [url]);
}
