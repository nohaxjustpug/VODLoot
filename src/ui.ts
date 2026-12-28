import { mountIntel } from "./intel.ts";
import { comparePlans, plansIntro, testerAccess } from "./plans.ts";
import { mountBillingPanel } from "./billing-panel.ts";
import { active, createRecordingQueue, jobStatus } from "./recording-queue.ts";
import { mountOwnerPanel } from "./owner-panel.ts";
import {
	openCutEditor,
	rememberRecording,
	forgetRecording,
	clearRecordings,
} from "./cut-editor.ts";
import {
	account,
	billingEnabled,
	usage,
	privateAccounts,
	portableAudio,
	startWorkspace,
	authenticate,
	logout,
	exportWorkspace,
	deleteAccount,
	verifySession,
	listPublications,
	recentRecordingJobs,
	accountHeaders,
	checkAccountResponse,
} from "./account-client.ts";
import {
	maxRecordingBytes,
	recordingSizeLabel,
	maxRecordingMinutes,
	starterRecordingMinutes,
} from "./recording-limits.ts";
import {
	SAMPLE,
	MAX_BYTES,
	analyze,
	parseTranscript,
	LEGACY_PROVIDER_VERSION,
	PROVIDER_VERSION,
} from "./engine.ts";
import { compareCuts } from "./compare-cuts.ts";
import type { Moment } from "./engine.ts";
import {
	listProjects,
	getCutDraft,
	saveCutDraft,
	createProject,
	runAnalysis,
	isAnalysisActive,
	removeProject,
	listSaved,
	saveMoment,
	unsaveMoment,
	exportSaved,
	feedback,
} from "./store.ts";
import type { Project, Saved } from "./store.ts";

function required<T extends Element>(
	selector: string,
	root: ParentNode = document,
): T {
	const result = root.querySelector<T>(selector);
	if (!result) throw new Error("The requested view is unavailable.");
	return result;
}
const app = required<HTMLElement>("#app");
const dialog = required<HTMLDialogElement>("#dialog");
const notice = required<HTMLElement>("#notice");
const sampleName = "The midnight repair club";
let ready = false;
let bootError = "";
let closeBillingPanel: (() => void) | undefined;
let closeIntel: (() => void) | undefined;
let intelClip: { projectId: string; momentId: string } | undefined;
let testerCode: string | undefined;
function captureInvitation() {
	// A fragment never goes into the HTTP request. Scrub it before rendering,
	// and keep the single-use credential in memory only.
	if (!location.hash.startsWith("#tester/")) return;
	testerCode = /^#tester\/([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1];
	history.replaceState(null, "", "#register");
}
captureInvitation();
let closeOwnerPanel: (() => void) | undefined;
type AuthAction = "login" | "register" | "recover";
function authRoute(): AuthAction | null {
	switch (location.hash) {
		case "#plans/pro/register":
		case "#plans/register":
		case "#register":
			return "register";
		case "#plans/pro/recover":
		case "#plans/recover":
		case "#recover":
			return "recover";
		case "#plans/pro/login":
		case "#plans/login":
		case "#login":
		case "#radar":
		case "#intel":
		case "#vault":
		case "#settings":
			return "login";
		default:
			return null;
	}
}
let selected = "";
let vaultScope = "";
let query = "";
let order = "ranked";
let timer = 0;
const submitting = new WeakSet<HTMLFormElement>();
let pendingSample: Promise<Project> | undefined;
let recordingRequest: AbortController | undefined;
const recordingFormats = ["wav", "mp3", "m4a", "mp4", "mov"];

