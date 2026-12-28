import { programPage } from "./programs.ts";
import { analyze, parseTranscript, SAMPLE } from "../src/engine.ts";
import { offers, planSummary, proCrown } from "../src/plans.ts";
import {
	trialMonthlyMinutes,
	maxRecordingMinutes,
	recordingSizeLabel,
} from "../src/recording-limits.ts";

export type PublicDetails = {
	origin: string;
	email: string;
	reviewed: string;
	app?: boolean;
};
const escapeHTML = (v: string) =>
	v
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
const arrow = '<span class="arrow" aria-hidden="true">→</span>';
const cues = parseTranscript(SAMPLE);
const picks = analyze(cues, "preview");
const duration = cues[cues.length - 1].end_ms;
const stamp = (ms: number) => new Date(ms).toISOString().slice(14, 19);
const range = (m: { start_ms: number; end_ms: number }) =>
	`${stamp(m.start_ms)} – ${stamp(m.end_ms)}`;
const brand =
	'<a class="logo" href="/" aria-label="VODLoot home"><img src="/vodloot.svg" alt="" width="34" height="34">VODLoot</a>';

function track(selected: number) {
	const m = picks[selected];
	const block = (c: (typeof cues)[number]) =>
		`<rect x="${(500 * c.start_ms) / duration}" y="8" width="${(500 * (c.end_ms - c.start_ms)) / duration - 2}" height="26"/>`;
	return `<svg class="track" viewBox="0 0 500 42" preserveAspectRatio="none" aria-hidden="true">
 <g fill="#434149">${cues.map(block).join("")}</g>
 <g class="cut-range" fill="var(--accent)">
 ${cues.filter((c) => m.evidence.includes(c.id)).map(block).join("")}
 <path d="M${(500 * m.start_ms) / duration + 1} 0v42 M${(500 * m.end_ms) / duration - 3} 0v42" stroke="var(--accent-hover)" stroke-width="2"/></g></svg>`;
}
function demo() {
	return `<section class="desk" aria-label="Sample transcript" id="sample">
    <div class="deskbody">
    <div class="spread"><span class="mono light">Radar / Sample</span><span class="muted mono">WEBVTT</span></div>
    <h2>The midnight repair club</h2>
    <div aria-live="polite">${picks
			.map((m, i) => {
				const cue = cues.find((c) => c.id === m.evidence[1]);
				if (!cue) throw Error("Sample cut needs an excerpt.");
				return `<div data-cue ${i ? "hidden" : ""}>${track(i)}<div class="spread ruler"><span>00:00</span><span>${stamp(duration)}</span></div>
     <div class="excerpt"><span class="time">${range(cue)}</span><blockquote>${escapeHTML(cue.text)}</blockquote></div></div>`;
			})
			.join("")}</div>
    </div>
    <div class="spread sub"><span>Suggested cuts</span><span>Length</span></div>
    ${picks.map((m, i) => `<button type="button" data-pick="${i}" aria-pressed="${i === 0}"><span class="time">${stamp(m.start_ms)}</span><span>${escapeHTML(m.title)}</span><span class="muted">${(m.end_ms - m.start_ms) / 1000}s</span></button>`).join("")}
    <div class="deskbody read"><button class="textlink" type="button" data-open>Read sample cut ${arrow}</button></div>
 </section>
 <dialog aria-labelledby="clip-heading"><div class="spread"><span class="mono light">Sample transcript</span><button type="button" class="secondary" data-close>Close</button></div>
 <h2 id="clip-heading">The midnight repair club</h2>
 ${picks
		.map(
			(
				m,
				i,
			) => `<div data-context ${i ? "hidden" : ""}><p class="time">${range(m)}</p>
 ${cues
		.filter((c) => m.evidence.includes(c.id))
		.map(
			(c, j) =>
				`<p class="line ${j === 1 ? "highlight" : ""}"><span class="time">${stamp(c.start_ms)}</span>${escapeHTML(c.text)}</p>`,
		)
		.join("")}
 <h3>Why Radar picked it</h3><p>${escapeHTML(m.reason)}</p></div>`,
		)
		.join("")}
 <a class="primary" href="/testers.html">Apply to test ${arrow}</a><a class="textlink" href="/sample.vtt" download>Download full sample transcript ↓</a></dialog>`;
}
function primary(app = false) {
	return app
		? `<a class="primary" href="https://app.vodloot.com/">Open VODLoot ${arrow}</a>`
		: `<a class="primary" href="/testers.html">Apply to test ${arrow}</a>`;
}
const home = (app = false) => `<div class="hero">
 <section class="lead">
 <p class="mono light">The stream ended. The hunt starts now.</p>
 <h1>Stop watching hours of footage to find <em>one moment.</em></h1>
 <p class="intro">VODLoot finds highlights in streams and podcasts you have permission to clip. Review the transcript, trim your picks and export a clip or sequence.</p>
 <div class="actions">${primary(app)}<button type="button" class="secondary" data-open>Explore sample</button></div>
 <p class="caption">Invited testers get Pro for free. No card required.</p>
 </section>${demo()}</div>
 <section id="workflow" class="workflow"><div><p class="mono light">How it works</p><h2>From source to shortlist.</h2></div>
 <ol>${[
		[
			"Find the moment",
			"Bring a recording you have permission to use, or import a timed transcript. Radar ranks passages by what was said and shows the surrounding lines.",
		],
		[
			"Make the cut",
			"Save picks in Vault, set the in and out points, then arrange clips from one recording. Export an MP4 in a compatible browser or take the timestamps into your editor.",
		],
		[
			"Compare the results",
			"With Pro, enter your post metrics in Intel Lite. Compare views, engagement and retention side by side. You choose what to try next.",
		],
 ]
		.map(
			([label, body], i) =>
				`<li><span class="time">0${i + 1}</span><div><h3>${label}</h3><p>${body}</p></div></li>`,
		)
		.join("")}</ol></section>
 <section class="paths"><h2>Get involved.</h2>
 <a href="/testers.html"><span>Test VODLoot</span><span>Try a real edit with free Pro access and tell us what you’d change.</span>${arrow}</a>
 <a href="/affiliates.html"><span>Future affiliates</span><span>Share editing tips with an audience? Get the referral details when they’re ready.</span>${arrow}</a></section>
 ${planSummary("/pricing.html")}`;

