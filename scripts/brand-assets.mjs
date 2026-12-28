// Render the app's own vector mark and original sample into static link and touch assets.
// Run from the project root with Node 24 and Chrome installed.
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { parseTranscript, SAMPLE } from "../src/engine.ts";

const mark = await readFile("public/vodloot.svg", "utf8");
const css = await readFile("style.css", "utf8");
const opening = parseTranscript(SAMPLE)[0].text.split("?")[0];
const browser = await chromium.launch({ channel: "chrome" });
try {
	const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
	await page.setContent(`<style>${css}
		body { padding: 65px 74px; }
		.brand { padding: 0; border: none; font-size: 55px; }
		.brand svg { width: 64px; height: 64px; }
		h1 { font-size: 80px; line-height: 1.04; margin: 56px 0; }
		em { color: var(--accent); font: italic 1.05em Georgia,serif; }
		section { padding-top: 28px; border-top: 1px solid var(--edge); }
		small { font: 22px var(--mono); color: var(--accent); }
		blockquote { font: 36px Georgia,serif; margin-top: 12px; }
	</style>
	<div class="brand">${mark}VODLoot</div>
	<h1>The stream ended.<br><em>The hunt starts now.</em></h1>
	<section><small>00:00 &nbsp; / &nbsp; Sample transcript</small><blockquote></blockquote></section>`);
	await page.locator("blockquote").evaluate((el, line) => {
		el.textContent = `“${line}?”`;
	}, opening);
	await page.screenshot({ path: "public/vodloot-preview.png" });
	const icon = await browser.newPage({ viewport: { width: 180, height: 180 } });
	await icon.setContent(`<!doctype html><style>body { background: #0B0B0D; margin: 23px; } svg { display:block; width:134px; height:134px; }</style>${mark}`);
	await icon.screenshot({ path: "public/vodloot-icon.png" });
} finally {
	await browser.close();
}