const paths: Record<string, string> = {
	radar:
		'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="m12 12 7-7"/>',
	vault: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
	intel: '<path d="M4 19V9m5 10V4m5 15v-7m5 7V6"/>',
	settings:
		'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="16" cy="17" r="2.5"/>',
	workspace:
		'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
	file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 17h5"/>',
	bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
	close: '<path d="m6 6 12 12M18 6 6 18"/>',
	play: '<path d="m8 4 11 8-11 8z"/>',
	clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
	local:
		'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
	download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
};
function icon(name: string) {
	return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
function h(v: unknown) {
	return String(v ?? "").replace(
		/[&<>"']/g,
		(c) =>
			({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
				c
			] ?? c,
	);
}
function stamp(ms: number) {
	const s = Math.floor(ms / 1000);
	return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
		.slice(s >= 3600 ? 0 : 1)
		.map((n) => String(n).padStart(2, "0"))
		.join(":");
}
function range(m: Moment) {
	return `${stamp(m.start_ms)} – ${stamp(m.end_ms)}`;
}
function button(
	action: string,
	label: string,
	symbol = "",
	css = "",
	attrs = "",
) {
	return `<button type="button" data-act="${action}" class="btn ${css}" ${attrs}>${symbol ? icon(symbol) : ""}${label}</button>`;
}
function say(message: string, error = false) {
	notice.classList.toggle("error", error);
	notice.textContent = message;
	clearTimeout(timer);
	timer = window.setTimeout(() => {
		notice.textContent = "";
	}, 4500);
}
function navItem(key: string, label: string, page: string) {
	return `<a href="#${key}" ${page === key ? 'aria-current="page"' : ""}>${icon(key)}<span>${label}</span></a>`;
}
function includedAccess() {
	return !!account?.owner || !!usage?.tester;
}
function freePlan() {
	return account?.owner
		? '<div class="plan-info"><p>Pro · Free owner access</p><p>All Pro features are included with your owner account. No payment required.</p><a href="#intel">Open Intel Lite</a></div>'
		: testerAccess();
}
function planLink() {
	return recordingMinutes() === starterRecordingMinutes ? "My plan" : "Upgrade";
}
function brand(home = "workspace", label = "home") {
	return `<a class="brand" href="#${home}" aria-label="VODLoot ${label}"><img class="brandmark" src="/vodloot.svg" width="32" height="32" alt="">VODLoot</a>`;
}
function shell(page: string, body: string) {
	const names: Record<string, string> = {
		workspace: "Overview",
		radar: "Radar",
		vault: "Vault",
		intel: "Intel",
		plans: "Plans",
		settings: "Settings",
		owner: "Owner dashboard",
	};
	return `<aside>${privateAccounts ? brand("radar", "Radar") : brand("workspace", "overview")}
 <nav aria-label="Main navigation">${privateAccounts ? "" : navItem("workspace", "Overview", page)}${navItem("radar", "Radar", page)}${navItem("vault", "Vault", page)}
 ${navItem("intel", "Intel", page)}<div class="navline"></div>${navItem("settings", "Settings", page)}</nav>
 <div class="railfoot">${icon("local")}<div>${privateAccounts ? "Private account" : "Stored on this device"}</div></div></aside>
 <div class="frame"><header><div class="crumb">${icon("workspace")} Workspace <span>/</span> <strong>${names[page]}</strong></div><div class="workspace-actions"><span class="local"><b></b>${account?.owner ? "PRO · OWNER" : usage?.tester ? "PRO · TESTER" : privateAccounts ? "PRIVATE WORKSPACE" : "LOCAL DEMO"}</span>${!includedAccess() && (billingEnabled || !privateAccounts) && page !== "plans" ? `<a class="btn plan-link" href="#plans">${privateAccounts ? planLink() : "Plans"}</a>` : ""}</div></header>
 <main id="main" tabindex="-1">${account && page !== "radar" ? '<div id="queue-link" hidden></div>' : ""}${body}</main></div>`;
}
function activeProject() {
	const projects = listProjects();
	return projects.find((p) => p.id === selected) ?? projects[0];
}
function pageName() {
	const page = location.hash.slice(1);
	if (
		(billingEnabled || !privateAccounts || includedAccess()) &&
		[
			"plans",
			"plans/pro",
			"plans/pro/register",
			"plans/pro/login",
			"plans/pro/recover",
			"plans/return",
			"plans/cancel",
			"plans/login",
			"plans/register",
			"plans/recover",
		].includes(page)
	) {
		if (page !== "plans" && !["plans/return", "plans/cancel"].includes(page))
			history.replaceState(
				null,
				"",
				page.startsWith("plans/pro") ? "#plans/pro" : "#plans",
			);
		return "plans";
	}
	if (["radar", "vault", "intel", "settings"].includes(page)) return page;
	if (page === "owner" && privateAccounts && account?.owner === true)
		return page;
	if (privateAccounts && account) {
		history.replaceState(null, "", "#radar");
		return "radar";
	}
	return "workspace";
}
function go(page: string) {
	if (location.hash !== `#${page}`) history.pushState(null, "", `#${page}`);
	render();
	window.scrollTo(0, 0);
	document.getElementById("main")?.focus();
}
function heading(title: string, desc: string, action = "") {
	return `<section class="pagehead"><div><h1>${title}</h1><p>${desc}</p></div>${action}</section>`;
}
const sampleSegments = parseTranscript(SAMPLE);
const preview = analyze(sampleSegments, "preview");
const studyMessages = new Map([
	[
		"time-saved",
		{
			title: "Start your cut list at <em>a timestamp.</em>",
			body: "Open a suggested passage, check the surrounding words, and export the timestamp you would hand to an editor.",
		},
	],
	[
		"overlooked-moments",
		{
			title: "What else was in <em>that recording?</em>",
			body: "Look past the first suggestion. Review another passage in context and save it if the story holds up.",
		},
	],
	[
		"past-performance",
		{
			title: "What would you try on <em>the next cut?</em>",
			body: "Keep a note beside each saved moment. Export your choices to compare with your own performance records.",
		},
	],
]);
// The ruler shows actual transcript intervals, including gaps between cues.
function sampleProof(visitor: boolean) {
	const pick = preview[0];
	const cue =
		sampleSegments.find((segment) => segment.id === pick?.evidence[1]) ??
		sampleSegments[0];
	const total = sampleSegments[sampleSegments.length - 1].end_ms;
	const blocks = sampleSegments
		.map(
			(segment) =>
				`<i class="${segment === cue ? "selected" : ""}" style="left:${(segment.start_ms / total) * 100}%;width:${((segment.end_ms - segment.start_ms) / total) * 100}%"></i>`,
		)
		.join("");
	return `<figure class="sourceproof">
		<figcaption>Sample transcript<span>WebVTT</span></figcaption>
		<h2>${sampleName}</h2>
		<div class="proofscale" aria-hidden="true"><div>${blocks}</div><span>00:00</span><span>${stamp(total)}</span></div>
		<div class="proofquote"><span class="cuetime">${stamp(cue.start_ms)} – ${stamp(cue.end_ms)}</span>
		<blockquote>${h(cue.text)}</blockquote></div>
		<button type="button" class="proof-link" data-act="${visitor ? "sample-preview" : "sample"}" data-index="0">Read in context ${icon("arrow")}</button>
	</figure>`;
}
function landing(visitor = false) {
	const message = visitor
		? studyMessages.get(
				new URLSearchParams(location.search).get("message") ?? "",
			)
		: undefined;
	const title =
		message?.title ??
		"Stop watching hours of footage to find <em>one moment.</em>";
	const body =
		message?.body ??
		(visitor
			? "VODLoot finds highlights in your recording. Check the transcript, trim your picks, and export a clip or a sequence."
			: "VODLoot transcribes your recording on this Mac and suggests highlights. Review each one, trim it, and export your cut.");
	return `<section class="hero"><div class="herocopy"><p class="tagline">The stream ended. The hunt starts now.</p><h1>${title}</h1>
  <p>${body}</p>
  <div class="actions">${visitor ? button("auth-register", "Create account", "arrow", "primary") + (billingEnabled ? '<a class="btn" href="#plans">View plans</a>' : "") : button("recording", "Import recording", "plus", "primary") + button("sample", "Explore sample", "play") + button("import", "Import transcript", "", "plain")}</div>${visitor ? '<small class="admission-note">Private beta · Invitation code required</small>' : ""}</div>
  ${sampleProof(visitor)}</section>
  <section class="samplelist"><div class="sectionhead"><h2>Sample cut list</h2><span class="analysislabel">Local model · ${preview.length} candidates</span></div>
  <ol>${preview.map((m, i) => `<li><button class="samplepick" type="button" data-act="${visitor ? "sample-preview" : "sample"}" data-index="${i}"><span class="cuetime">${range(m)}</span><span>${h(m.title)}</span>${icon("arrow")}</button></li>`).join("")}</ol></section>`;
}
function sourceDuration(p: Project) {
	return p.segments.reduce((end, cue) => Math.max(end, cue.end_ms), 0);
}
function timeline(p: Project) {
	const total = sourceDuration(p);
	return `<div class="timeline"><div class="eyebrow">${icon("clock")} SOURCE TIMELINE</div><div class="track">${p.moments.map((m, i) => `<button data-act="jump" data-index="${i}" style="left:${(100 * m.start_ms) / total}%;width:${(100 * (m.end_ms - m.start_ms)) / total}%" title="${h(m.title)}" aria-label="Jump to ${h(m.title)}"></button>`).join("")}</div><div class="ends"><span>00:00</span><span>${stamp(total)}</span></div></div>`;
}
function projectOptions(projects: Project[], id: string) {
	return projects
		.map(
			(p) =>
				`<option value="${h(p.id)}" ${p.id === id ? "selected" : ""}>${h(p.name)}${p.sample ? " (sample)" : ""}</option>`,
		)
		.join("");
}
function radar() {
	const p = activeProject();
	const head =
		heading(
			"Radar",
			"Review timestamped candidates against the source transcript.",
			`<div class="actions">${button("recording", "Import recording", "plus", "primary")}${button("import", "Import transcript")}</div>`,
		) +
		(account
			? '<section id="recording-queue" aria-labelledby="queue-title" hidden></section>'
			: "");
	if (!p)
		return (
			head +
			empty(
				"radar",
				"Your first source",
				"Choose a recording to generate its transcript, or explore the sample project.",
				button("sample", "Explore sample", "play"),
			)
		);
	selected = p.id;
	const saved = new Set(listSaved(p.id).map((s) => s.momentId));
	const moments = [...p.moments];
	if (order === "time") moments.sort((a, b) => a.start_ms - b.start_ms);
	const pending = p.status === "queued" || p.status === "running";
	const busy = pending && isAnalysisActive(p.id);
	return `${head}<div class="sourcebox"><div class="sourceicon">${icon("file")}</div><label class="field">Source project<select aria-label="Source project" id="project">${projectOptions(listProjects(), p.id)}</select></label><div class="sourcemeta"><span class="chip">${p.sample ? "Sample · " : ""}${p.provider === PROVIDER_VERSION ? "Local model · Experimental" : "Mock analysis"}</span><small>${p.transcriptOrigin === "whisper-local" ? "Automatic transcript · " : ""}${h(p.status)} · ${p.segments.length} segments</small></div></div>
 <div class="actions">${button("sequence", "Open cut editor", "", "", `data-pid="${h(p.id)}"`)}${p.provider === LEGACY_PROVIDER_VERSION && p.status === "succeeded" ? button("reanalyze-copy", "Analyze a copy with the new model") : ""}</div>
 ${timeline(p)}<div class="sectionhead"><h2>Moment candidates <span class="count">${p.moments.length}</span></h2><label class="inline">Order <select id="order"><option value="ranked">Ranked</option><option value="time" ${order === "time" ? "selected" : ""}>Chronological</option></select></label></div>
 ${
		busy
			? empty(
					"radar",
					"Analysis in progress",
					"Preparing the local transcript analysis.",
					"",
				)
			: pending
				? empty(
						"radar",
						"Analysis paused",
						"Resume processing this transcript on this device.",
						button("retry", "Resume analysis"),
					)
				: p.status !== "succeeded"
					? empty(
							"radar",
							p.status === "failed" ? "Analysis failed" : "Analysis paused",
							h(p.error || "Run the analysis again."),
							button("retry", "Retry analysis"),
						)
					: moments.length
						? moments
								.map((m) => {
									const i = p.moments.indexOf(m);
									return `<article class="moment candidate" id="moment-${i}" data-source-id="${h(m.source_id)}" data-evidence="${h(m.evidence.join(" "))}" tabindex="-1"><div class="momenttop"><span class="rank">Rank ${i + 1}</span><span class="cuetime">${range(m)}</span></div><div class="cutbody"><h3>${h(m.title)}</h3><blockquote>${h(m.excerpt)}</blockquote><p class="reason">${h(m.reason)}</p><div class="tags">${m.tags.map((t) => `<span>${h(t)}</span>`).join("")}</div><div class="actions">${button("clip", "Edit clip", "", "", `data-index="${i}"`)}${button("context", "View context", "", "", `data-index="${i}"`)}${compareCuts(p.segments, m) ? button("compare", "Compare cuts", "", "", `data-index="${i}"`) : ""}${button("save", saved.has(m.id) ? "Saved to Vault" : "Save to Vault", "bookmark", "", `data-index="${i}" ${saved.has(m.id) ? "disabled" : ""}`)}${saved.has(m.id) ? "" : button("skip", "Skip", "", "plain", `data-index="${i}"`)}${button("review", "Feedback", "", "plain", `data-index="${i}"`)}</div></div></article>`;
								})
								.join("")
						: empty(
								"radar",
								"Insufficient evidence",
								"This transcript has no supported candidate windows. Try a longer source with clear timestamp ranges.",
								"",
							)
 }`;
}
function empty(symbol: string, title: string, desc: string, action: string) {
	return `<section class="empty">${icon(symbol)}<h3>${title}</h3><p>${desc}</p>${action}</section>`;
}
const published = new Map<string, string[]>();
function showPublished(rows: Element) {
	for (const node of rows.querySelectorAll<HTMLElement>("[data-published]")) {
		const platforms = published.get(node.dataset.published ?? "");
		node.textContent = platforms ? `Posted · ${platforms.join(", ")}` : "";
		node.hidden = !platforms;
	}
}
async function loadPublished(rows: Element) {
	const posts = await listPublications();
	if (!rows.isConnected || usage?.plan !== "pro") return;
	for (const post of posts) {
		const key = `${post.projectId}/${post.momentId}`;
		published.set(key, [...(published.get(key) ?? []), post.platform]);
	}
	showPublished(rows);
}
function vaultRows() {
	const projects = listProjects();
	const saved = listSaved(vaultScope || undefined);
	const filtered = saved.filter((s) =>
		[s.moment.title, s.moment.excerpt, s.tags.join(" "), s.notes, s.status]
			.join(" ")
			.toLowerCase()
			.includes(query.toLowerCase()),
	);
	if (!filtered.length)
		return empty(
			"vault",
			query ? "No matching moments" : "Your saved queue is empty",
			query
				? "Try another title, tag or status."
				: "Save a candidate from Radar to plan an edit and export its evidence.",
			query ? "" : button("radar", "Open Radar", "arrow"),
		);
	return filtered
		.map((s) => {
			const attrs = `data-pid="${h(s.projectId)}" data-mid="${h(s.momentId)}"`;
			return `<article class="moment"><div class="momenttop"><span class="eyebrow">${h(projects.find((p) => p.id === s.projectId)?.name)}</span><span class="time">${range(s.moment)}</span></div><h3>${h(s.moment.title)}</h3><p>${h(s.moment.excerpt)}</p><div class="tags"><span class="status">${h(s.status)}</span>${usage?.plan === "pro" ? `<span data-published="${h(`${s.projectId}/${s.momentId}`)}" hidden></span>` : ""}${s.tags.map((t) => `<span>${h(t)}</span>`).join("")}</div>${s.notes ? `<p>Notes · ${h(s.notes)}</p>` : ""}<div class="actions">${button("clip", "Edit clip", "", "", attrs)}${usage?.plan === "pro" ? button("log-post", "Log post", "intel", "", attrs) : ""}${button("edit", "Edit saved moment", "", "", attrs)}${button("unsave", "Remove", "", "plain", attrs)}</div></article>`;
		})
		.join("");
}
function vault() {
	const rows = listSaved(vaultScope || undefined);
	return `${heading("Vault", "Organize your saved cuts and export a project’s full queue.")}<div class="filters"><label class="field">Project<select aria-label="Project" id="scope"><option value="">All projects</option>${projectOptions(listProjects(), vaultScope)}</select></label><label class="field">Search saved moments<input id="search" placeholder="Title, tag or status" type="search" value="${h(query)}"></label></div><div class="sectionhead"><h2>Saved queue <span class="count">${rows.length}</span></h2><div class="actions">${vaultScope ? button("sequence", "Open cut editor", "", "", `data-pid="${h(vaultScope)}"`) : ""}${["CSV", "JSON"].map((fmt) => button("export", `Export ${fmt}`, "download", "", `data-format="${fmt.toLowerCase()}" ${rows.length ? "" : "disabled"}`)).join("")}</div></div><div id="rows">${vaultRows()}</div>`;
}
function recordingMinutes() {
	return account && usage?.maxRecordingMinutes === starterRecordingMinutes
		? starterRecordingMinutes
		: maxRecordingMinutes;
}

function usageDetails() {
	if (!usage) return "";
	return `<dl><div><dt>Projects</dt><dd>${usage.projects} / ${usage.maxProjects}</dd></div><div><dt>Project storage</dt><dd>${(usage.bytes / 1048576).toFixed(2)} / ${(usage.maxBytes / 1048576).toFixed(1)} MiB</dd></div><div><dt>Recording limit</dt><dd>${recordingMinutes()} minutes per recording</dd></div><div><dt>Transcription minutes this month (UTC)</dt><dd>${(usage.usedSeconds / 60).toFixed(1)} / ${(usage.maxSeconds / 60).toFixed(0)}</dd></div></dl>`;
}
async function showRecentImports(container: HTMLElement) {
	try {
		const { jobs } = await recentRecordingJobs();
		if (!container.isConnected) return;
		const labels = {
			queued: "Queued",
			running: "In progress",
			succeeded: "Completed",
			interrupted: "Interrupted",
			failed: "Failed",
			canceled: "Canceled",
		};
		container.innerHTML = jobs.length
			? jobs
					.map((job) => {
						const info =
							job.state === "succeeded"
								? `${stamp(job.seconds * 1000)} counted`
								: job.state === "queued" || job.state === "running"
									? "Pending"
									: "No minutes counted";
						return `<div class="datarow"><span>${h(new Date(job.updated).toLocaleString())}</span><span>${h(labels[job.state])} · ${info}</span></div>`;
					})
					.join("")
			: "<p>Your recording imports will appear here.</p>";
		if (jobs.some((job) => job.state === "interrupted"))
			container.insertAdjacentHTML(
				"beforeend",
				"<p>To retry an interrupted import, select the original recording again in Radar.</p>",
			);
	} catch {
		container.textContent =
			"Recent imports could not be loaded. Reopen Settings to retry.";
	}
}
function settings() {
	const projects = listProjects();
	const details = privateAccounts
		? `${heading("Settings", "Manage your private workspace.")}<section class="panel"><h2>Account</h2><div class="datarow"><span>${h(account?.email)}</span>${button("logout", "Sign out")}</div><p>Your transcripts, saved moments and sequence drafts are stored under this account on the local server.</p></section>${includedAccess() ? `<section class="panel"><h2>${account?.owner ? "Owner" : "Tester"} access</h2>${freePlan()}</section>` : billingEnabled ? '<section class="panel" id="billing-panel" aria-labelledby="billing-title"><h2 id="billing-title" tabindex="-1">Subscription</h2><div id="billing-content" role="status">Checking subscription…</div></section>' : ""}<section class="panel"><h2>Account usage</h2><div id="account-usage">${usageDetails()}</div></section><section class="panel"><h2>Recent recording imports</h2><div id="recording-jobs" aria-live="polite">Loading recent imports…</div></section>`
		: `${heading("Settings", "Manage the data stored in this browser.")}<section class="panel"><h2>Local processing</h2><p>VODLoot stores transcripts, ranked highlights, saved moments and feedback on this device until you delete the project or clear browser storage. Anyone using this browser profile can access them. Whisper transcribes recordings on this Mac. Recording files are used temporarily during processing. The saved project contains the transcript, and a local model trained on original English examples ranks new projects. It uses the transcript only. Review each clip for timing and context.</p><dl><div><dt>Source projects</dt><dd>${projects.length}</dd></div><div><dt>Saved moments</dt><dd>${listSaved().length}</dd></div><div><dt>Total source duration</dt><dd>${stamp(projects.reduce((sum, p) => sum + sourceDuration(p), 0))}</dd></div></dl></section>`;
	const privacy = privateAccounts
		? `<section class="panel"><h2>Workspace privacy</h2><p>Download a JSON copy of your transcripts, saved cuts, post metrics, notes and usage. Original recordings stay with you.</p><div class="actions">${button("workspace-export", "Export workspace", "download")}${button("account-delete", "Delete account", "", "danger")}</div></section>`
		: "";
	const ownerLink =
		privateAccounts && account?.owner === true
			? '<section class="panel"><h2>Site operations</h2><a class="btn owner-link" href="#owner">Owner dashboard</a></section>'
			: "";
	const study = `<section class="panel"><h2>Study feedback</h2><p>Make a copy of your feedback to share with the person running your session.</p>${button("study-feedback", "Write feedback")}</section>`;
	return `${details}<section class="panel"><h2>Project data</h2>${projects.length ? projects.map((p) => `<div class="datarow"><span>${h(p.name)}</span>${button("delete", "Delete project", "", "", `data-pid="${h(p.id)}"`)}</div>`).join("") : "<p>Your projects will appear here after import.</p>"}</section>${privacy}${study}${ownerLink}`;
}
function studyFeedback() {
	modal(
		"Study feedback",
		`<p class="sub">Answer any questions you like. Download your answers to review them and decide whether to share. Leave out names, links and private footage details.</p>
		<form id="study-feedback" autocomplete="off">
			<label class="field">What did you try?<select name="source"><option value="">Skip</option><option value="sample">The VODLoot sample</option><option value="own">My own authorized material</option><option value="both">Both</option></select></label>
			<label class="field">What worked for you?<textarea name="worked" rows="2" maxlength="1000"></textarea></label>
			<label class="field">Where did you get stuck?<textarea name="obstacle" rows="2" maxlength="1000"></textarea></label>
			<label class="field">What would you change first?<textarea name="change" rows="2" maxlength="1000"></textarea></label>
			<label class="field">Would you use VODLoot for your next cut?<select name="next_use"><option value="">Skip</option><option value="yes">Yes</option><option value="no">No</option><option value="unsure">Unsure</option></select></label>
			<div class="actions"><button class="btn primary" type="submit">Download answers</button>${button("close", "Cancel")}</div>
		</form>`,
	);
}
function accountGate(authAction: AuthAction = "login") {
	const signingIn = authAction === "login";
	const registering = authAction === "register";
	const title = signingIn
		? "Sign in"
		: registering
			? "Create account"
			: "Reset password";
	const detail = signingIn
		? "Open your private VODLoot workspace."
		: registering
			? "Use the invitation code issued for your email address."
			: "Ask your workspace operator for a recovery code, then choose a new password.";
	const linked = registering && testerCode;
	const tokenLabel = registering ? "Invitation code" : "Recovery code";
	const actions = signingIn
		? button("auth-register", "Create account", "", "plain") +
			button("auth-recover", "Reset password", "", "plain")
		: button("auth-login", "Sign in", "", "plain");
	const content = ready
		? `<h1>${linked ? "Join the private beta" : title}</h1><p>${linked ? "Use the email this link was issued for. You’ll have Pro and Intel Lite for free during testing. No card or automatic renewal." : detail}</p><form id="account-auth">
			<label class="field">Email<input type="email" name="email" autocomplete="username" maxlength="254" required></label>
			${signingIn || linked ? "" : `<label class="field">${tokenLabel}<input type="text" name="code" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" required></label>`}
			<label class="field">${authAction === "recover" ? "New password" : "Password"}<input type="password" name="password" autocomplete="${signingIn ? "current-password" : "new-password"}" ${signingIn ? "" : 'minlength="12" aria-describedby="password-hint"'} maxlength="128" required></label>
			${signingIn ? "" : '<small id="password-hint">Use 12 to 128 characters.</small>'}
			<p id="auth-error" role="alert"></p><div class="actions"><button class="btn primary" type="submit">${title}</button>${actions}</div></form>`
		: bootError
			? `<h1>Workspace unavailable</h1><p role="alert">${h(bootError)}</p>${button("reload", "Reload workspace")}`
			: "<h1>Opening workspace…</h1>";
	return `<main class="account-gate" id="main" tabindex="-1">${brand()}<section>${content}</section></main>`;
}
function intel() {
	if (usage?.plan === "pro") return '<div id="intel-root"></div>';
	const link =
		billingEnabled || !privateAccounts
			? '<a class="btn primary" href="#plans/pro">View Pro</a>'
			: '<a class="btn" href="#radar">Back to Radar</a>';
	return `${heading("Intel Lite", "Available with Pro and free tester access.")}<section class="panel"><h2>Compare your published clips</h2><p>Save a clip in Vault, then log its post link, views, likes, comments, shares and retention. Rank your clips or compare two posts side by side.</p><div class="actions">${link}</div></section>`;
}
function render() {
	published.clear();
	closeIntel?.();
	closeIntel = undefined;
	closeBillingPanel?.();
	closeBillingPanel = undefined;
	closeOwnerPanel?.();
	closeOwnerPanel = undefined;
	if (!ready) {
		app.innerHTML = accountGate();
		return;
	}
	if (privateAccounts && !account) {
		const route = authRoute();
		const plans =
			billingEnabled &&
			["#plans", "#plans/pro", "#plans/return", "#plans/cancel"].includes(
				location.hash,
			);
		app.innerHTML = route
			? accountGate(route)
			: `<div class="visitor"><header>${brand()}${button("auth-login", "Sign in")}</header><main id="main" tabindex="-1">${plans ? `<div class="plans">${plansIntro()}${comparePlans()}</div>` : landing(true)}</main></div>`;
		return;
	}
	const page = pageName();
	const pages: Record<string, () => string> = {
		workspace: landing,
		intel,
		plans: () =>
			includedAccess()
				? `<section class="panel"><h1>${account?.owner ? "Owner" : "Tester"} access</h1>${freePlan()}</section>`
				: `<div class="plans">${plansIntro()}${privateAccounts ? '<div id="billing-content" role="status">Checking your plan…</div>' : comparePlans(undefined, true)}</div>`,
		owner: () =>
			`${heading("Owner dashboard", "Service health and activity across your private workspace.", '<a class="btn" href="#settings">Back to Settings</a>')}<div id="owner-panel"></div>`,
		radar,
		vault,
		settings,
	};
	app.innerHTML = shell(page, pages[page]());
	if (account) paintQueue();
	if (page === "vault" && usage?.plan === "pro") {
		const rows = required("#rows");
		void loadPublished(rows).catch(() => {
			if (rows.isConnected)
				say("Post labels are unavailable. Open Intel to retry.");
		});
	}
	if (page === "intel" && usage?.plan === "pro")
		closeIntel = mountIntel(required("#intel-root"), intelClip);
	intelClip = undefined;
	if (page === "owner") {
		closeOwnerPanel = mountOwnerPanel(required("#owner-panel"), () => {
			history.replaceState(null, "", "#settings");
			location.reload();
		});
	}
	if (page === "plans" && billingEnabled && !includedAccess())
		closeBillingPanel = mountBillingPanel(
			required("#billing-content"),
			dialog,
			modal,
			true,
		);
	if (page === "settings" && privateAccounts) {
		if (billingEnabled && !includedAccess())
			closeBillingPanel = mountBillingPanel(
				required("#billing-content"),
				dialog,
				modal,
			);
		void showRecentImports(required("#recording-jobs"));
		void verifySession().catch(() => {
			const detail = document.getElementById("account-usage");
			if (detail)
				detail.textContent = "Usage could not be refreshed. Reload to retry.";
		});
	}
}
function modal(title: string, body: string) {
	dialog.innerHTML = `<div class="modalhead"><h2 id="dialog-title">${title}</h2>${button("close", '<span class="sr">Close dialog</span>', "close", "iconbtn")}</div>${body}<p id="formerror" role="alert"></p>`;
	if (!dialog.open) dialog.showModal();
}
function importer() {
	modal(
		"Import transcript",
		`<p class="sub">Create a project from an authorized timestamped transcript.</p><form id="import"><label class="field">Project name<input required name="name" maxlength="100" placeholder="e.g. Workshop recording"></label><label class="field">Transcript file<input type="file" id="upload" accept=".srt,.vtt,.txt"></label><label class="field">Transcript<textarea required name="text" id="transcript" rows="6" placeholder="00:00:00.000 --> 00:00:20.000&#10;Your transcript text"></textarea></label><small>SRT, WebVTT or timestamped text with explicit start and end times.</small><details><summary>Candidate duration</summary><label class="field">Minimum seconds<input type="number" required min="1" max="14400" value="15" name="minimum"></label><label class="field">Maximum seconds<input type="number" required min="1" max="14400" value="90" name="maximum"></label></details><label class="check"><input required type="checkbox" name="rights"> I have permission to analyze this transcript.</label><button class="btn primary">Analyze transcript ${icon("arrow")}</button></form>`,
	);
}
function openQueuedProject(id: string) {
	selected = id;
	go("radar");
}

const queue = createRecordingQueue(paintQueue, openQueuedProject, say, () => {
	// Keep a user's current selection and any open editor intact.
	const picker = document.querySelector<HTMLSelectElement>("#project, #scope");
	if (picker) {
		const existing = new Set(
			Array.from(picker.options, (option) => option.value),
		);
		for (const project of listProjects())
			if (!existing.has(project.id))
				picker.add(new Option(project.name, project.id));
	}
	const history = document.getElementById("recording-jobs");
	if (history) void showRecentImports(history);
});
// Stay on the current project if the user starts working on it during an import.
app.addEventListener(
	"click",
	(event) => {
		if (!(event.target as Element).closest("#recording-queue"))
			queue.keepView();
	},
	true,
);
app.addEventListener("change", queue.keepView);
window.addEventListener("hashchange", queue.keepView);
window.addEventListener("online", () => void queue.poll());

function paintQueue() {
	const section = document.getElementById("recording-queue");
	const link = document.getElementById("queue-link");
	if (!section && !link) return;
	const { jobs, canceling, notice, notify } = queue.view();
	const count = jobs.filter(active).length;
	const summary = count
		? `${count} active`
		: jobs.length
			? "Review imports"
			: "Status unavailable";
	if (link) {
		link.hidden = !jobs.length && !notice;
		const label = `Recording queue · ${summary}`;
		if (link.textContent !== label)
			link.innerHTML = `<a href="#radar">${label}</a>`;
		return;
	}
	if (!section) return;
	section.hidden = !jobs.length && !notice;
	if (section.hidden) {
		section.replaceChildren();
		return;
	}
	if (!section.firstChild) {
		section.innerHTML = `<div class="queue-heading"><h2 id="queue-title">Recording queue</h2><span class="count" role="status"></span>${button("queue-notify", "Notify me", "", "plain", 'aria-pressed="false"')}</div>
		<small class="queue-hint"></small><small role="alert"></small><div class="queue-list"></div>`;
	}
	function update(element: Element, value: string) {
		if (element.textContent !== value) element.textContent = value;
	}
	const notifyButton = required<HTMLButtonElement>(
		'[data-act="queue-notify"]',
		section,
	);
	notifyButton.hidden = !count || !("Notification" in window);
	notifyButton.setAttribute("aria-pressed", String(notify));
	update(notifyButton, notify ? "Notifications on" : "Notify me");
	update(required(".count", section), count ? summary : "");
	update(
		required(".queue-hint", section),
		count
			? "Keep editing or close this tab. Leave VODLoot running on the host." +
					(notify ? " Browser alerts work while the tab stays open." : "")
			: "",
	);
	update(required('[role="alert"]', section), notice);
	const list = required(".queue-list", section);
	const rows = new Map(
		Array.from(list.querySelectorAll<HTMLElement>("[data-queue-id]"), (row) => [
			row.dataset.queueId,
			row,
		]),
	);
	for (const [index, job] of jobs.entries()) {
		let row = rows.get(job.id);
		rows.delete(job.id);
		if (!row) {
			row = document.createElement("div");
			row.dataset.queueId = job.id;
			row.innerHTML = `<div><strong></strong><small></small><progress class="recording-meter" max="100" aria-label="Processing ${h(job.name)}"></progress></div><div class="actions"></div>`;
		}
		update(required("strong", row), job.name);
		if (list.children[index] !== row)
			list.insertBefore(row, list.children[index] ?? null);
		const meter = required<HTMLProgressElement>("progress", row);
		const processing = active(job);
		meter.hidden = !processing;
		const pct =
			job.state === "running" &&
			job.percent !== null &&
			Number.isFinite(job.percent)
				? Math.floor(Math.min(100, Math.max(0, job.percent)))
				: null;
		if (pct === null) meter.removeAttribute("value");
		else meter.value = pct;
		update(
			required("small", row),
			jobStatus(job) + (pct === null ? "" : ` · ${pct}%`),
		);
		const actions = required(".actions", row);
		if (row.dataset.state !== job.state) {
			const attrs = `data-pid="${h(job.id)}"`;
			if (processing) {
				if (!actions.firstChild)
					actions.innerHTML = button("queue-cancel", "Cancel", "", "", attrs);
			} else {
				actions.innerHTML =
					(job.state === "succeeded"
						? button("queue-open", "Open project", "", "", attrs)
						: "") + button("queue-dismiss", "Dismiss", "", "plain", attrs);
			}
			row.dataset.state = job.state;
		}
		if (processing) {
			const cancel = required<HTMLButtonElement>("button", actions);
			cancel.disabled = canceling.has(job.id);
			update(cancel, cancel.disabled ? "Canceling…" : "Cancel");
		}
	}
	for (const row of rows.values()) row.remove();
}
function recordingHint() {
	const remaining = usage
		? ` ${Math.floor(Math.max(0, usage.maxSeconds - usage.usedSeconds) / 60)} full minutes left this month (UTC).`
		: "";
	return `WAV, MP3, M4A, MP4 or MOV with a supported audio track. ${portableAudio ? "Only speech audio goes to the server. " : ""}Up to ${recordingMinutes()} minutes and ${recordingSizeLabel} per file.${remaining}`;
}

function recordingImporter() {
	const accept = recordingFormats.map((ext) => `.${ext}`).join(",");
	modal(
		"Import recording",
		`<p class="sub">${account ? "Keep this tab open until your recording joins the queue. VODLoot will transcribe English speech in the background." : "Generate a timestamped English transcript on this Mac, then review the suggested moments in Radar."}</p>
	<form id="recording">
		<fieldset class="recording-fields">
			<label class="field">Recording file<input required type="file" name="file" id="recording-file" accept="${accept}" aria-describedby="recording-limits"></label>
			<small id="recording-limits">${recordingHint()}</small>
			${billingEnabled && recordingMinutes() === maxRecordingMinutes ? button("plans", `Upgrade for ${starterRecordingMinutes}-minute recordings`, "", "plain recording-upgrade") : ""}
			<label class="field">Project name<input required name="name" maxlength="100" placeholder="Uses the recording’s filename"></label>
			<label class="check"><input required type="checkbox" name="rights"> I have permission to transcribe and analyze this recording.</label>
		</fieldset>
		<small>Whisper estimates the words and timestamps. An experimental local model ranks cuts from the English transcript.</small>
		<div class="recording-progress" id="recording-progress" hidden>
		<div class="progress-heading"><strong role="status" id="recording-status"></strong><span id="recording-percent" aria-hidden="true"></span></div>
		<progress class="recording-meter" id="recording-meter" max="100" aria-labelledby="recording-status"></progress>
		<div class="progress-footer"><span>Elapsed time</span><span id="recording-elapsed" role="timer">00:00</span></div>
		</div>
		<div class="actions"><button class="btn primary" type="submit">Transcribe and analyze</button>${button("close", "Cancel")}</div>
	</form>`,
	);
}

const recordingStages = {
	uploading: "Reading recording",
	decoding: "Preparing audio",
	transcribing: "Transcribing speech",
	finalizing: "Checking timestamps",
} as const;

function trackRecordingProgress(
	form: HTMLFormElement,
	job: string,
	signal: AbortSignal,
) {
	const panel = required<HTMLElement>("#recording-progress", form);
	const status = required<HTMLElement>("#recording-status", panel);
	const percent = required<HTMLElement>("#recording-percent", panel);
	const meter = required<HTMLProgressElement>("#recording-meter", panel);
	const elapsed = required<HTMLElement>("#recording-elapsed", panel);
	const started = performance.now();
	let pending = false;
	let sending = false;
	function show(label: string, value: number | null) {
		if (status.textContent !== label) status.textContent = label;
		if (value === null) {
			meter.removeAttribute("value");
			percent.textContent = "";
		} else {
			meter.value = value;
			percent.textContent = `${Math.floor(value)}%`;
		}
	}
	show("Starting recording import", null);
	elapsed.textContent = "00:00";
	panel.hidden = false;
	async function poll() {
		// Keep the elapsed clock independent of the speed of status requests.
		elapsed.textContent = stamp(performance.now() - started);
		if (!sending || pending || signal.aborted) return;
		pending = true;
		try {
			const response = await fetch(`/api/transcribe/progress?job=${job}`, {
				cache: "no-store",
				headers: accountHeaders(),
				signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
			});
			checkAccountResponse(response);
			// The job can start or finish between a poll and the POST response.
			if (response.status === 404) return;
			if (!response.ok) throw new Error("Progress unavailable");
			const result = await response.json();
			if (signal.aborted || !form.isConnected) return;
			if (!result || !Object.hasOwn(recordingStages, result.stage)) return;
			const stage = result.stage as keyof typeof recordingStages;
			const measured =
				(stage === "uploading" || stage === "transcribing") &&
				Number.isFinite(result.percent) &&
				result.percent >= 0 &&
				result.percent <= 100;
			show(recordingStages[stage], measured ? result.percent : null);
		} catch {
			// The import POST is authoritative; a failed status read can be retried.
			if (!signal.aborted && form.isConnected)
				show("Waiting for a progress update", null);
		} finally {
			pending = false;
		}
	}
	const interval = window.setInterval(() => void poll(), 800);
	signal.addEventListener(
		"abort",
		() => {
			window.clearInterval(interval);
			panel.hidden = true;
		},
		{ once: true },
	);
	return {
		extract(percent: number) {
			show("Extracting audio in your browser", percent);
		},
		upload(audioOnly: boolean) {
			sending = true;
			show(audioOnly ? "Sending audio" : "Reading recording", null);
		},
	};
}

async function transcribeRecording(form: HTMLFormElement, data: FormData) {
	if (recordingRequest) return;
	if (
		!["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
		!(account && portableAudio && location.protocol === "https:")
	)
		throw new Error(
			"Open the local VODLoot app or sign in to a secure transcription workspace.",
		);
	if (!data.has("rights"))
		throw new Error("Confirm permission before transcription.");
	const file = data.get("file");
	if (!(file instanceof File) || file.size === 0)
		throw new Error("Choose a recording with an audio track.");
	const format = file.name.split(".").pop()?.toLowerCase() ?? "";
	if (!recordingFormats.includes(format) || file.size > maxRecordingBytes)
		throw new Error(
			`Choose a WAV, MP3, M4A, MP4 or MOV recording of ${recordingSizeLabel} or less.`,
		);
	const name = String(data.get("name") ?? "").trim();
	if (!name) throw new Error("Give this recording a project name.");
	const fields = required<HTMLFieldSetElement>("fieldset", form);
	const submit = required<HTMLButtonElement>('[type="submit"]', form);
	const job = crypto.randomUUID();
	const owner = account?.id;
	const controller = new AbortController();
	recordingRequest = controller;
	fields.disabled = true;
	submit.disabled = true;
	required("#formerror", dialog).textContent = "";
	const progress = trackRecordingProgress(form, job, controller.signal);
	required<HTMLButtonElement>('[data-act="close"]', form).focus();
	try {
		let source = file;
		if (owner) {
			await verifySession();
			controller.signal.throwIfAborted();
			if (owner !== account?.id) return;
			if (usage && usage.usedSeconds >= usage.maxSeconds)
				throw new Error(
					"No transcription minutes left this month. Check your plan in Settings or import a transcript.",
				);
		}
		if (owner && portableAudio) {
			progress.extract(0);
			const { prepareSpeech } = await import("./prepare-speech.ts");
			source = await prepareSpeech(
				file,
				controller.signal,
				progress.extract,
				recordingMinutes(),
			);
			controller.signal.throwIfAborted();
		} else if (owner && (format === "mp4" || format === "mov")) {
			progress.extract(0);
			const { extractAudio } = await import("./extract-audio.ts");
			const audio = await extractAudio(
				file,
				controller.signal,
				progress.extract,
				recordingMinutes(),
			);
			if (controller.signal.aborted || !dialog.open || !form.isConnected)
				return;
			if (audio) source = audio;
			else if (
				!window.confirm(
					"This browser could not extract the audio. Send the full video to the local VODLoot server on this Mac for transcription?",
				)
			)
				return;
		}
		progress.upload(source !== file);
		const response = await fetch("/api/transcribe", {
			method: "POST",
			headers: {
				...accountHeaders(),
				...(owner
					? {
							"X-Firstcut-Project": encodeURIComponent(name),
							"X-Firstcut-Queue": "1",
						}
					: {}),
				"Content-Type": "application/octet-stream",
				"X-Firstcut-Rights": "confirmed",
				"X-Firstcut-Job": job,
				"X-Firstcut-Format":
					source === file ? format : portableAudio ? "wav" : "m4a",
			},
			body: source,
			signal: controller.signal,
			redirect: "error",
		});
		checkAccountResponse(response);
		if (!response.headers.get("Content-Type")?.includes("application/json"))
			throw new Error(
				"The transcription service is unavailable. Start VODLoot with its local launcher and retry.",
			);
		const result = await response.json();
		if (!dialog.open || !form.isConnected || controller.signal.aborted) return;
		if (!response.ok)
			throw new Error(
				typeof result?.error === "string"
					? result.error
					: "Transcription failed. Retry with a recording containing clear English speech.",
			);
		if (owner) {
			if (
				response.status !== 202 ||
				result?.id !== job ||
				account?.id !== owner
			)
				throw new Error(
					"Could not confirm the import. Check Radar before retrying.",
				);
			rememberRecording(job, file);
			recordingRequest = undefined;
			dialog.close();
			queue.submitted(job, name);
			return;
		}
		if (typeof result?.transcript !== "string" || !result.transcript.trim())
			throw new Error(
				"No timed speech was found. Try a recording with clearer English speech.",
			);
		const project = await createProject(
			name,
			result.transcript,
			true,
			false,
			undefined,
			"whisper-local",
		);
		rememberRecording(project.id, file);
		recordingRequest = undefined;
		dialog.close();
		await analyzeProject(project);
	} catch (error) {
		if (controller.signal.aborted) return;
		if (error instanceof TypeError)
			throw new Error(
				owner
					? "Connection lost. Reopen Radar to check for the saved recording before retrying."
					: "Could not reach the transcription service. Open the local launcher and retry.",
			);
		throw error;
	} finally {
		if (recordingRequest === controller) recordingRequest = undefined;
		fields.disabled = false;
		submit.disabled = false;
		if (dialog.open && form.isConnected) submit.focus();
		controller.abort();
	}
}

dialog.addEventListener("cancel", (event) => {
	const deletion = dialog.querySelector<HTMLFormElement>("#account-delete");
	if (deletion && submitting.has(deletion)) event.preventDefault();
	else recordingRequest?.abort();
});
dialog.addEventListener("close", () => {
	if (!dialog.open) {
		recordingRequest?.abort();
		dialog
			.querySelector<HTMLFormElement>("#account-delete, #study-feedback")
			?.reset();
	}
});
window.addEventListener("pagehide", () => recordingRequest?.abort());

function edit(s: Saved) {
	modal(
		"Edit saved moment",
		`<p>${h(s.moment.title)}</p><form id="edit" data-pid="${h(s.projectId)}" data-mid="${h(s.momentId)}"><label class="field">Status<select name="status">${["planned", "used", "skipped"].map((st) => `<option ${st === s.status ? "selected" : ""}>${st}</option>`).join("")}</select></label><label class="field">Tags (comma separated)<input name="tags" value="${h(s.tags.join(", "))}"></label><label class="field">Notes<textarea name="notes" rows="3">${h(s.notes)}</textarea></label><button class="btn primary">Save changes</button></form>`,
	);
}
function compare(p: Project, m: Moment) {
	const cuts = compareCuts(p.segments, m);
	if (!cuts) throw new Error("No adjacent cue is available for comparison.");
	const previous = listSaved(p.id).find((item) => item.momentId === m.id);
	modal(
		"Compare cuts",
		`<p class="sub">Compare the opening cue, the opening plus the next cue, or keep the full original passage. Shorter versions may omit the payoff. The ranked candidate and editor sequence stay unchanged.</p><form id="compare" data-pid="${h(p.id)}" data-mid="${h(m.id)}"><fieldset class="compare-options"><legend>Choose an editorial cut</legend>${(["tight", "context", "original"] as const).map((choice) => `<label class="compare-option"><input type="radio" name="choice" value="${choice}" ${(previous?.cutChoice ?? "original") === choice ? "checked" : ""}><span><strong>${choice === "tight" ? "A · Opening cue" : choice === "context" ? "B · Opening + next cue" : "Keep original passage"}</strong><span class="cuetime">${range(cuts[choice])}</span><span>${h(cuts[choice].excerpt)}</span></span></label>`).join("")}</fieldset><label class="field">Editorial note<textarea name="notes" rows="3" maxlength="4000">${h(previous?.notes ?? "")}</textarea></label><small>Transcript only. To preview media, open Edit clip and attach the matching authorized recording.</small><button class="btn primary">Save chosen cut to Vault</button></form>`,
	);
}
function context(
	p: Pick<Project, "segments" | "transcriptOrigin" | "provider">,
	m: Moment,
) {
	const evidenceIds = new Set(m.evidence);
	const start = p.segments.findIndex((cue) => evidenceIds.has(cue.id));
	const end = p.segments.findIndex(
		(cue) => cue.id === m.evidence[m.evidence.length - 1],
	);
	const passage = p.segments
		.slice(Math.max(0, start - 1), end + 2)
		.map((cue) => {
			const selectedCue = evidenceIds.has(cue.id);
			return `<li class="cue ${selectedCue ? "selectedcue" : ""}"><div><span class="cuetime">${stamp(cue.start_ms)}–${stamp(cue.end_ms)}</span><small>${selectedCue ? "Selected" : "Context"}</small></div><p>${h(cue.text)}</p></li>`;
		})
		.join("");
	modal(
		"Transcript context",
		`<span class="time">${range(m)}</span><h3>${h(m.title)}</h3>${p.transcriptOrigin === "whisper-local" ? "<h4>Automatic transcript</h4><p>Check words and timestamps against the recording before cutting.</p>" : "<h4>Verbatim evidence</h4>"}<ol class="transcript">${passage}</ol><h4>Editorial angle</h4><p>${h(m.angle)}</p><h4>${p.provider === PROVIDER_VERSION ? "Editorial" : "Mock editorial"} rubric · ${h(m.score)}/100</h4><dl>${Object.entries(
			m.rubric,
		)
			.map(
				([k, v]) =>
					`<div><dt>${h(k.replace(/_/g, " "))}</dt><dd>${h(v)}</dd></div>`,
			)
			.join(
				"",
			)}</dl><h4>Limitations</h4><p>${m.limitations.map(h).join(" ")}</p>`,
	);
}
async function analyzeProject(p: Project) {
	selected = p.id;
	const task = runAnalysis(p.id);
	go("radar");
	try {
		await task;
	} finally {
		render();
	}
}
function download(format: "csv" | "json") {
	const blob = new Blob([exportSaved(vaultScope || undefined, format)], {
		type: format === "json" ? "application/json" : "text/csv;charset=utf-8",
	});
	downloadFile(blob, `vodloot-vault.${format}`);
	say("Export prepared.");
}
function downloadFile(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.append(a);
	a.click();
	a.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function showError(error: unknown) {
	const message =
		error instanceof Error
			? error.message
			: "The operation could not be completed.";
	if (dialog.open) {
		required("#formerror", dialog).textContent = message;
	} else say(message, true);
}
document.addEventListener("click", async (event) => {
	if ((event.target as Element).closest("a.skip")) {
		event.preventDefault();
		document.getElementById("main")?.focus();
		return;
	}
	const el = (event.target as Element).closest<HTMLButtonElement>(
		"button[data-act]",
	);
	if (!el) return;
	const { act, index, pid, mid, format } = el.dataset;
	if (act === "reload") return location.reload();
	if (!ready) return;
	if (privateAccounts && !account) {
		if (
			act === "auth-login" ||
			act === "auth-register" ||
			act === "auth-recover"
		) {
			const prefix = location.hash.startsWith("#plans/pro")
				? "plans/pro/"
				: /^#plans(?:\/|$)/.test(location.hash)
					? "plans/"
					: "";
			go(prefix + act.slice("auth-".length));
			app.querySelector<HTMLInputElement>("input")?.focus();
		} else if (act === "sample-preview") {
			const pick = preview[Number(index)];
			if (pick)
				context(
					{
						segments: sampleSegments,
						transcriptOrigin: "supplied",
						provider: PROVIDER_VERSION,
					},
					pick,
				);
		} else if (act === "close") {
			dialog.close();
		}
		return;
	}
	const p = activeProject();
	const m = p?.moments[Number(index)];
	try {
		if (act === "logout") {
			await logout();
			return;
		}
		switch (act) {
			case "queue-cancel":
				if (pid) await queue.cancel(pid);
				break;
			case "queue-open":
				if (pid) {
					queue.dismiss(pid);
					openQueuedProject(pid);
				}
				break;
			case "queue-dismiss":
				if (pid) queue.dismiss(pid);
				break;
			case "queue-notify":
				await queue.toggleNotifications();
				break;
			case "close":
				recordingRequest?.abort();
				dialog.close();
				break;
			case "plans":
				if (!recordingRequest && billingEnabled) {
					if (
						dialog.querySelector<HTMLInputElement>("#recording-file")?.files
							?.length
					) {
						// Leave the original tab and its file picker intact during checkout.
						window.open("#plans", "_blank", "noopener,noreferrer");
						break;
					}
					dialog.close();
					go("plans");
				}
				break;
			case "recording":
				recordingImporter();
				break;
			case "import":
				importer();
				break;
			case "sample": {
				const existing = listProjects().find((v) => v.sample);
				if (!existing && !pendingSample) {
					pendingSample = createProject(sampleName, SAMPLE, true, true).finally(
						() => {
							pendingSample = undefined;
						},
					);
				}
				const project = existing ?? (await pendingSample);
				if (!project) return;
				if (project.status === "succeeded") {
					selected = project.id;
					go("radar");
				} else {
					await analyzeProject(project);
				}
				if (index !== undefined) {
					const current = activeProject();
					const pick = current?.moments[Number(index)];
					if (current && pick) {
						app
							.querySelector<HTMLButtonElement>(
								`[data-act="context"][data-index="${Number(index)}"]`,
							)
							?.focus();
						context(current, pick);
					}
				}
				break;
			}
			case "reanalyze-copy": {
				if (
					!p ||
					p.provider !== LEGACY_PROVIDER_VERSION ||
					p.status !== "succeeded" ||
					el.disabled
				)
					return;
				el.disabled = true;
				try {
					const copy = await createProject(
						`${p.name.slice(0, 108)} · New model`,
						p.text,
						p.authorized,
						p.sample,
						p.duration,
						p.transcriptOrigin,
					);
					await analyzeProject(copy);
					say(
						"New highlights ready. Your original project and edits are unchanged.",
					);
				} finally {
					el.disabled = false;
				}
				break;
			}
			case "retry":
				if (p) await analyzeProject(p);
				break;
			case "radar":
				go("radar");
				break;
			case "sequence":
			case "clip": {
				const project = pid
					? listProjects().find((item) => item.id === pid)
					: p;
				if (!project) throw new Error("Open a source project to edit a clip.");
				const cut =
					act === "clip"
						? mid
							? listSaved(project.id).find((item) => item.momentId === mid)?.moment ?? project.moments.find((item) => item.id === mid)
							: m
						: undefined;
				const owner = account?.id;
				openCutEditor(project, cut, {
					draft: getCutDraft(project.id),
					save: async (draft) => {
						if (owner !== account?.id)
							throw new Error("Reopen the editor in your current account.");
						await saveCutDraft(project.id, draft);
					},
				});
				break;
			}
			case "compare":
				if (p && m) compare(p, m);
				break;
			case "context":
				if (p && m) context(p, m);
				break;
			case "jump":
				document.getElementById(`moment-${index}`)?.focus();
				break;
			case "skip":
			case "save":
				if (p && m) {
					await saveMoment(p.id, m.id, {
						status: act === "skip" ? "skipped" : "planned",
					});
					render();
					document.getElementById(`moment-${index}`)?.focus();
					say(
						act === "skip"
							? "Marked as skipped in Vault."
							: "Moment saved to Vault.",
					);
				}
				break;
			case "review":
				if (p && m)
					modal(
						"Candidate feedback",
						`<p>${h(m.title)}</p><form id="feedback" data-pid="${h(p.id)}" data-mid="${h(m.id)}"><label class="field">Usefulness<select name="useful"><option value="yes">Useful</option><option value="no">Not useful</option></select></label><label class="field">Reason<textarea name="reason" rows="3"></textarea></label><label class="field">Estimated minutes saved<input name="minutes" type="number" min="0" step="1" value="0" required></label><button class="btn primary">Save feedback</button></form>`,
					);
				break;
			case "edit": {
				const s = listSaved(pid).find((v) => v.momentId === mid);
				if (s) edit(s);
				break;
			}
			case "log-post":
				if (pid && mid && usage?.plan === "pro") {
					intelClip = { projectId: pid, momentId: mid };
					go("intel");
				}
				break;
			case "unsave":
				if (pid && mid) {
					if (
						privateAccounts &&
						!confirm(
							"Remove this saved clip and any linked Intel posts? This cannot be undone.",
						)
					)
						break;
					await unsaveMoment(pid, mid);
					render();
					document.getElementById("search")?.focus();
					say("Moment removed from Vault.");
				}
				break;
			case "study-feedback":
				studyFeedback();
				break;
			case "workspace-export":
				if (!account) break;
				el.disabled = true;
				try {
					const blob = await exportWorkspace();
					downloadFile(blob, "vodloot-workspace.json");
					say("Workspace download requested.");
				} finally {
					el.disabled = false;
				}
				break;
			case "account-delete":
				if (!account) break;
				modal(
					"Delete account?",
					`<p>This permanently deletes ${h(account.email)} and its projects, saved cuts, notes and usage from the live workspace. Finish or cancel active recording imports first.</p><p>Downloaded files stay on disk. Earlier operator backups retain their copies until the operator removes them.</p>
					<form id="account-delete"><label class="field">Current password<input type="password" name="password" autocomplete="current-password" required maxlength="128"></label>
					<label class="field">Type DELETE<input name="confirmation" autocomplete="off" spellcheck="false" pattern="DELETE" required></label>
					<div class="actions">${button("close", "Cancel")}<button class="btn danger" type="submit">Delete permanently</button></div></form>`,
				);
				break;
			case "export":
				download(format as "csv" | "json");
				break;
			case "delete":
				modal(
					"Delete project?",
					`<p>This removes the transcript, moments, linked Intel posts and feedback for <strong>${h(listProjects().find((v) => v.id === pid)?.name)}</strong> from this ${privateAccounts ? "account" : "browser"}.</p>${button("confirm-delete", "Delete permanently", "", "danger", `data-pid="${h(pid)}"`)} ${button("close", "Cancel")}`,
				);
				break;
			case "confirm-delete":
				if (pid) {
					await removeProject(pid);
					forgetRecording(pid);
					queue.dismiss(pid);
					if (vaultScope === pid) vaultScope = "";
					dialog.close();
					render();
					say("Project deleted.");
				}
				break;
		}
	} catch (error) {
		showError(error);
	}
});
document.addEventListener("submit", async (event) => {
	const f = event.target as HTMLFormElement;
	event.preventDefault();
	if (!ready || submitting.has(f)) return;
	submitting.add(f);
	const data = new FormData(f);
	const val = (n: string) => String(data.get(n) ?? "");
	try {
		if (privateAccounts && !account) {
			if (f.id !== "account-auth") return;
			const submit = required<HTMLButtonElement>('[type="submit"]', f);
			if (submit.disabled) return;
			submit.disabled = true;
			try {
				const mode = authRoute();
				if (!mode) return;
				await authenticate(
					mode,
					val("email"),
					val("password"),
					mode === "login"
						? undefined
						: mode === "register" && testerCode
							? testerCode
							: val("code").trim(),
				);
				if (mode === "recover") {
					go(
						location.hash === "#plans/pro/recover"
							? "plans/pro/login"
							: location.hash === "#plans/recover"
								? "plans/login"
								: "login",
					);
					const email = required<HTMLInputElement>('[name="email"]', app);
					email.value = val("email");
					required<HTMLInputElement>('[name="password"]', app).focus();
					say("Password updated. Sign in with your new password.");
				}
			} catch (error) {
				required("#auth-error", f).textContent =
					error instanceof Error
						? error.message
						: "Could not access the account.";
			} finally {
				submit.disabled = false;
			}
			return;
		}
		if (f.id === "study-feedback") {
			const answers = Object.fromEntries(
				Array.from(data, ([key, value]) => [key, String(value).trim()]).filter(
					([, value]) => value.length > 0,
				),
			);
			if (!Object.keys(answers).length)
				throw new Error("Answer at least one question to download a copy.");
			const json = JSON.stringify(
				{ form: "firstcut-study-v1", answers },
				null,
				2,
			);
			downloadFile(
				new Blob([json], { type: "application/json" }),
				"vodloot-study-feedback.json",
			);
			dialog.close();
			say("Download requested. You choose whether to share the file.");
			return;
		}
		if (f.id === "account-delete" && privateAccounts && account) {
			const buttons = dialog.querySelectorAll<HTMLButtonElement>("button");
			for (const button of buttons) button.disabled = true;
			required("#formerror", dialog).textContent = "Deleting account…";
			try {
				await deleteAccount(val("password"), val("confirmation"));
			} finally {
				const password = required<HTMLInputElement>('[name="password"]', f);
				password.value = "";
				for (const button of buttons) button.disabled = false;
				if (dialog.open && f.isConnected) password.focus();
			}
			return;
		}
		if (f.id === "recording") await transcribeRecording(f, data);
		if (f.id === "import") {
			const p = await createProject(
				val("name"),
				val("text"),
				data.has("rights"),
				false,
				{
					minMs: Number(val("minimum")) * 1000,
					maxMs: Number(val("maximum")) * 1000,
				},
			);
			dialog.close();
			await analyzeProject(p);
		}
		if (f.id === "compare" && f.dataset.pid && f.dataset.mid) {
			const choice = val("choice");
			if (choice !== "tight" && choice !== "context" && choice !== "original") throw new Error("Choose a cut.");
			await saveMoment(f.dataset.pid, f.dataset.mid, {
				cutChoice: choice,
				notes: val("notes"),
			});
			dialog.close();
			render();
			app.querySelector<HTMLElement>(`button[data-act="compare"][data-index="${activeProject()?.moments.findIndex((m) => m.id === f.dataset.mid)}"]`)?.focus();
			say("Chosen cut saved to Vault.");
		}
		if (f.id === "edit" && f.dataset.pid && f.dataset.mid) {
			await saveMoment(f.dataset.pid, f.dataset.mid, {
				status: val("status") as Saved["status"],
				notes: val("notes"),
				tags: val("tags")
					.split(",")
					.map((t) => t.trim())
					.filter(Boolean),
			});
			dialog.close();
			render();
			app
				.querySelector<HTMLElement>(
					`button[data-act="edit"][data-pid="${CSS.escape(f.dataset.pid)}"][data-mid="${CSS.escape(f.dataset.mid)}"]`,
				)
				?.focus();
			say("Saved moment updated.");
		}
		if (f.id === "feedback" && f.dataset.pid && f.dataset.mid) {
			await feedback(
				f.dataset.pid,
				f.dataset.mid,
				val("useful") === "yes",
				val("reason"),
				Number(val("minutes")),
			);
			dialog.close();
			say("Feedback saved.");
		}
	} catch (error) {
		showError(error);
	} finally {
		submitting.delete(f);
	}
});
document.addEventListener("change", async (event) => {
	const field = event.target as HTMLInputElement;
	try {
		if (field.id === "project") {
			selected = field.value;
			render();
			document.getElementById(field.id)?.focus();
		}
		if (field.id === "order") {
			order = field.value;
			render();
			document.getElementById(field.id)?.focus();
		}
		if (field.id === "scope") {
			vaultScope = field.value;
			render();
			document.getElementById(field.id)?.focus();
		}
		if (field.id === "recording-file" && field.files?.[0]) {
			const defaultName = field.files[0].name
				.replace(/\.[^.]+$/, "")
				.slice(0, 100);
			const name = required<HTMLInputElement>('[name="name"]', dialog);
			if (!name.value || name.value === name.dataset.suggested)
				name.value = defaultName;
			name.dataset.suggested = defaultName;
			required("#formerror", dialog).textContent = "";
		}
		if (field.id === "upload" && field.files?.[0]) {
			const file = field.files[0];
			if (!/\.(txt|srt|vtt)$/i.test(file.name) || file.size > MAX_BYTES)
				throw Error(
					`Choose an SRT, VTT or TXT file up to ${MAX_BYTES.toLocaleString()} bytes.`,
				);
			const value = await file.text();
			if (!dialog.open) return;
			required<HTMLTextAreaElement>("#transcript", dialog).value = value;
			const name = required<HTMLInputElement>("[name=name]", dialog);
			if (!name.value) name.value = file.name;
			required("#formerror", dialog).textContent = "";
		}
	} catch (error) {
		showError(error);
	}
});
document.addEventListener("input", (event) => {
	const field = event.target as HTMLInputElement;
	if (field.id === "search") {
		query = field.value;
		const rows = required("#rows");
		rows.innerHTML = vaultRows();
		showPublished(rows);
	}
});
window.addEventListener("hashchange", () => {
	captureInvitation();
	if (privateAccounts && !account && dialog.open) dialog.close();
	render();
	window.scrollTo(0, 0);
	document.getElementById("main")?.focus();
});
window.addEventListener("storage", () => {
	if (!ready || privateAccounts) return;
	if (vaultScope && !listProjects().some((p) => p.id === vaultScope))
		vaultScope = "";
	render();
});
function lockView(message: string) {
	queue.stop();
	clearRecordings();
	ready = false;
	bootError = message;
	recordingRequest?.abort();
	dialog.close();
	dialog.replaceChildren();
	notice.textContent = "";
	render();
}
window.addEventListener("firstcut-session-clear", () => lockView(""));
window.addEventListener("firstcut-project-conflict", () => {
	lockView(
		"The saved project or account changed in another tab. Reload to open the current workspace.",
	);
	void verifySession().catch(() => {});
});
window.addEventListener("firstcut-usage", () => {
	if (
		ready &&
		location.hash === "#intel" &&
		!!closeIntel !== (usage?.plan === "pro")
	)
		render();
	const link = document.querySelector(".plan-link");
	if (link && account) link.textContent = planLink();
	const view = document.getElementById("account-usage");
	if (view) view.innerHTML = usageDetails();
	const hint = document.getElementById("recording-limits");
	if (hint) hint.textContent = recordingHint();
	const upgrade = dialog.querySelector<HTMLButtonElement>(".recording-upgrade");
	if (upgrade) upgrade.hidden = recordingMinutes() === starterRecordingMinutes;
});
render();
void startWorkspace()
	.then(() => {
		ready = true;
		render();
		if (account) void queue.poll();
	})
	.catch((error) => {
		lockView(
			error instanceof Error
				? error.message
				: "The workspace could not be opened.",
		);
	});