const pricing = (
	app = false,
) => `<section class="page"><p class="mono light">Plans / USD</p><h1>Plans and pricing.</h1>
<p class="intro">Invited testers get Pro for free. Paid subscriptions are planned and unavailable for purchase today.</p>
<div class="prices">${[offers.pro, offers.starter, { name: "Trial", price: "$0", recording: maxRecordingMinutes, monthly: trialMonthlyMinutes, description: "Try the full clipping workflow on shorter recordings." }].map((o, i) => `<section class="offer ${!i ? "featured" : ""}"><h2>${o.name}${!i ? proCrown : ""}</h2><p class="money"><strong>${o.price}</strong> ${i === 2 ? "No card required" : "USD / month"}</p><p>${o.description}</p><dl><dt>Per recording</dt><dd>${o.recording} min</dd><dt>Per month</dt><dd>${o.monthly.toLocaleString("en-US")} min</dd></dl></section>`).join("")}</div>
<div class="measure"><h2>What’s included</h2><p>Every plan includes English transcription, Radar, Vault and clip exports. The source file limit is ${recordingSizeLabel}. Each private account can save up to 20 projects and 32 MiB of project records. Transcription minutes reset on the first of each month at 00:00 UTC. Changing plans preserves usage for that month.</p>
<p>Pro adds Intel Lite for manually tracking published clips. When free tester access ends, your account returns to Trial. You won’t be charged.</p>
<p>Planned monthly prices exclude applicable tax. Paid plans would renew monthly until canceled. <a href="/billing.html">Review billing and cancellation</a>.</p>
${primary(app)}</div></section>`;

