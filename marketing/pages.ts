import { analyze, parseTranscript, SAMPLE } from "../src/engine.ts";
import { offers, planSummary, proCrown } from "../src/plans.ts";
import {
	maxRecordingMinutes,
	recordingSizeLabel,
	trialMonthlyMinutes,
} from "../src/recording-limits.ts";
import { programPage } from "./programs.ts";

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
 ${cues
		.filter((c) => m.evidence.includes(c.id))
		.map(block)
		.join("")}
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
		? `<a class="primary" href="https://app.vodloot.com/#desktop">Open account ${arrow}</a>`
		: `<a class="primary" href="/testers.html">Apply to test ${arrow}</a>`;
}
const home = (app = false) => `<div class="hero">
 <section class="lead">
 <p class="mono light">The stream ended. The hunt starts now.</p>
 <h1>Stop watching hours of footage to find <em>one moment.</em></h1>
 <p class="intro">Find highlights in streams and podcasts you have permission to clip. VODLoot transcribes the audio, ranks moments and exports your picks on your computer.</p>
 <div class="actions">${primary(app)}<button type="button" class="secondary" data-open>Explore sample</button></div>
 <p class="caption">Invited testers get Pro for free. No card required. <a href="/download.html">Windows beta details</a></p>
 </section>${demo()}</div>
 <section id="workflow" class="workflow"><div><p class="mono light">How it works</p><h2>From source to shortlist.</h2></div>
 <ol>${[
		[
			"Find the moment",
			"Bring a recording you have permission to use, or import a timed transcript. Radar ranks passages by what was said and shows the surrounding lines.",
		],
		[
			"Make the cut",
			"Save picks in Vault, set the in and out points, then arrange clips from one recording. Save one clip or the whole sequence as an MP4, or take the timestamps into your editor.",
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

function download(app = false) {
	const account = app
		? `<a class="primary" href="https://app.vodloot.com/#desktop">Open account ${arrow}</a>`
		: `<a class="primary" href="/testers.html">Request an invite ${arrow}</a>`;
	return `<section class="hero download-guide">
 <div class="download-copy">
 <p class="mono light">Desktop / Planned private beta</p>
 <h1>VODLoot <em>for Windows.</em></h1>
 <p class="intro">Go from a long recording to a shortlist of clips. Transcribe, trim and export without uploading your footage.</p>
 <p class="download-platform">Windows 11 x64 <span aria-hidden="true">·</span> Encrypted drive <span aria-hidden="true">·</span> 4&nbsp;GiB&nbsp;free after install</p>
 <div class="actions">${account}<a class="secondary" href="/#sample">Explore sample</a></div>
 <p class="caption">Public downloads are closed. Invitations include free Pro access during testing. No card required.</p>
 </div>
 <figure class="download-preview">
 <a href="/desktop-radar.png" aria-label="View the full-size Mac app preview"><img src="/desktop-radar.png" alt="Radar showing three suggested highlights on the sample transcript timeline" width="2880" height="1782"></a>
 <figcaption class="spread"><span>Radar · Mac preview</span><a href="/desktop-radar.png">Full size <span aria-hidden="true">↗</span></a></figcaption>
 </figure></section>
 <section class="workflow" id="setup">
 <div><p class="mono light">For invited testers</p><h2>Set up your PC.</h2>
 <p>Link one computer at a time. You’ll need internet access for activation and to renew your license at least once every 24 hours.</p>
 <p><a href="/support.html#access">Help with an invitation</a></p></div>
 <ol>
 <li><span class="time">01</span><div><h3>Use your invitation</h3>
 <p>While signed out, open your one-time invitation within 24 hours. Register with the invited email. Check that <strong>Desktop</strong> shows free Pro access.</p></div></li>
 <li><span class="time">02</span><div><h3>Check the installer</h3>
 <p>In Desktop, select <strong>Download for Windows</strong>, then <strong>Check downloaded file</strong>. Choose the saved installer. This preview is unsigned. If the check fails, a warning appears or Windows asks for administrator access, stop and <a href="/support.html#contact">contact support</a>. Otherwise, run Setup in your own Windows account.</p></div></li>
 <li><span class="time">03</span><div><h3>Link your device</h3>
 <p>In the app, choose <strong>License → Get link code</strong>. Enter the code shown on your PC in ${app ? '<a href="https://app.vodloot.com/#desktop">Desktop</a>' : "the Desktop section"} of your web account and choose <strong>Approve device</strong> within 10 minutes. Only approve your own PC. Back in the app, select <strong>Refresh license</strong> if Pro hasn’t appeared.</p></div></li>
 </ol></section>
 <section class="download-help" aria-labelledby="compatibility">
 <h2 id="compatibility">Before you install</h2>
 <details><summary>Will it work on my computer?</summary><p>We’re preparing the first round for Windows 11 on x64 processors. Check <strong>Settings → System → About → System type</strong>. Use a local NTFS drive with Device Encryption or BitLocker on. Leave at least 4 GiB free after installation, plus room for recordings and exports. There’s no tester download for Mac or Windows on Arm.</p></details>
 <details><summary>What happens to my recordings?</summary><p>The app processes media on your PC. Keep your source recordings for future edits. Desktop projects are stored locally and don’t sync to your web account. <a href="/privacy.html">Read about your data</a>.</p></details>
 <details><summary>Can I move to another PC?</summary><p>In your web account, open Desktop and choose <strong>Unlink device</strong>. Link your new PC using its own code. Your projects stay on the previous PC. Uninstalling the app leaves them there, too.</p></details>
 <details><summary>Do testers need a subscription?</summary><p>No. A tester invitation includes Pro during testing. It never starts a paid subscription. <a href="/pricing.html">Compare plan limits</a>.</p></details>
 <details><summary>What if SmartScreen blocks the app?</summary><p>Cancel the installation, leave your security settings in place and <a href="/support.html#contact">contact support</a>. Include the message you see, without sharing your activation code or invitation.</p></details>
 </section>`;
}

const pricing = (
	app = false,
) => `<section class="page"><p class="mono light">Plans / USD</p><h1>Plans and pricing.</h1>
<p class="intro">Invited testers get Pro for free. Paid subscriptions are planned and unavailable for purchase today.</p>
<div class="prices">${[offers.pro, offers.starter, { name: "Trial", price: "$0", recording: maxRecordingMinutes, monthly: trialMonthlyMinutes, description: "Try the full clipping workflow on shorter recordings." }].map((o, i) => `<section class="offer ${!i ? "featured" : ""}"><h2>${o.name}${!i ? proCrown : ""}</h2><p class="money"><strong>${o.price}</strong> ${i === 2 ? "No card required" : "USD / month"}</p><p>${o.description}</p><dl><dt>Per recording</dt><dd>${o.recording} min</dd><dt>Per month</dt><dd>${o.monthly.toLocaleString("en-US")} min</dd></dl></section>`).join("")}</div>
<div class="measure"><h2>What’s included</h2><p>Every plan includes English transcription, Radar, Vault and clip exports. The source file limit is ${recordingSizeLabel}. Each workspace can save up to 20 projects and 32 MiB of project records. Transcription minutes reset on the first of each month at 00:00 UTC. Changing plans preserves usage for that month.</p>
<p>Pro adds Intel Lite for manually tracking published clips. The <a href="/download.html">Windows preview</a> uses your web account to check access. When free tester access ends, your account returns to Trial. You won’t be charged.</p>
<p>Planned monthly prices exclude applicable tax. You would choose a plan in your web account and pay through Stripe. Paid plans would renew monthly until canceled. <a href="/billing.html">Review billing and cancellation</a>.</p>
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
 <h2 id="desktop">Desktop access</h2>
 <p>See the <a href="/download.html#setup">Windows setup guide</a> for installation and activation. Link only a PC you control. Check that your web account uses the invited email before entering the code displayed in the app. If you expected free tester access and see a request to pay, stop and contact support.</p>
 <h2 id="feedback">Tell us about your test</h2>
 <p>In the app, go to <strong>Settings → Write feedback</strong>. Tell us what you hoped to find, what Radar missed, or where an export got stuck. Leave out names, links and private footage details. Choose <strong>Download answers</strong> to keep a copy or <strong>Share with owner</strong> to send feedback. Sharing a usage summary is optional.</p>
 <p>To withdraw feedback and usage summaries, open <strong>Desktop → Shared feedback and usage → Remove shared data</strong> in your web account.</p>
 <h2>Recording or export trouble</h2>
 <p>Use a file with clear English speech. Check <strong>Settings → Recent recording imports</strong> before trying again. For video exports, reattach the original file if you reopened your project. A transcript alone can provide timestamps, but it has no video to export.</p>
 <h2 id="contact">Contact VODLoot</h2><p>${contact}</p>
 <p>Include the affected feature, app or browser version, approximate time and any error message. For content concerns, describe what you own and identify the material. For billing questions, include the charge date and amount. Never send passwords, invitation links, activation codes, card details or identity documents.</p>
 <p><a href="/billing.html">Billing and refunds</a> · <a href="/privacy.html">Data and deletion</a></p>`,
		],
		"billing.html": [
			"Billing, cancellations and refunds",
			"Beta access is free. VODLoot does not accept real payments today.",
			`
 <h2>Free testing</h2><p>Invited testers get Pro without a card. When testing ends your account returns to Trial limits. There is no automatic charge. To end access sooner, <a href="/support.html#contact">contact support</a>.</p>
 <h2>Planned paid access</h2><p>Starter and Pro would be monthly digital subscriptions in US dollars plus applicable tax. You would select a plan in your web account and confirm payment with Stripe in your browser. The desktop app would refresh your license after VODLoot verifies payment. Installing the app never starts a subscription. No physical goods are shipped.</p>
 <h2>Cancellation</h2><p>The planned cancellation path is <strong>Settings → Subscription → Cancel subscription</strong> before renewal. Access would continue through the paid period, then return to Trial. Removing the app won’t cancel billing. Cancellation stops future renewals. It doesn’t request a refund.</p>
 <h2>Refunds and disputes</h2><p>There is no beta fee to refund. If you see a charge you believe is from VODLoot, <a href="/support.html#contact">report it to support</a> with the date, amount and description on your statement. If you suspect unauthorized use, contact your card issuer promptly. Paid refund eligibility and processing terms will be published before sales open.</p>`,
		],
		"privacy.html": [
			"Privacy",
			"How VODLoot handles your details on this site and in the private workspace.",
			`
 <h2>Public sample</h2><p>The sample uses an original transcript. You can explore it without an account. We do not add advertising trackers, analytics scripts or media uploads to this site. Netlify receives connection information such as your IP address when delivering the site.</p>
 <h2 id="interest">Tester and affiliate requests</h2>
 <p>Netlify hosts this site and stores submissions. Its spam checks use Akismet. When you submit a form we receive your email, your answer about editing or your audience, confirmation of Windows compatibility for tester requests, and your permission to contact you about that program. Our inbox uses Zoho Mail. Hosting, spam and mail providers process connection and delivery information such as IP addresses.</p>
 <p>We use your request to review interest and contact you about the program you chose. Each list is separate. You can withdraw by replying to a message or <a href="/support.html#contact">contacting support</a>. We remove requests from our active lists and notification inbox when you withdraw or when we finish reviewing the program. Providers may keep separate security logs and backups.</p>
 <h2>Private accounts</h2><p>InterServer hosts the account service. VODLoot stores your email, a password hash, device link and plan status to sign you in and verify your license. An essential secure session cookie lasts up to 12 hours. Security and operational records help investigate failed sign-ins and service issues. The app tracks transcription limits locally on your PC.</p>
 <h2>Sharing feedback</h2>
 <p>Download answers to keep a private copy. Only “Share with owner” sends answers to VODLoot. The latest response is tied to your account for up to 90 days. The owner sees comments without account names, so avoid identifying details. You can also include a monthly desktop summary of transcription time and project count. We keep these summaries for up to six calendar months. Remove both from Desktop in your web account. Previously created encrypted backups may retain older copies until they expire.</p>
 <h2>Desktop app and licenses</h2>
 <p>The desktop app processes recordings locally. Desktop projects, transcripts, saved cuts and edits stay in your local user profile. Anyone with access to that profile may be able to open them. These files don’t sync to your web account. Deleting your account online doesn’t remove local files or exported clips.</p>
 <p>When you activate the app, VODLoot associates a device identifier with your web account to check your license. The app contacts VODLoot periodically to refresh that access. Activation doesn’t require sending your recordings or transcripts.</p>
 <h2>Recordings and projects</h2><p>During this desktop beta, the account server does not receive your media or projects. VODLoot prepares temporary audio on your computer for transcription and retries, then schedules it for cleanup.</p>
 <p>Whisper transcribes speech on your computer. Radar ranks transcript passages. Your workspace keeps project titles, transcripts, highlights, notes, edits, feedback and usage. An edit can retain the source filename, size, duration and a fingerprint to recognize your file. Intel Lite saves the links and metrics you enter. It doesn’t sign in to social networks.</p>
 <h2>Access and retention</h2><p>In web <strong>Settings</strong> you can export or delete your web account data. This includes feedback and usage summaries you shared. Earlier encrypted backups, downloads and operational totals have separate lifetimes.</p>
 <p>On your PC, finish or cancel active imports and use <strong>Settings → Project data → Delete project</strong> to remove individual projects. Uninstalling VODLoot leaves local project data in your Windows profile. Completed recording job history is eligible for cleanup after 30 days. You control the original recordings and exported files.</p>
 <p>Invited testers do not enter payment details.</p>
 <p>For access, correction or deletion help, <a href="/support.html#contact">contact support</a>. Don’t include private recordings in your message.</p>`,
		],
		"terms.html": [
			"Site and beta terms",
			"VODLoot is an invitation-only tool for finding, reviewing and exporting highlights.",
			`
 <h2>Joining a list</h2><p>Use your own email. Requesting an invitation doesn’t guarantee access. Affiliate interest is optional and creates no partnership, payment or permission to represent VODLoot. A future referral program would have separate terms.</p>
 <h2>Access</h2><p>Keep your account, invitation and activation codes private. Use your desktop license only on your own device. Don’t redistribute the private installer. Stay within the <a href="/pricing.html">recording and usage limits</a>. Testing is free and may end. Export important work and keep your original recordings.</p>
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
			? '<a class="secondary beta" href="https://app.vodloot.com/#desktop">Open account</a>'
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
 <header>${brand}<nav aria-label="Main"><a href="/#workflow">Workflow</a><a href="/download.html"${file === "download.html" ? ' aria-current="page"' : ""}>Download</a><a href="/pricing.html">Pricing</a><a href="/affiliates.html">Affiliates</a></nav>${cta}</header>
 <main id="main">${body}</main>
 <footer>${brand}<nav aria-label="Information"><a href="/download.html">Download</a><a href="/testers.html">Testers</a><a href="/affiliates.html">Affiliates</a><a href="/pricing.html">Pricing</a><a href="/support.html#contact">Support</a><a href="/billing.html">Billing &amp; refunds</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav>
 ${details ? "" : "<small>Private preview · Policies pending review</small>"}</footer></body></html>`,
		);
	}
	add(
		"index.html",
		"Find highlights in your recordings",
		"Find timestamped highlights, trim clips and export video on your PC from recordings you have permission to use.",
		home(details?.app),
	);
	add(
		"download.html",
		"VODLoot for Windows | Private beta",
		"Check Windows 11 x64 requirements, request access to the private preview and learn how to install VODLoot and link your desktop license.",
		download(details?.app),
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
