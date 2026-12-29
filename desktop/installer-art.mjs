// The icon locations in installer-layout.py leave space for Finder's real icons and labels.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const folder = process.argv[2];
const mark = await readFile(
	new URL("../public/vodloot.svg", import.meta.url),
	"utf8",
);
const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}
body{margin:0;width:660px;height:420px;background:#101012;color:#f5f5f7;font:15px/1.4 system-ui,sans-serif}
header{height:76px;border-bottom:1px solid #333337;display:flex;align-items:center;gap:8px;padding:0 32px;font:600 22px Menlo,monospace;letter-spacing:-1px}
header svg{width:32px}
header span{font:500 13px system-ui,sans-serif;color:#aaaab4;letter-spacing:normal;margin-left:auto}
main{position:relative;height:224px;background:#0b0b0d}
main div{position:absolute;top:24px;width:200px;height:184px;background:#161619;border:1px solid #343439;border-radius:12px}
main div:first-child{left:64px}
main div:last-child{right:64px}
main svg{position:absolute;top:96px;left:284px;width:92px}
footer{text-align:center;padding-top:16px}
strong{font-size:21px;font-weight:550;letter-spacing:-.025em}
p{margin:8px 0 0;color:#c8c8d0}
</style>
<header>${mark} VODLoot <span>Mac · Apple silicon</span></header>
<main><div></div><svg viewBox="0 0 92 38" fill="none" stroke="#b69bff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
<path d="M4 19h77m-13-14 14 14-14 14"/></svg><div></div></main>
<footer><strong>Drag VODLoot to Applications</strong><p>Eject this disk and open VODLoot from Applications.</p><p>To uninstall, quit VODLoot and move the app to Trash. Projects stay on your Mac.</p></footer>`;
const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
try {
	const files = [];
	for (const scale of [1, 2]) {
		const page = await browser.newPage({
			viewport: { width: 660, height: 420 },
			deviceScaleFactor: scale,
		});
		await page.setContent(html);
		const path = join(folder, scale === 1 ? "install.png" : "install@2x.png");
		await page.screenshot({ path });
		files.push(path);
		await page.close();
	}
	execFileSync("/usr/bin/tiffutil", [
		"-cathidpicheck",
		...files,
		"-out",
		join(folder, "install.tiff"),
	]);
} finally {
	await browser.close();
}
