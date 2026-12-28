import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const browser = await chromium.launch(
	process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chrome" },
);
try {
	const page = await browser.newPage();
	await page.goto(pathToFileURL(resolve("STRIPE-VERIFICATION.html")).href);
	await page.pdf({
		path: "STRIPE-VERIFICATION.pdf",
		printBackground: true,
		preferCSSPageSize: true,
	});
} finally {
	await browser.close();
}
