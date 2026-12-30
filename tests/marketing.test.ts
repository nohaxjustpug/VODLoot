import assert from "node:assert/strict";
import {
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { publicDetails, publicFiles, writeSite } from "../scripts/marketing.ts";
import { SAMPLE } from "../src/engine.ts";
import { offers } from "../src/plans.ts";

test("only labeled sample, public assets and beta copy reach the standalone site", () => {
	const files = publicFiles();
	assert.deepEqual([...files.keys()].sort(), [
		"affiliates.html",
		"billing.html",
		"demo.js",
		"desktop-radar.png",
		"download.html",
		"how-to-clip-a-vod.html",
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
		"windows-radar.png",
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
	assert.equal(String(site.get("sitemap.xml")).match(/<loc>/g)?.length, 10);
	assert.equal(site.size, 24);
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
		assert.ok(String(site.get("sitemap.xml")).includes(`<loc>${URL}/pricing`));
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

test("desktop setup never publishes an installer and only links an approved account origin", () => {
	const config = {
		origin: "https://vodloot.com",
		email: "support@vodloot.com",
		reviewed: "2026-01-01",
	};
	for (const app of [false, true]) {
		const files = publicFiles({ ...config, app });
		const guide = String(files.get("download.html"));
		assert.equal(files.has("desktop-radar.png"), true);
		assert.equal(files.has("windows-radar.png"), true);
		assert.match(guide, /Windows 11 x64/);
		assert.match(guide, /BitLocker/);
		assert.match(guide, /SmartScreen/);
		assert.match(guide, /unsigned/);
		assert.doesNotMatch(guide, /Run anyway|Open anyway|disable Gatekeeper/i);
		for (const label of [
			"Apple silicon",
			"macOS 14.0",
			"FileVault",
			"ad hoc signature",
			"Apple hasn’t notarized",
			"Gatekeeper",
			"drag VODLoot to Applications",
			"Download for Mac",
			"Download for Windows",
		])
			assert.ok(guide.includes(label), label);
		for (const name of ["mac", "windows"]) {
			assert.equal(guide.includes(`href="/testers#${name}"`), !app);
			assert.ok(
				String(files.get("index.html")).includes(`href="/download#${name}"`),
			);
			assert.ok(
				String(files.get("testers.html")).includes(
					`name="platform" value="${name}" required`,
				),
			);
		}
		assert.match(
			String(files.get("testers.html")),
			/name="windows" [^>]*required/,
		);
		assert.match(String(files.get("testers.html")), /name="mac" [^>]*required/);
		assert.doesNotMatch(
			String(files.get("affiliates.html")),
			/name="(windows|mac|platform)"/,
		);
		assert.match(guide, /Public downloads are closed/);
		assert.match(guide, /free Pro access/);
		for (const computer of ["Mac", "PC"]) {
			const step = guide
				.split(`On your ${computer}, open VODLoot`)[1]
				?.split("</li>")[0];
			assert.ok(step, computer);
			assert.match(step, /License → Connect account/);
			assert.match(
				step,
				/Approve this device<\/strong> within 10 minutes only if the codes match/,
			);
			assert.match(step, /Pro activates automatically/);
			assert.match(step, /href="#manual-link"/);
			assert.doesNotMatch(step, /paste|Get link code|Terminal|PowerShell/i);
		}
		assert.match(
			guide,
			/id="manual-link".*Copy code.*12-character code from your own app/,
		);
		assert.match(guide, /Never use a code someone sent you/);
		assert.match(guide, /Refresh license/);
		assert.match(guide, /Unlink device/);
		assert.match(String(files.get("testers.html")), /installer is unsigned/);
		assert.match(String(files.get("support.html")), /Remove shared data/);
		assert.match(
			String(files.get("privacy.html")),
			/Uninstalling VODLoot leaves local project data/,
		);
		assert.match(
			String(files.get("privacy.html")),
			/InterServer hosts the account service/,
		);
		assert.match(
			String(files.get("sitemap.xml")),
			/vodloot\.com\/download<\/loc>/,
		);
		assert.match(
			String(files.get("billing.html")),
			/Installing the app never starts a subscription/,
		);
		assert.match(
			String(files.get("privacy.html")),
			/don’t sync to your web account/,
		);
		assert.equal(
			guide.includes('href="https://app.vodloot.com/#desktop"'),
			app,
		);
		for (const [filename, page] of files) {
			assert.doesNotMatch(filename, /\.(dmg|exe|pkg|zip|app)$/i);
			if (!filename.endsWith(".html")) continue;
			assert.match(String(page), /href="\/download"/);
			assert.doesNotMatch(
				String(page),
				/href="[^"]*\.(dmg|exe|zip|pkg)|checkout\.stripe/i,
			);
			if (!app) assert.doesNotMatch(String(page), /app\.vodloot\.com/);
		}
	}
});

test("public URLs agree across links, canonical, sharing and sitemap", () => {
	const origin = "https://vodloot.com";
	const site = publicFiles({
		origin,
		email: "support@vodloot.com",
		reviewed: "2026-01-01",
	});
	const sitemap = String(site.get("sitemap.xml"));
	const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((v) => v[1]);
	const documents = [...site.keys()].filter(
		(name) => name.endsWith(".html") && name !== "referral.html",
	);
	assert.equal(urls.length, documents.length);
	assert.equal(new Set(urls).size, documents.length);
	assert.ok(
		String(site.get("robots.txt")).includes(`Sitemap: ${origin}/sitemap.xml`),
	);
	const titles = new Set<string>();
	const descriptions = new Set<string>();
	for (const name of documents) {
		const html = String(site.get(name));
		const path = name === "index.html" ? "/" : `/${name.slice(0, -5)}`;
		const url = origin + path;
		assert.ok(urls.includes(url), url);
		assert.equal(html.match(/rel="canonical"/g)?.length, 1, name);
		assert.ok(html.includes(`rel="canonical" href="${url}"`), name);
		assert.ok(html.includes(`property="og:url" content="${url}"`), name);
		assert.doesNotMatch(html, /href="\/[a-z-]+\.html(?:[?#"])/, name);
		assert.equal(html.match(/<h1\b/g)?.length, 1, name);
		const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
		const description = html.match(/name="description" content="([^"]+)"/)?.[1];
		assert.ok(title && description, name);
		assert.equal(title.match(/VODLoot/g)?.length, 1, title);
		titles.add(title);
		descriptions.add(description);
	}
	assert.equal(titles.size, documents.length);
	assert.equal(descriptions.size, documents.length);
	const home = String(site.get("index.html"));
	const data = home.match(
		/<script type="application\/ld\+json">([^<]+)<\/script>/,
	);
	assert.ok(data);
	assert.deepEqual(JSON.parse(data[1]), {
		"@context": "https://schema.org",
		"@type": "WebSite",
		name: "VODLoot",
		url: `${origin}/`,
	});
	assert.match(home, /href="\/how-to-clip-a-vod"/);
	const guide = String(site.get("how-to-clip-a-vod.html"));
	assert.match(guide, /href="\/#sample"/);
	assert.match(guide, /00:23 – 00:34/);
	assert.ok(guide.includes(SAMPLE.split("\n")[3]));
});

test("branch and deploy previews have no indexing or discovery metadata", () => {
	for (const CONTEXT of ["branch-deploy", "deploy-preview", "dev"]) {
		const files = publicFiles(
			publicDetails({
				NETLIFY: "true",
				CONTEXT,
				URL: "https://vodloot.com",
				VODLOOT_SUPPORT_EMAIL: "support@vodloot.com",
				VODLOOT_POLICY_DATE: "2026-01-01",
			}),
		);
		assert.ok(!files.has("sitemap.xml"));
		for (const [path, html] of files)
			if (path.endsWith(".html")) {
				assert.match(String(html), /noindex,nofollow/);
				assert.doesNotMatch(
					String(html),
					/rel="canonical"|application\/ld\+json|property="og:url"/,
				);
			}
	}
});
