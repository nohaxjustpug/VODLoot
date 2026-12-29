import { installUpdateView } from "./update-view.ts";
import { parseTranscript, SAMPLE } from "../src/engine.ts";
import "./workspace.css";
import { activation, usage } from "../src/account-client.ts";

const windows = navigator.userAgent.includes("Windows NT");
const modifier = windows ? "Control" : "Meta";
const computer = windows ? "PC" : "Mac";
const keepOriginals =
	"VODLoot remembers each video’s location for editing. It doesn’t copy the file, so keep the original in place.";
// The queue also has an Add recording button. Keep the shortcut and drops
// attached to Radar's persistent import controls, including the empty view.
const recordingButton =
	'.pagehead [data-act="recording"], .desktop-drop [data-act="recording"]';

function showPlan() {
	const local = document.querySelector(".workspace-actions .local");
	if (local)
		local.replaceChildren(
			node("b", ""),
			activation
				? (usage?.plan === "pro"
						? "Pro"
						: usage?.plan === "starter"
							? "Starter"
							: "Trial") +
						(usage?.tester ? " · Tester" : windows ? " · PC" : " · Mac")
				: "Pro preview",
		);
}

function node<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className: string,
	text?: string,
) {
	const el = document.createElement(tag);
	el.className = className;
	if (text) el.textContent = text;
	return el;
}

function shortcut(el: HTMLElement, key: string) {
	const hint = node("kbd", "desktop-key", `${windows ? "Ctrl+" : "⌘"}${key}`);
	hint.setAttribute("aria-hidden", "true");
	el.setAttribute("aria-keyshortcuts", `${modifier}+${key}`);
	el.append(hint);
}

function firstProject(main: HTMLElement) {
	const sample = main.querySelector<HTMLButtonElement>('[data-act="sample"]');
	const panel = sample?.closest<HTMLElement>(".empty");
	const actions = main.querySelector<HTMLElement>(".pagehead .actions");
	if (!panel || !sample || !actions) return;
	main.classList.add("desktop-start");
	const target = node("div", "desktop-drop");
	const mark = node("div", "desktop-mark");
	mark.setAttribute("aria-hidden", "true");
	const title = node("h2", "", "Drop recordings here");
	const details = node(
		"p",
		"",
		`Queue videos on this ${computer} or start from a transcript.`,
	);
	target.append(mark, title, details, actions);
	target.append(
		node("small", "", "MP4 · MOV · M4A · MP3 · WAV    /    SRT · VTT · TXT"),
	);
	const demo = node("div", "desktop-sample");
	const info = node("div", "");
	info.append(
		node("small", "", "Sample transcript"),
		node("h3", "", "The midnight repair club"),
	);
	const cues = parseTranscript(SAMPLE);
	const end = cues.at(-1)?.end_ms;
	const strip = node("div", "desktop-cues");
	if (end) {
		strip.setAttribute("aria-hidden", "true");
		for (const cue of cues) {
			const part = node("span", "");
			part.style.left = `${(100 * cue.start_ms) / end}%`;
			part.style.width = `${(100 * (cue.end_ms - cue.start_ms)) / end}%`;
			strip.append(part);
		}
	}
	demo.append(info, strip, sample);
	panel.replaceChildren(target, demo);
}

