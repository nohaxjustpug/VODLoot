import { analyze, parseTranscript, SAMPLE } from "../src/engine.ts";
import { offers, planSummary, proCrown } from "../src/plans.ts";
import {
	maxRecordingMinutes,
	recordingSizeLabel,
	trialMonthlyMinutes,
} from "../src/recording-limits.ts";
import { download } from "./download.ts";
import { programPage } from "./programs.ts";
import { pagePath, searchTags } from "./search.ts";

export type PublicDetails = {
	origin: string;
	email: string;
	reviewed: string;
	app?: boolean;
	noIndex?: boolean;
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

// The three bracketed cuts and the excerpt come from the original WebVTT.
// The ruler measures elapsed time. Gaps in speech stay empty.
function track(selected: number) {
	const m = picks[selected];
	const x = (time: number) => 2 + (496 * time) / duration;
	const marks = Array.from(
		{ length: 51 },
		(_, i) => `M${x((i * duration) / 50)} 0v${i % 10 ? 4 : 9}`,
	);
	const left = x(m.start_ms);
	const right = x(m.end_ms);
	const blocks = cues.map((c) => {
		const index = m.evidence.indexOf(c.id);
		const fill =
			index === 1
				? "var(--accent)"
				: index >= 0
					? "var(--selection-line)"
					: "var(--edge)";
		return `<rect fill="${fill}" x="${x(c.start_ms) + 2}" y="20" rx="2" width="${x(c.end_ms) - x(c.start_ms) - 4}" height="28"/>`;
	});
	return `<div class="spread ruler" aria-hidden="true">${Array.from({ length: 6 }, (_, i) => `<span>${stamp((i * duration) / 5)}</span>`).join("")}</div>
	<svg class="track" viewBox="0 0 500 56" preserveAspectRatio="none" aria-hidden="true">
	<path d="${marks.join("")}" stroke="var(--muted)" vector-effect="non-scaling-stroke"/>
	${blocks.join("")}
	<g class="cut-range" fill="none" stroke="var(--accent)" stroke-width="2">
	<path d="M${left + 6} 15h-6v38h6M${right - 6} 15h6v38h-6"/>
	</g></svg>`;
}
function demo() {
	return `<section class="desk" aria-label="Sample transcript" id="sample">
    <div class="deskbody">
    <div class="spread"><span class="mono light">Radar / Sample</span><span class="muted mono">WebVTT · ${stamp(duration)}</span></div>
    <h2>The midnight repair club</h2>
    <div aria-live="polite">${picks
			.map((m, i) => {
				const cue = cues.find((c) => c.id === m.evidence[1]);
				if (!cue) throw Error("Sample cut needs an excerpt.");
				return `<div data-cue ${i ? "hidden" : ""}>${track(i)}
     <div class="excerpt"><span class="time">${range(cue)}</span><blockquote>${escapeHTML(cue.text)}</blockquote></div></div>`;
			})
			.join("")}</div>
    </div>
    <div class="spread sub"><span>Suggested cuts · ${picks.length}</span><span>Length</span></div>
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
 <a class="primary" href="/testers">Apply to test ${arrow}</a><a class="textlink" href="/sample.vtt" download>Download full sample transcript ↓</a></dialog>`;
}
function primary(app = false) {
	return app
		? `<a class="primary" href="https://app.vodloot.com/#desktop">Open account ${arrow}</a>`
		: `<a class="primary" href="/testers">Apply to test ${arrow}</a>`;
}
const home = (app = false) => `<div class="hero">
 <section class="lead">
 <p class="mono light">The stream ended. The hunt starts now.</p>
 <h1>Stop watching hours of footage to find <em>one moment.</em></h1>
 <p class="intro">VODLoot finds timestamped highlights in stream VODs and podcasts. Review the transcript, trim clips and add captions on your PC or Mac.</p>
 <div class="actions">${primary(app)}<button type="button" class="secondary" data-open>Explore sample</button></div>
 <p class="caption">Invited testers get Pro free on <a href="/download#windows">Windows</a> and <a href="/download#mac">Mac</a>. No card required.</p>
 </section>${demo()}</div>
 <section id="workflow" class="workflow"><div><p class="mono light">How it works</p><h2>From recording to final cut</h2><p><a href="/how-to-clip-a-vod">How to clip a VOD with timestamps ${arrow}</a></p></div>
 <ol>${[
		[
			"Find the moment",
			"Import a recording or timed transcript you have permission to use. Radar ranks passages and shows the lines around each suggestion.",
		],
		[
			"Make the cut",
			"Save picks in Vault, then trim and arrange clips from one recording. Export a clip or sequence as MP4, MOV, WebM or MKV, or take the timestamps into your editor.",
		],
		[
			"Compare the results",
			"On Pro, enter your post metrics in Intel Lite to compare views, engagement and retention across clips.",
		],
 ]
		.map(
			([label, body], i) =>
				`<li><span class="time">0${i + 1}</span><div><h3>${label}</h3><p>${body}</p></div></li>`,
		)
		.join("")}</ol></section>
 <section class="paths"><h2>Get involved</h2>
 <a href="/testers"><span>Test VODLoot</span><span>Try a real edit with free Pro access and tell us what you’d change.</span>${arrow}</a>
 <a href="/affiliates"><span>Future affiliates</span><span>Share editing tips with an audience? Get the referral details when they’re ready.</span>${arrow}</a></section>
 ${planSummary("/pricing")}`;

const pricing = (
	app = false,
) => `<section class="page"><p class="mono light">Plans / USD</p><h1>Plans and pricing</h1>
<p class="intro">Invited testers get Pro for free. These are planned monthly prices. Paid subscriptions aren’t open yet.</p>
<div class="prices">${[offers.pro, offers.starter, { name: "Trial", price: "$0", recording: maxRecordingMinutes, monthly: trialMonthlyMinutes, description: "Try the full clipping workflow on shorter recordings." }].map((o, i) => `<section class="offer ${!i ? "featured" : ""}"><h2>${o.name}${!i ? proCrown : ""}</h2><p class="money"><strong>${o.price}</strong> ${i === 2 ? "No card required" : "USD / month"}</p><p>${o.description}</p><dl><dt>Per recording</dt><dd>${o.recording} min</dd><dt>Per month</dt><dd>${o.monthly.toLocaleString("en-US")} min</dd></dl></section>`).join("")}</div>
<div class="measure"><h2>What’s included</h2><p>Every plan includes English transcription, Radar, Vault and clip exports. The source file limit is ${recordingSizeLabel}. Each workspace can save up to 20 projects and 32 MiB of project records. Transcription minutes reset on the first of each month at 00:00 UTC. Changing plans preserves usage for that month.</p>
<p>Pro adds Intel Lite for manually tracking published clips. The <a href="/download">Windows and Mac previews</a> use your web account to check access. When free tester access ends, your account returns to Trial. You won’t be charged.</p>
<p>Planned monthly prices exclude applicable tax. You would choose a plan in your web account and pay through Stripe. Paid plans would renew monthly until canceled. <a href="/billing">Review billing and cancellation</a>.</p>
${primary(app)}</div></section>`;

function articles(contact: string) {
	return {
		"how-to-clip-a-vod.html": [
			"How to clip a VOD using transcript timestamps",
			"Find stream highlights without replaying the whole VOD. Try two cuts of the same story, check the context and export a vertical clip with captions.",
			`
 <h2 id="find">Find a moment worth keeping</h2>
 <p>Start with a recording you have permission to edit. A VOD is the replay of a stream. If you have a transcript, search for a specific detail you remember from the stream. A name, an object or a surprising number works better than a common phrase.</p>
 <p>In VODLoot, import the recording for local transcription or start with a timed SRT or WebVTT file. Radar suggests passages to review. You can try this example in the <a href="/#sample">interactive sample transcript</a> without an account.</p>
 <h2 id="timing">Choose the first and last line</h2>
 <p>Choose the 00:00 suggestion and select <strong>Read sample cut</strong>. Find “receipt” and read the lines on either side. Each timestamp marks a place where you could make a cut.</p>
 <ol class="cut-notes">${cues
		.slice(0, 3)
		.map(
			(cue, i) =>
				`<li><span class="time">${range(cue)}</span><strong>${["The setup", "The surprise", "The closing line"][i]}</strong><p>${escapeHTML(cue.text)}</p></li>`,
		)
		.join("")}</ol>
 <p>Try stopping at 00:23. You get the receipt joke, but the biscuit tin from the opening question never comes back. Keep the extra eleven seconds to 00:34 and the tin gets a payoff. Read both versions aloud. Which ending would you keep for someone who missed the stream?</p>
 <p><a href="/sample.vtt" download>Download the sample transcript (.vtt)</a> to compare the timestamps in your editor. A transcript provides the words and timing. You’ll need the matching recording to export video.</p>
 <h2 id="vertical">Frame the clip for short-form video</h2>
 <p>Save the moment in Vault and trim the video at a natural pause. For TikTok, Instagram Reels or YouTube Shorts, preview the clip in 9:16. Choose <strong>Portrait</strong> to keep the whole frame visible over a blurred background. In <strong>Split</strong>, pan the top video to keep the action in view.</p>
 <p>Watch once with the sound off. Check names, numbers and timing, then move any captions that cover the action. Watch again with audio to catch a clipped first word or an abrupt ending.</p>
 <h2 id="export">Export and review</h2>
 <p>Export a single clip or arrange several moments from the same recording into a sequence. Open the exported file on a phone and check the text at normal viewing size before you publish.</p>
 <p>VODLoot is in private beta. <a href="/download">Check Windows and Mac requirements</a> or <a href="/testers">request a tester invitation</a>.</p>`,
		],
		"support.html": [
			"Help and contact",
			"Find your invitation, get help with a recording or report an issue.",
			`
 <h2>Get involved</h2><p><a href="/testers">Request a tester invitation</a> or <a href="/affiliates">join the affiliate interest list</a>. These are separate requests. Neither starts a subscription.</p>
 <h2 id="access">Using a tester invitation</h2>
 <p>Public signup is closed. Your private link works once within 24 hours. Open it while signed out, use the email it was issued for and choose a password. If you refresh before signing up, reopen the original link. Keep it private.</p>
 <p>During testing you get Pro features for free. You won’t need a payment method. If a link has expired, request a replacement from your inviter.</p>
 <h2 id="desktop">Desktop access</h2>
 <p>Follow the setup guide for <a href="/download#setup">Windows</a> or <a href="/download#mac-setup">Mac</a>. Link only a computer you control. Check that your web account uses the invited email before entering the code displayed in the app. If you expected free tester access and see a request to pay, stop and contact support.</p>
 <h2 id="feedback">Tell us about your test</h2>
 <p>In the app, go to <strong>Settings → Write feedback</strong>. Tell us what you hoped to find, what Radar missed, or where an export got stuck. Leave out names, links and private footage details. Choose <strong>Download answers</strong> to keep a copy or <strong>Share with owner</strong> to send feedback. Sharing a usage summary is optional.</p>
 <p>To withdraw feedback and usage summaries, open <strong>Desktop → Shared feedback and usage → Remove shared data</strong> in your web account.</p>
 <h2>Recording or export trouble</h2>
 <p>Use a file with clear English speech. Check <strong>Settings → Recent recording imports</strong> before trying again. Keep your original video in place. If you moved it, select it again in the editor. A transcript alone supplies timestamps. To export a video, you need the matching recording.</p><p>For QuickTime Player, choose <strong>Export as → MOV · QuickTime</strong> in the editor. Open <strong>Settings → Replay quick tour</strong> to revisit the desktop walkthrough.</p>
 <h2 id="contact">Contact VODLoot</h2><p>${contact}</p>
 <p>Include the affected feature, app or browser version, approximate time and any error message. For content concerns, describe what you own and identify the material. For billing questions, include the charge date and amount. Never send passwords, invitation links, activation codes, card details or identity documents.</p>
 <p><a href="/billing">Billing and refunds</a> · <a href="/privacy">Data and deletion</a></p>`,
		],
		"billing.html": [
			"Billing, cancellations and refunds",
			"Beta access is free. VODLoot does not accept real payments today.",
			`
 <h2>Free testing</h2><p>Invited testers get Pro without a card. When testing ends your account returns to Trial limits. There is no automatic charge. To end access sooner, <a href="/support#contact">contact support</a>.</p>
 <h2>Planned paid access</h2><p>Starter and Pro would be monthly digital subscriptions in US dollars plus applicable tax. You would select a plan in your web account and confirm payment with Stripe in your browser. The desktop app would refresh your license after VODLoot verifies payment. Installing the app never starts a subscription. No physical goods are shipped.</p>
 <h2>Cancellation</h2><p>The planned cancellation path is <strong>Settings → Subscription → Cancel subscription</strong> before renewal. Access would continue through the paid period, then return to Trial. Removing the app won’t cancel billing. Cancellation stops future renewals. It doesn’t request a refund.</p>
 <h2>Refunds and disputes</h2><p>There is no beta fee to refund. If you see a charge you believe is from VODLoot, <a href="/support#contact">report it to support</a> with the date, amount and description on your statement. If you suspect unauthorized use, contact your card issuer promptly. Paid refund eligibility and processing terms will be published before sales open.</p>`,
		],
		"privacy.html": [
			"Privacy",
			"How VODLoot handles your details on this site and in the private workspace.",
			`
 <h2>Public sample</h2><p>The sample uses an original transcript. You can explore it without an account. We do not add advertising trackers, analytics scripts or media uploads to this site. Netlify receives connection information such as your IP address when delivering the site.</p>
 <h2 id="interest">Tester and affiliate requests</h2>
 <p>Netlify hosts this site and stores form submissions. Its spam checks use Akismet. Our private dashboard on InterServer keeps your email, form answers, submission date and permission to contact you about the program you chose. For tester requests, this includes your Windows or Mac choice and compatibility confirmation. We keep the two lists separate.</p>
 <p>To send a tester invitation, we share your email address and the message, including your private signup link, with Resend. The link works once and expires after 24 hours. We record the sending status and when Resend accepts the message. Replies go to our support inbox in Zoho Mail.</p>
 <p>You can withdraw by replying or <a href="/support#contact">contacting support</a>. We remove requests from our active lists and notification inbox when you withdraw or when we finish reviewing the program. We keep a coded record to prevent old requests from reappearing. Providers process connection and delivery information such as IP addresses and may keep separate security logs and backups.</p>
 <h2>Private accounts</h2><p>InterServer hosts the account service. VODLoot stores your email, a password hash, device link and plan status to sign you in and verify your license. An essential secure session cookie lasts up to 12 hours. Security and operational records help investigate failed sign-ins and service issues. The app tracks transcription limits locally on your PC or Mac.</p>
 <h2>Sharing feedback</h2>
 <p>Download answers to keep a private copy. Only “Share with owner” sends answers to VODLoot. The latest response is tied to your account for up to 90 days. The owner sees comments without account names, so avoid identifying details. You can also include a monthly desktop summary of transcription time and project count. We keep these summaries for up to six calendar months. Remove both from Desktop in your web account. Previously created encrypted backups may retain older copies until they expire.</p>
 <h2>Desktop app and licenses</h2>
 <p>The desktop app processes recordings locally. Desktop projects, transcripts, saved cuts and edits stay in your local user profile. Anyone with access to that profile may be able to open them. These files don’t sync to your web account. Deleting your account online doesn’t remove local files or exported clips.</p>
 <p>When you activate the app, VODLoot associates a device identifier with your web account to check your license. The app contacts VODLoot periodically to refresh that access. Activation doesn’t require sending your recordings or transcripts.</p>
 <h2>Recordings and projects</h2><p>During this desktop beta, the account server does not receive your media or projects. VODLoot prepares temporary audio on your computer for transcription and retries, then schedules it for cleanup.</p>
 <p>Whisper transcribes speech on your computer. Radar ranks transcript passages. Your workspace keeps project titles, transcripts, highlights, notes, edits, feedback and usage. An edit can retain the source filename, size, duration and a fingerprint to recognize your file. Intel Lite saves the links and metrics you enter. It doesn’t sign in to social networks.</p>
 <h2>Access and retention</h2><p>In web <strong>Settings</strong> you can export or delete your web account data. This includes feedback and usage summaries you shared. Earlier encrypted backups, downloads and operational totals have separate lifetimes.</p>
 <p>On your PC or Mac, finish or cancel active imports and use <strong>Settings → Project data → Delete project</strong> to remove individual projects. Uninstalling VODLoot leaves local project data in your Windows or macOS profile. Completed recording job history is eligible for cleanup after 30 days. You control the original recordings and exported files.</p>
 <p>Invited testers do not enter payment details.</p>
 <p>For access, correction or deletion help, <a href="/support#contact">contact support</a>. Don’t include private recordings in your message.</p>`,
		],
		"terms.html": [
			"Site and beta terms",
			"VODLoot is an invitation-only tool for finding, reviewing and exporting highlights.",
			`
 <h2>Joining a list</h2><p>Use your own email. Requesting an invitation doesn’t guarantee access. Affiliate interest is optional and creates no partnership, payment or permission to represent VODLoot. A future referral program would have separate terms.</p>
 <h2>Access</h2><p>Use the Windows or Mac preview only through a private invitation. Keep your account, invitation and activation codes private. Use your desktop license only on your own device. Don’t redistribute the private installer. Stay within the <a href="/pricing">recording and usage limits</a>. Testing is free and may end. Export important work and keep your original recordings.</p>
 <h2>Content and permission</h2><p>Only use material you own or have permission to process. Obtain any permissions needed for the people, speech and music in it. You keep your rights in your material and allow VODLoot to process and store it to provide the service.</p>
 <p>Do not bypass platform controls, infringe rights, submit unlawful material, attack the service or attempt to access someone else’s workspace. Access can be restricted to protect users or investigate misuse.</p>
 <h2>Review before sharing</h2><p>Transcription and highlight suggestions can be wrong. Check the source and surrounding context before exporting or publishing. You decide what to publish and where. VODLoot does not guarantee audience results, eligibility or earnings.</p>
 <h2>Ending access</h2><p>You can stop using the service or request help with account deletion. Read the <a href="/privacy">privacy notice</a> and <a href="/billing">billing terms</a>. <a href="/support#contact">Contact support</a> about rights concerns or account questions.</p>`,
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
		const label = escapeHTML(
			title.includes("VODLoot") ? title : `${title} · VODLoot`,
		);
		const program = file === "testers.html" || file === "affiliates.html";
		const cta = details?.app
			? '<a class="secondary beta" href="https://app.vodloot.com/#desktop">Open account</a>'
			: file === "testers.html"
				? '<a class="secondary beta" href="/#sample">See sample</a>'
				: `<a class="secondary beta" href="/testers">Test VODLoot ${arrow}</a>`;
		const desc = escapeHTML(description);
		result.set(
			file,
			`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${label}</title><meta name="description" content="${desc}"><meta name="theme-color" content="#0b0b0d">
 ${searchTags(details?.noIndex ? undefined : url, file)}
 <meta property="og:site_name" content="VODLoot"><meta property="og:type" content="website"><meta property="og:title" content="${file === "index.html" ? "VODLoot · The stream ended. The hunt starts now." : label}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${url ?? ""}/vodloot-preview.png"><meta property="og:image:alt" content="The VODLoot sample transcript and highlight timeline"><meta name="twitter:card" content="summary_large_image">
 ${program ? '<script defer src="/interest.js"></script>' : ""}<link rel="icon" href="/vodloot.svg"><link rel="apple-touch-icon" href="/vodloot-icon.png"><link rel="stylesheet" href="/site.css"><script type="module" src="/motion.js"></script>${file === "index.html" ? '<script defer src="/demo.js"></script>' : ""}</head>
 <body><a class="skip" href="#main">Skip to content</a>
 <header>${brand}<nav aria-label="Main"><a href="/#workflow">Workflow</a>${[
		"Download",
		"Pricing",
		"Affiliates",
 ]
		.map((label) => {
			const path = `${label.toLowerCase()}.html`;
			return `<a href="${pagePath(path)}"${file === path ? ' aria-current="page"' : ""}>${label}</a>`;
		})
		.join("")}</nav>${cta}</header>
 <main id="main">${body}</main>
 <footer>${brand}<nav aria-label="Information"><a href="/download">Download</a><a href="/testers">Testers</a><a href="/affiliates">Affiliates</a><a href="/pricing">Pricing</a><a href="/support#contact">Support</a><a href="/billing">Billing &amp; refunds</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
 ${details ? "" : "<small>Private preview · Policies pending review</small>"}</footer></body></html>`,
		);
	}
	add(
		"index.html",
		"VODLoot | Stream and podcast highlight finder",
		"Find highlights in long VODs and podcasts with VODLoot. Review timestamps, trim video and export captioned clips for TikTok, Reels or Shorts on Windows and Mac.",
		home(details?.app),
	);
	add(
		"download.html",
		"Download VODLoot for Windows and Mac | Private beta",
		"Check Windows 11 x64 and Apple silicon Mac requirements, request access to the private preview and learn how to install VODLoot and link your desktop license.",
		download(details?.app),
	);
	add(
		"pricing.html",
		"VODLoot pricing | Trial, Starter and Pro",
		"Compare Trial, Starter and Pro recording limits. Invited testers get free Pro with no automatic subscription.",
		pricing(details?.app),
	);
	for (const name of ["testers", "affiliates"] as const) {
		const { title, description, body } = programPage(name, details?.email);
		add(
			`${name}.html`,
			name === "testers"
				? "Test VODLoot | Windows and Mac private beta"
				: title,
			description,
			body,
		);
	}
	for (const [file, [title, desc, copy]] of Object.entries(articles(contact))) {
		// Preserve existing support links and generate local links for the
		// remaining headings from these static, plain-text policy sections.
		const links: string[] = [];
		const article = copy.replace(
			/<h2(?: id="([^"]+)")?>([^<]+)<\/h2>/g,
			(_, existing, heading: string) => {
				const id =
					existing || heading.toLowerCase().replace(/[^a-z0-9]+/g, "-");
				links.push(`<a href="#${id}">${heading}</a>`);
				return `<h2 id="${id}">${heading}</h2>`;
			},
		);
		// An invitation disclosure changed only the privacy notice.
		const revision =
			file === "privacy.html" && details && details.reviewed < "2026-12-29"
				? "2026-12-29"
				: details?.reviewed;
		add(
			file,
			title,
			desc,
			`<article class="page measure guide"><p class="mono light">VODLoot / ${file === "how-to-clip-a-vod.html" ? "Editing guide" : revision ? `Updated ${escapeHTML(revision)}` : "Preview"}</p><h1>${title}</h1><p class="intro">${desc}</p>
			<div class="guide-body"><nav aria-label="On this page">${links.join("")}</nav><div>${article}</div></div></article>`,
		);
	}
	return result;
}