function articles(contact: string) {
	return {
		"support.html": [
			"Help and contact",
			"Find your invitation, get help with a recording or report an issue.",
			`
 <h2>Get involved</h2><p><a href="/testers.html">Request a tester invitation</a> or <a href="/affiliates.html">join the affiliate interest list</a>. These are separate requests. Neither starts a subscription.</p>
 <h2 id="access">Using a tester invitation</h2>
 <p>Public signup is closed. Your private link works once within 24 hours. Open it while signed out, use the email it was issued for and choose a password. If you refresh before signing up, reopen the original link. Keep it private.</p>
 <p>During testing you get Pro features for free. You won’t need a payment method. If a link has expired, request a replacement from your inviter.</p>
 <h2>Recording or export trouble</h2>
 <p>Use a file with clear English speech. Check <strong>Settings → Recent recording imports</strong> before trying again. For video exports, reattach the original file if you reopened your project. A transcript alone can provide timestamps, but it has no video to export.</p>
 <h2 id="contact">Contact VODLoot</h2><p>${contact}</p>
 <p>Include the affected feature, browser, approximate time and any error message. For content concerns, describe what you own and identify the material. For billing questions, include the charge date and amount. Never send passwords, invitation links, card details or identity documents.</p>
 <p><a href="/billing.html">Billing and refunds</a> · <a href="/privacy.html">Data and deletion</a></p>`,
		],
		"billing.html": [
			"Billing, cancellations and refunds",
			"Beta access is free. VODLoot does not accept real payments today.",
			`
 <h2>Free testing</h2><p>Invited testers get Pro without a card. When testing ends your account returns to Trial limits. There is no automatic charge. To end access sooner, <a href="/support.html#contact">contact support</a>.</p>
 <h2>Planned paid access</h2><p>Starter and Pro would be monthly digital subscriptions in US dollars plus applicable tax. Customers would choose a plan and confirm payment on Stripe. Access would appear in the signed-in workspace once payment is confirmed. No physical goods are shipped.</p>
 <h2>Cancellation</h2><p>The planned cancellation path is <strong>Settings → Subscription → Cancel subscription</strong> before renewal. Access would continue through the paid period, then return to Trial. Cancellation stops future renewals. It doesn’t request a refund.</p>
 <h2>Refunds and disputes</h2><p>There is no beta fee to refund. If you see a charge you believe is from VODLoot, <a href="/support.html#contact">report it to support</a> with the date, amount and description on your statement. If you suspect unauthorized use, contact your card issuer promptly. Paid refund eligibility and processing terms will be published before sales open.</p>`,
		],
		"privacy.html": [
			"Privacy",
			"How VODLoot handles your details on this site and in the private workspace.",
			`
 <h2>Public sample</h2><p>The sample uses an original transcript. You can explore it without an account. We do not add advertising trackers, analytics scripts or media uploads to this site. Netlify receives connection information such as your IP address when delivering the site.</p>
 <h2 id="interest">Tester and affiliate requests</h2>
 <p>Netlify hosts this site and stores submissions. Its spam checks use Akismet. When you submit a form we receive your email, your answer about editing or your audience, and your permission to contact you about that program. Our inbox uses Zoho Mail. Hosting, spam and mail providers process connection and delivery information such as IP addresses.</p>
 <p>We use your request to review interest and contact you about the program you chose. Each list is separate. You can withdraw by replying to a message or <a href="/support.html#contact">contacting support</a>. We remove requests from our active lists and notification inbox when you withdraw or when we finish reviewing the program. Providers may keep separate security logs and backups.</p>
 <h2>Private accounts</h2><p>VODLoot stores your email, a password hash, usage and plan status to sign you in and enforce limits. An essential secure session cookie lasts up to 12 hours. Security and operational records help investigate failed sign-ins, processing errors and service capacity.</p>
 <h2>Recordings and projects</h2><p>For the hosted workflow, your browser prepares audio from your recording and sends the audio and project name to the server. The original video stays in your browser. Audio is queued for transcription and retries, then scheduled for cleanup.</p>
 <p>Whisper transcribes speech on the processing machine. Radar ranks transcript passages. Your workspace keeps project titles, transcripts, highlights, notes, edits, feedback and usage. An edit can retain the source filename, size, duration and a fingerprint to recognize your file. Intel Lite saves the links and metrics you enter. It doesn’t sign in to social networks.</p>
 <h2>Access and retention</h2><p>Workspace operators administer the service and backups. Completed recording job history is eligible for cleanup after 30 days. Saved projects remain separate. Under <strong>Settings</strong> you can export your workspace or delete your account. Finish or cancel active imports first. Deletion removes the live account and its projects. Earlier encrypted backups, downloaded files and operational totals have separate lifetimes.</p>
 <p>Invited testers do not enter payment details.</p>
 <p>For access, correction or deletion help, <a href="/support.html#contact">contact support</a>. Don’t include private recordings in your message.</p>`,
		],
		"terms.html": [
			"Site and beta terms",
			"VODLoot is an invitation-only tool for finding, reviewing and exporting highlights.",
			`
 <h2>Joining a list</h2><p>Use your own email. Requesting an invitation doesn’t guarantee access. Affiliate interest is optional and creates no partnership, payment or permission to represent VODLoot. A future referral program would have separate terms.</p>
 <h2>Access</h2><p>Keep your account and invitation private. Stay within the <a href="/pricing.html">recording and usage limits</a>. Testing is free and may end. Export important work and keep your original recordings.</p>
 <h2>Content and permission</h2><p>Only use material you own or have permission to process. Obtain any permissions needed for the people, speech and music in it. You keep your rights in your material and allow VODLoot to process and store it to provide the service.</p>
 <p>Do not bypass platform controls, infringe rights, submit unlawful material, attack the service or attempt to access someone else’s workspace. Access can be restricted to protect users or investigate misuse.</p>
 <h2>Review before sharing</h2><p>Transcription and highlight suggestions can be wrong. Check the source and surrounding context before exporting or publishing. You decide what to publish and where. VODLoot does not guarantee audience results, eligibility or earnings.</p>
 <h2>Ending access</h2><p>You can stop using the service or request help with account deletion. Read the <a href="/privacy.html">privacy notice</a> and <a href="/billing.html">billing terms</a>. <a href="/support.html#contact">Contact support</a> about rights concerns or account questions.</p>`,
		],
	};
}

