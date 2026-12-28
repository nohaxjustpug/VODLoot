import assert from "node:assert/strict";
import test from "node:test";
import {
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publicDetails, publicFiles, writeSite } from "../scripts/marketing.ts";
import { SAMPLE } from "../src/engine.ts";
import { offers } from "../src/plans.ts";

test("only labeled sample, public assets and beta copy reach the standalone site", () => {
	const files = publicFiles();
	assert.deepEqual([...files.keys()].sort(), [
		"affiliates.html",
		"billing.html",
		"demo.js",
		"index.html",
		"interest.js",
		"motion.js",
		"pricing.html",
		"privacy.html",
		"reveal.js",
		"sample.vtt",
		"site.css",
		"support.html",
		"terms.html",
		"testers.html",
		"vodloot-icon.png",
		"vodloot-preview.png",
		"vodloot.svg",
	]);
	assert.equal(files.get("sample.vtt"), SAMPLE);
	const html = [...files.values()]
		.filter((v) => typeof v === "string")
		.join("\n");
	assert.doesNotMatch(
		html,
		/mailto:|\/api\/|127\.0\.0\.1|localhost|cs_test_|@example|data-netlify=|checkout\.stripe/i,
	);
	assert.match(html, /noindex,nofollow/);
	for (const offer of Object.values(offers))
		assert.ok(String(files.get("pricing.html")).includes(offer.price));
	assert.match(String(files.get("billing.html")), /no beta fee to refund/);
});

test("review builds require explicit public fields and exclude draft labels and private settings", () => {
	const env = {
		VODLOOT_SITE_ORIGIN: "https://site.fixture.dev",
		VODLOOT_SUPPORT_EMAIL: "support@site.fixture.dev",
		VODLOOT_POLICY_DATE: "2025-01-01",
		FIRSTCUT_STRIPE_SECRET_KEY: "fixture-private-setting",
	};
	for (const key of Object.keys(env).slice(0, 3))
		assert.throws(() => publicDetails({ ...env, [key]: "" }));
	for (const origin of [
		"https://127.0.0.1",
		"https://user:pwd@site.fixture.dev",
		"http://site.fixture.dev",
		"https://example.org",
		"https://site.fixture.dev/path",
	])
		assert.throws(() => publicDetails({ ...env, VODLOOT_SITE_ORIGIN: origin }));
	for (const email of [
		"x@example.org",
		"x@localhost",
		"mail@a.test",
		"x?body=x@foo.com",
		"x\n@foo.com",
	])
		assert.throws(() =>
			publicDetails({ ...env, VODLOOT_SUPPORT_EMAIL: email }),
		);
	assert.throws(() =>
		publicDetails({ ...env, VODLOOT_POLICY_DATE: "2025-02-31" }),
	);
	const site = publicFiles(publicDetails(env));
	assert.throws(() =>
		publicDetails({ ...env, VODLOOT_PUBLIC_APP: "https://evil.invalid" }),
	);
	const future = publicFiles(
		publicDetails({ ...env, VODLOOT_PUBLIC_APP: "https://app.vodloot.com" }),
	);
	assert.match(String(future.get("index.html")), /https:\/\/app.vodloot.com/);
	assert.match(String(site.get("_headers")), /form-action 'self'/);
	assert.equal(String(site.get("sitemap.xml")).match(/<loc>/g)?.length, 8);
	assert.equal(site.size, 20);
	for (const name of ["testers", "affiliates"]) {
		const doc = String(site.get(`${name}.html`));
		assert.ok(
			doc.includes(
				`name="${name}" method="post" action="/" data-netlify="true" netlify-honeypot="bot-field"`,
			),
		);
		assert.match(doc, /type="checkbox" name="consent" [^>]*required/);
		assert.doesNotMatch(doc, /type="file"|type="password"|name="form-name"/);
	}
	assert.ok(
		String(site.get("support.html")).includes(
			`mailto:${env.VODLOOT_SUPPORT_EMAIL}`,
		),
	);
	for (const [file, page] of site) {
		if (!file.endsWith(".html")) continue;
		assert.ok(
			String(page).includes(`${env.VODLOOT_SITE_ORIGIN}/vodloot-preview.png`),
		);
		assert.doesNotMatch(
			String(page),
			/app.vodloot.com|noindex|pending review|fixture-private-setting|support inbox has not/,
		);
	}
});

test("static builds reject stale files and linked outputs without overwriting them", (t) => {
	const root = mkdtempSync(join(tmpdir(), "vodloot-site-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const site = join(root, "site");
	const files = publicFiles();
	writeSite(site, files);
	writeSite(site, files);
	const extra = join(site, "private.txt");
	writeFileSync(extra, "keep");
	assert.throws(() => writeSite(site, files), /Unexpected file/);
	const other = join(root, "other");
	symlinkSync(site, other, "dir");
	assert.throws(() => writeSite(other, files), /directory/);
	const linked = join(root, "linked");
	writeSite(linked, new Map());
	symlinkSync(extra, join(linked, "index.html"));
	assert.throws(() => writeSite(linked, files), /Unexpected file/);
	assert.equal(readFileSync(extra, "utf8"), "keep");
});

test("Netlify builds use the primary address and shared membership prices without publishing app files", () => {
	const env = {
		NETLIFY: "true",
		URL: "https://vodloot.netlify.app",
		VODLOOT_SUPPORT_EMAIL: "support@vodloot.com",
		VODLOOT_POLICY_DATE: "2026-01-01",
	};
	assert.throws(() => publicDetails({ ...env, NETLIFY: "false" }));
	assert.throws(() => publicDetails({ ...env, URL: "http://localhost" }));
	for (const URL of [env.URL, "https://vodloot.com"]) {
		const site = publicFiles(publicDetails({ ...env, URL }));
		const page = String(site.get("index.html"));
		assert.ok(page.includes(`rel="canonical" href="${URL}/"`));
		assert.ok(
			String(site.get("sitemap.xml")).includes(`<loc>${URL}/pricing.html`),
		);
		for (const plan of Object.values(offers)) {
			assert.ok(page.includes(plan.price));
			assert.ok(page.includes(`${plan.monthly / 60} hours of transcription`));
		}
		assert.match(String(site.get("site.css")), /\.plan-summary/);
		assert.doesNotMatch(
			page,
			/checkout\.stripe|#plans|127\.0\.0\.1|data-billing/,
		);
	}
});