function projects(main: HTMLElement, sidebar: HTMLElement) {
	const select = main.querySelector<HTMLSelectElement>("#project");
	const source = main.querySelector(".sourcebox");
	const editor = main.querySelector<HTMLButtonElement>('[data-act="sequence"]');
	if (!select || !source || !editor) return;

	const list = node("section", "desktop-projects");
	list.setAttribute("aria-label", "Source projects");
	list.append(node("h2", "", "Projects"));
	const rows = node("div", "desktop-sources");
	const projectRow = (option: HTMLOptionElement) => {
		const row = node("div", "desktop-project");
		const open = node("button", "desktop-source", option.text);
		open.type = "button";
		open.title = option.text;
		open.addEventListener("click", () => {
			select.value = option.value;
			select.dispatchEvent(new Event("change", { bubbles: true }));
			window.scrollTo(0, 0);
		});
		const remove = node("button", "desktop-delete");
		remove.type = "button";
		remove.dataset.act = "delete";
		remove.dataset.pid = option.value;
		remove.title = `Delete project “${option.text}”`;
		remove.setAttribute("aria-label", remove.title);
		remove.setAttribute("aria-haspopup", "dialog");
		remove.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
			<path d="M3 6h18M9 6V3h6v3M5.5 6l1 13a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7"/>
		</svg>`;
		row.append(open, remove);
		return { row, open };
	};
	// Background imports add options without replacing the view. Keep the
	// project list in sync without resetting focus, the editor or the queue.
	const items = new Map<HTMLOptionElement, ReturnType<typeof projectRow>>();
	const sync = () => {
		for (const [option, item] of items) {
			if (select.contains(option)) continue;
			item.row.remove();
			items.delete(option);
		}
		for (const option of select.options) {
			const item = items.get(option) ?? projectRow(option);
			items.set(option, item);
			if (option.selected) item.open.setAttribute("aria-current", "true");
			else item.open.removeAttribute("aria-current");
			if (rows.children[option.index] !== item.row)
				rows.insertBefore(item.row, rows.children[option.index] ?? null);
		}
	};
	sync();
	new MutationObserver(sync).observe(select, { childList: true });
	list.append(rows);
	sidebar.querySelector(".railfoot")?.before(list);
}

function profile(main: HTMLElement) {
	const account = main.querySelector('[data-act="logout"]')?.closest("section");
	if (!account) return;
	const access = account.nextElementSibling;
	if (access?.querySelector(".plan-info")) access.remove();
	account.replaceChildren(
		node("h2", "", "Local workspace"),
		node(
			"p",
			"",
			"Transcripts, saved clips and drafts stay in this user profile. Anyone with access to this profile can open them.",
		),
		node("p", "", keepOriginals),
		node(
			"p",
			"",
			activation
				? "Your license controls transcription limits and Intel access. Manage the connection under License."
				: "This desktop preview includes Pro tools. No payment or renewal is attached.",
		),
	);
	main.querySelector('[data-act="account-delete"]')?.remove();
}

function decorate() {
	const sidebar = document.querySelector<HTMLElement>("#app > aside");
	const main = document.querySelector<HTMLElement>("#app .frame > main");
	if (!main || !sidebar || sidebar.dataset.desktop) return;
	sidebar.dataset.desktop = "true";
	// One title bar across both panes. Keep the real Radar link and its label.
	const brand = sidebar.querySelector(".brand");
	if (brand) main.parentElement?.querySelector("header")?.prepend(brand);
	const foot = sidebar.querySelector(".railfoot div");
	if (foot) foot.textContent = `On this ${computer}`;
	showPlan();
	for (const [i, item] of Array.from(
		sidebar.querySelectorAll<HTMLElement>("nav a"),
	).entries()) {
		shortcut(
			item,
			item.getAttribute("href") === "#settings" ? "," : String(i + 1),
		);
	}
	const entry = main.querySelector<HTMLElement>(recordingButton);
	if (entry) {
		shortcut(entry, "O");
		entry.setAttribute("aria-label", "Import recording");
		main.classList.add("desktop-radar");
		firstProject(main);
		projects(main, sidebar);
	}
	profile(main);
}

function fileDrop(event: DragEvent) {
	if (!event.dataTransfer?.types.includes("Files")) return;
	const field = (event.target as HTMLElement)?.closest<HTMLInputElement>(
		'input[type="file"]',
	);
	if (field && !field.matches("#recording-file, #upload")) return;
	event.preventDefault();
	const main = document.querySelector(".desktop-radar");
	if (!main || (!field && document.querySelector("dialog[open]"))) return;
	if (event.type === "dragover") {
		if (!field) main.classList.add("desktop-drag");
		event.dataTransfer.dropEffect = "copy";
		return;
	}
	main.classList.remove("desktop-drag");
	const files = Array.from(event.dataTransfer.files);
	if (!files.length) return;
	const transcripts = files.filter((file) =>
		/\.(txt|vtt|srt)$/i.test(file.name),
	);
	const transcript = field
		? field.id === "upload"
		: transcripts.length === files.length;
	if (!field) {
		main
			.querySelector<HTMLButtonElement>(
				transcript ? '[data-act="import"]' : recordingButton,
			)
			?.click();
	}
	const input =
		field ??
		document.querySelector<HTMLInputElement>(
			transcript ? "#upload" : "#recording-file",
		);
	if (!input || input.matches(":disabled")) return;
	const valid = transcript
		? files.length === 1 && transcripts.length === 1
		: (input.multiple || files.length === 1) &&
			files.every((file) => /\.(wav|mp3|m4a|mp4|mov)$/i.test(file.name));
	if (!valid) {
		const error = document.querySelector("#formerror");
		if (error)
			error.textContent = transcript
				? "Choose one SRT, VTT or TXT transcript at a time."
				: "Choose only MP4, MOV, M4A, MP3 or WAV recordings. Import transcripts separately.";
		input.focus();
		return;
	}
	// Reuse the importer's file validation and explicit permission checkbox.
	input.files = event.dataTransfer.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

function shortcuts(event: KeyboardEvent) {
	if (event.defaultPrevented || event.isComposing || event.repeat) return;
	if (
		event.altKey ||
		event.shiftKey ||
		(windows
			? !event.ctrlKey || event.metaKey
			: event.ctrlKey || !event.metaKey)
	)
		return;
	if (document.querySelector("dialog[open]")) return;
	const key = event.key.toUpperCase();
	for (const item of document.querySelectorAll<HTMLElement>(
		"#app [aria-keyshortcuts]",
	)) {
		if (item.getAttribute("aria-keyshortcuts") === `${modifier}+${key}`) {
			event.preventDefault();
			item.click();
			break;
		}
	}
}

export function installDesktop() {
	installUpdateView();
	document.documentElement.classList.add("desktop");
	document.documentElement.classList.toggle("windows", windows);
	const root = document.getElementById("app");
	if (!root) throw Error("Missing workspace");
	new MutationObserver(decorate).observe(root, { childList: true });
	decorate();
	const dialog = document.querySelector("#dialog");
	if (dialog) {
		new MutationObserver(() => {
			const limits = dialog.querySelector("#recording-limits");
			const sub = dialog.querySelector(".sub");
			if (!limits || !sub) return;
			sub.textContent = `Keep the app open while it transcribes English speech on this ${computer}, one recording at a time. ${keepOriginals}`;
			limits.textContent =
				limits.textContent?.replace(
					"Only speech audio goes to the server. ",
					"",
				) ?? "";
		}).observe(dialog, { childList: true });
	}
	window.addEventListener("firstcut-usage", showPlan);
	document.addEventListener("keydown", shortcuts);
	document.addEventListener("dragover", fileDrop);
	document.addEventListener("drop", fileDrop);
	window.addEventListener("dragleave", (event) => {
		if (!event.relatedTarget)
			document.querySelector(".desktop-drag")?.classList.remove("desktop-drag");
	});
}
