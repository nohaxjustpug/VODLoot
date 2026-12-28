import assert from "node:assert/strict";

export async function checkWordmark(page) {
	const home = page.getByRole("link", { name: /^VODLoot\b/ });
	assert.equal((await home.innerText()).trim(), "VODLoot");
	const mark = home.locator("img.brandmark");
	assert.equal(await mark.getAttribute("src"), "/vodloot.svg");
	assert.ok(await mark.isVisible());
	// A missing asset can still leave a visible image box with the right size.
	await mark.evaluate((image) => image.decode());
}

export async function checkLandingBrand(page) {
	await checkWordmark(page);
	assert.doesNotMatch(await page.locator("body").innerText(), /firstcut/i);
	assert.match(await page.title(), /^VODLoot\b/);
	const meta = (selector) =>
		page.locator(`meta[${selector}]`).getAttribute("content");
	assert.match(await meta('name="theme-color"'), /^#0b0b0d$/i);
	assert.match(await meta('property="og:title"'), /^VODLoot\b/);
	assert.equal(await meta('property="og:image"'), "/vodloot-preview.png");
	await page.mouse.move(0, 0);
	assert.equal(
		await page
			.locator(".hero .primary")
			.evaluate((action) => getComputedStyle(action).backgroundColor),
		"rgb(182, 155, 255)",
	);
	// Check the actual share card through both Vite and the private host's
	// static asset allowlist. A successful HTML fallback is not a valid image.
	const size = await page.evaluate(async () => {
		const card = new Image();
		card.src = document.querySelector('meta[property="og:image"]').content;
		await card.decode();
		return [card.naturalWidth, card.naturalHeight];
	});
	assert.deepEqual(size, [1200, 630]);
}