export function pages(details?: PublicDetails) {
	const contact = details
		? `Email <a href="mailto:${escapeHTML(details.email)}">${escapeHTML(details.email)}</a> for support, billing, privacy or rights requests.`
		: "During private testing, use the contact channel in your invitation. Public contact details are hidden in this preview.";
	const result = new Map<string, string>();
	function add(file: string, title: string, description: string, body: string) {
		const url = details?.origin;
		const label = escapeHTML(title);
		const program = file === "testers.html" || file === "affiliates.html";
		const cta = details?.app
			? '<a class="secondary beta" href="https://app.vodloot.com/">Open VODLoot</a>'
			: file === "testers.html"
				? '<a class="secondary beta" href="/#sample">See sample</a>'
				: `<a class="secondary beta" href="/testers.html">Test VODLoot ${arrow}</a>`;
		const desc = escapeHTML(description);
		result.set(
			file,
			`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${label} · VODLoot</title><meta name="description" content="${desc}"><meta name="theme-color" content="#0b0b0d">
 ${url ? `<link rel="canonical" href="${url}/${file === "index.html" ? "" : file}">` : '<meta name="robots" content="noindex,nofollow">'}
 <meta property="og:site_name" content="VODLoot"><meta property="og:type" content="website"><meta property="og:title" content="VODLoot · ${file === "index.html" ? "The stream ended. The hunt starts now." : label}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${url ?? ""}/vodloot-preview.png"><meta property="og:image:alt" content="The VODLoot sample transcript and highlight timeline"><meta name="twitter:card" content="summary_large_image">
 ${program ? '<script defer src="/interest.js"></script>' : ""}<link rel="icon" href="/vodloot.svg"><link rel="apple-touch-icon" href="/vodloot-icon.png"><link rel="stylesheet" href="/site.css"><script type="module" src="/motion.js"></script>${file === "index.html" ? '<script defer src="/demo.js"></script>' : ""}</head>
 <body><a class="skip" href="#main">Skip to content</a>
 <header>${brand}<nav aria-label="Main"><a href="/#workflow">How it works</a><a href="/pricing.html">Pricing</a><a href="/affiliates.html">Affiliates</a></nav>${cta}</header>
 <main id="main">${body}</main>
 <footer>${brand}<nav aria-label="Information"><a href="/testers.html">Testers</a><a href="/affiliates.html">Affiliates</a><a href="/pricing.html">Pricing</a><a href="/support.html#contact">Support</a><a href="/billing.html">Billing &amp; refunds</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav>
 ${details ? "" : "<small>Private preview · Policies pending review</small>"}</footer></body></html>`,
		);
	}
	add(
		"index.html",
		"Find highlights in your recordings",
		"VODLoot helps clippers find timestamped highlights, check the transcript, trim clips and export video from authorized recordings.",
		home(details?.app),
	);
	add(
		"pricing.html",
		"Plans and pricing",
		"Compare Trial, Starter and Pro recording limits. Invited testers get free Pro with no automatic subscription.",
		pricing(details?.app),
	);
	for (const name of ["testers", "affiliates"] as const) {
		const { title, description, body } = programPage(name, details?.email);
		add(`${name}.html`, title, description, body);
	}
	for (const [file, [title, desc, copy]] of Object.entries(articles(contact)))
		add(
			file,
			title,
			desc,
			`<article class="page measure"><p class="mono light">VODLoot / ${details ? `Updated ${escapeHTML(details.reviewed)}` : "Preview"}</p><h1>${title}</h1><p class="intro">${desc}</p>${copy}</article>`,
		);
	return result;
}
