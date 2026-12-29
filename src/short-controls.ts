import {
	backgroundById,
	backgrounds,
	defaultBackground,
	isBackground,
	migrateBackground,
} from "./background-library.ts";
import { openBackgroundPicker } from "./background-picker.ts";
import {
	type LocalVideo,
	linkedVideo,
	linkVideo,
	mediaAvailable,
	savedStyle,
	saveStyle,
	unlinkVideo,
} from "./desktop-media.ts";
import type { Segment } from "./engine.ts";
import { createShortRenderer, type ShortSettings } from "./short-render.ts";
import "./short-controls.css";

const palette = [
	["Ultraviolet", "#b69bff"],
	["Lemon", "#ffdf57"],
	["Mint", "#77f3cc"],
	["Coral", "#ff968f"],
	["White", "#ffffff"],
] as const;

function validStyle(raw: unknown): raw is ShortSettings {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
	const fields = [
		"layout",
		"background",
		"captions",
		"accent",
		"split",
		"focus",
		"captionY",
		"offset",
	];
	if (Object.keys(raw).some((key) => !fields.includes(key))) return false;
	const {
		layout,
		background,
		captions,
		accent,
		split,
		focus,
		captionY,
		offset,
	} = raw as Partial<ShortSettings>;
	const range = (value: number | undefined, min: number, max: number) =>
		value === undefined ||
		(Number.isInteger(value) && value >= min && value <= max);
	return (
		(layout === "source" || layout === "portrait" || layout === "split") &&
		isBackground(background) &&
		(captions === "off" ||
			captions === "pop" ||
			captions === "ink" ||
			captions === "clean") &&
		palette.some(([, color]) => color === accent) &&
		range(split, 35, 65) &&
		range(focus, 0, 100) &&
		range(offset, 0, 95) &&
		range(captionY, 10, 84)
	);
}

export function mountShortControls(
	root: HTMLElement,
	video: HTMLVideoElement,
	preview: HTMLCanvasElement,
	segments: readonly Pick<Segment, "start_ms" | "end_ms" | "text">[],
	onError: (message: string) => void,
	projectId: string,
	getCutStart: () => number,
) {
	const desktop = mediaAvailable();
	const renderer = createShortRenderer(
		video,
		preview,
		segments,
		onError,
		getCutStart,
	);
	const settings: ShortSettings = {
		layout: "source",
		captions: "off",
		background: defaultBackground,
		accent: palette[0][1],
		split: 50,
		offset: 0,
	};
	const stage = preview.closest<HTMLElement>(".cut-stage");
	root.setAttribute("aria-label", "Video format and captions");
	root.innerHTML = `
		<div class="short-panel">
			<div class="short-tools" data-format-tools>
				<div class="short-options" role="group" aria-label="Layout">
					<span class="short-label">Layout</span>
					<div class="short-choices">
						<button type="button" data-layout="source"><i aria-hidden="true"></i>Original</button>
						<button type="button" data-layout="portrait"><i aria-hidden="true"></i>Portrait</button>
						<button type="button" data-layout="split"><i aria-hidden="true"></i>Split</button>
					</div>
				</div>
				<div data-short-panel="split">
					<div class="short-options" role="group" aria-label="Bottom video">
						<span class="short-label">Bottom video</span>
						<div class="short-backgrounds">
							<button type="button" data-browse-backgrounds aria-haspopup="dialog">
								<img data-clip-poster alt="" draggable="false">
								<span><strong data-clip-title></strong><small>Browse library · ${backgrounds.length}</small></span>
								<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4l6 6-6 6"/></svg>
							</button>
							<button type="button" data-own-video title="Use a video from your device">
								<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v14M3 10h14"/></svg>My video
							</button>
						</div>
					</div>
					<div data-short-panel="file">
						<label class="check"><input type="checkbox" data-short-rights>I have permission to use this background video.</label>
						<label class="field">Background video
							<input type="file" data-short-file accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v" disabled>
						</label>
						<small role="status" data-short-status></small>
						${desktop ? "<small>Uncheck permission to forget this video on this device.</small>" : ""}
					</div>
					<label class="short-range">Loop start
						<input type="range" class="cut-trim" data-short-offset min="0" max="95" step="1" value="0">
						<span aria-hidden="true"></span>
					</label>
					<label class="short-range">Top video
						<input type="range" class="cut-trim" data-short-split min="35" max="65" value="50">
						<span aria-hidden="true"></span>
					</label>
					<label class="short-range"><b data-focus-label>Pan crop</b>
						<input type="range" class="cut-trim" data-short-focus min="0" max="100" value="50">
						<span aria-hidden="true"></span>
					</label>
				</div>
				<small data-short-layout></small>
			</div>
			<div class="short-tools" data-caption-tools>
				<div class="short-options" role="group" aria-label="Auto captions">
					<span class="short-label">Auto captions</span>
					<div class="short-choices">
						<button type="button" data-captions="off">Off</button>
						<button type="button" data-captions="pop">Pop</button>
						<button type="button" data-captions="ink"><b>Ink</b></button>
						<button type="button" data-captions="clean"><b>Clean</b></button>
					</div>
				</div>
				<div data-short-panel="captions">
					<div class="short-colors" role="group" aria-label="Caption accent">
						<span class="short-label">Accent</span>
						${palette.map(([name, color]) => `<button type="button" aria-label="${name}" title="${name}" data-accent="${color}" style="--chip:${color}"></button>`).join("")}
					</div>
					<label class="short-range">Text position
						<input type="range" class="cut-trim" data-short-y min="10" max="84" value="78">
						<span aria-hidden="true"></span>
					</label>
				</div>
				<small data-short-caption></small>
			</div>
			<small data-style-note role="status"></small>
		</div>`;
	const find = <T extends HTMLElement = HTMLElement>(selector: string) => {
		const node = root.querySelector<T>(selector);
		if (!node) throw Error("Missing short video control.");
		return node;
	};
	const browse = find<HTMLButtonElement>("[data-browse-backgrounds]");
	const mine = find<HTMLButtonElement>("[data-own-video]");
	const poster = find<HTMLImageElement>("[data-clip-poster]");
	const activeTitle = find("[data-clip-title]");
	find(".short-backgrounds").hidden = !backgrounds.length;
	let dismissPicker: (() => void) | undefined;
	const rights = find<HTMLInputElement>("[data-short-rights]");
	const file = find<HTMLInputElement>("[data-short-file]");
	const status = find("[data-short-status]");
	const offset = find<HTMLInputElement>("[data-short-offset]");
	const top = find<HTMLInputElement>("[data-short-split]");
	const focus = find<HTMLInputElement>("[data-short-focus]");
	const vertical = find<HTMLInputElement>("[data-short-y]");
	const caption = find("[data-short-caption]");
	const splitPanel = find('[data-short-panel="split"]');
	const filePanel = find('[data-short-panel="file"]');
	const captionPanel = find('[data-short-panel="captions"]');
	const layoutText = find("[data-short-layout]");
	const note = find("[data-style-note]");
	const desktopNote =
		"Style saved on this device for all cuts in this project.";
	note.textContent = desktop
		? "Style applies to all cuts in this project on this device."
		: "Style applies to all cuts until you close the editor.";

	let destroyed = false;
	let changes = 0;
	let revision = 0;
	let checkedLink = false;
	function clearStatus() {
		status.removeAttribute("title");
		status.removeAttribute("data-result");
		status.textContent = "";
	}
	async function forgetBackground() {
		if (!desktop) return;
		try {
			await unlinkVideo(projectId, "background");
		} catch {
			if (!destroyed)
				onError(
					"Couldn’t forget the saved background. Check the project before reopening.",
				);
		}
	}
	const missing =
		"Saved background unavailable. Choose the video again or pick one from the library.";
	async function attach(selected: File | LocalVideo, request: number) {
		clearStatus();
		status.textContent = "Checking video…";
		try {
			await renderer.attach(selected);
		} catch (error) {
			if (destroyed || request !== revision) return;
			file.value = "";
			status.dataset.result = "error";
			status.textContent = !(selected instanceof File)
				? missing
				: error instanceof Error
					? error.message
					: "Choose a playable video.";
			return;
		}
		if (destroyed || request !== revision) return;
		rights.checked = true;
		file.disabled = false;
		status.dataset.result = "ready";
		status.title = selected.name;
		status.textContent = `Ready · ${selected.name}`;
		if (!desktop || !(selected instanceof File)) return;
		const linked = await linkVideo(projectId, "background", selected);
		if (destroyed || request !== revision || linked) return;
		status.dataset.result = "error";
		status.textContent =
			"Ready for this edit only. Choose the background again next time.";
	}
	async function restoreBackground(expected: boolean) {
		if (
			!desktop ||
			checkedLink ||
			settings.layout !== "split" ||
			settings.background !== "file"
		)
			return;
		checkedLink = true;
		const request = ++revision;
		status.textContent = "Checking for a saved video…";
		const saved = await linkedVideo(projectId, "background").catch(() => null);
		if (destroyed || request !== revision) return;
		clearStatus();
		if (saved) await attach(saved, request);
		else if (expected) {
			status.dataset.result = "error";
			status.textContent = missing;
		}
	}
	rights.onchange = () => {
		if (destroyed) return;
		++revision;
		checkedLink = true;
		clearStatus();
		file.disabled = !rights.checked;
		file.value = "";
		void renderer.attach(null);
		if (!rights.checked) void forgetBackground();
	};
	file.onchange = () => {
		const selected = file.files?.[0];
		if (
			destroyed ||
			!selected ||
			!rights.checked ||
			settings.background !== "file"
		)
			return;
		// A rejected replacement must never silently reopen the previous file.
		void forgetBackground();
		void attach(selected, ++revision);
	};
	const updateRange = (
		field: HTMLInputElement,
		value: number,
		suffix: string,
	) => {
		field.value = String(value);
		field.setAttribute("aria-valuetext", `${value}% ${suffix}`);
		if (field.nextElementSibling)
			field.nextElementSibling.textContent = `${value}%`;
	};
	function update() {
		const { layout, background, captions, split = 50 } = settings;
		if (stage) stage.dataset.layout = layout;
		// Until manually positioned, captions follow the split as it moves.
		const defaultY =
			layout === "split" ? split : layout === "portrait" ? 68 : 78;
		updateRange(vertical, settings.captionY ?? defaultY, "from the top");
		updateRange(top, split, "of the frame");
		updateRange(offset, settings.offset ?? 0, "into the bottom video");
		const wide =
			video.videoWidth * ((1920 * split) / 100) > video.videoHeight * 1080;
		find("[data-focus-label]").textContent = wide
			? "Pan left / right"
			: "Pan up / down";
		updateRange(focus, settings.focus ?? 50, wide ? "from left" : "from top");
		root.style.setProperty("--caption-accent", settings.accent);
		splitPanel.hidden = layout !== "split";
		filePanel.hidden = background !== "file";
		const clip = backgroundById(background);
		if (browse.dataset.current !== background) {
			browse.dataset.current = background;
			activeTitle.textContent = clip?.title ?? "Choose a clip";
			browse.setAttribute(
				"aria-label",
				clip
					? `Browse library. Selected video: ${clip.title}`
					: "Browse library",
			);
			browse.title = clip?.title ?? "Browse library";
			poster.hidden = !clip;
			if (clip) poster.src = `/backgrounds/${clip.id}.jpg`;
			else poster.removeAttribute("src");
			mine.setAttribute("aria-pressed", String(background === "file"));
		}
		captionPanel.hidden = captions === "off";
		layoutText.textContent =
			layout === "split"
				? "9:16 · Cropped video above, muted loop below."
				: layout === "portrait"
					? "9:16 · Full frame over a blurred backdrop."
					: "Keep the original frame and aspect ratio.";
		caption.textContent = !segments.length
			? "Captions need a timestamped transcript."
			: captions === "off"
				? "Choose a style to add captions to your video."
				: "Word timing is estimated. Preview before exporting.";
		renderer.set({ ...settings });
	}
	// The desktop service serializes all project writes, including removals.
	// Coalesce slider events here and submit the last edit before closing.
	let timer: number | undefined;
	async function save() {
		timer = undefined;
		const edit = changes;
		const saved = await saveStyle(projectId, { ...settings });
		if (destroyed || edit !== changes) return;
		if (saved) {
			note.removeAttribute("data-result");
			if (note.textContent !== desktopNote) note.textContent = desktopNote;
		} else {
			note.dataset.result = "error";
			note.textContent =
				"Couldn’t save this style. Changes apply until you close the editor.";
		}
	}
	function changed(sliding = false) {
		if (destroyed) return;
		update();
		if (!desktop) return;
		++changes;
		window.clearTimeout(timer);
		if (sliding) timer = window.setTimeout(save, 180);
		else void save();
	}
	function chooseBackground(id: string) {
		if (destroyed || !isBackground(id)) return;
		if (settings.background !== id) {
			settings.background = id;
			settings.offset = 0;
			changed();
			void restoreBackground(false);
		}
		if (id === "file") (rights.checked ? file : rights).focus();
		else browse.focus({ preventScroll: true });
	}
	browse.onclick = () => {
		video.pause();
		dismissPicker?.();
		dismissPicker = openBackgroundPicker(settings.background, chooseBackground);
	};
	mine.onclick = () => chooseBackground("file");
	const syncChoices: Array<() => void> = [];
	function choices<K extends "layout" | "captions" | "accent">(key: K) {
		const buttons = root.querySelectorAll<HTMLButtonElement>(`[data-${key}]`);
		const select = (button: HTMLButtonElement) =>
			button.setAttribute(
				"aria-pressed",
				String(button.dataset[key] === settings[key]),
			);
		syncChoices.push(() => buttons.forEach(select));
		for (const button of buttons) {
			select(button);
			if (key === "captions" && !segments.length) button.disabled = true;
			button.onclick = () => {
				const value = button.dataset[key] as ShortSettings[K];
				if (destroyed || value === settings[key]) return;
				settings[key] = value;
				if (key === "layout") delete settings.captionY;

				buttons.forEach(select);
				changed();
				void restoreBackground(false);
			};
		}
	}
	for (const key of ["layout", "captions", "accent"] as const) choices(key);
	top.oninput = () => {
		settings.split = top.valueAsNumber;
		changed(true);
	};
	focus.oninput = () => {
		settings.focus = focus.valueAsNumber;
		changed(true);
	};
	vertical.oninput = () => {
		settings.captionY = vertical.valueAsNumber;
		changed(true);
	};
	offset.oninput = () => {
		settings.offset = offset.valueAsNumber;
		changed(true);
	};
	async function restore() {
		if (!desktop) return;
		const raw = await savedStyle(projectId).catch(() => false);
		const saved = migrateBackground(raw);
		if (destroyed || changes || saved == null) return;
		if (!validStyle(saved)) {
			note.dataset.result = "error";
			note.textContent =
				"Couldn’t load the saved style. Choose a layout to start again.";
			return;
		}
		if (saved !== raw && saved.layout === "split") {
			note.textContent = backgrounds.length
				? "The previous background is unavailable. Preview the replacement before exporting."
				: "Choose a video from your device to replace the previous background.";
		}
		Object.assign(settings, saved);
		settings.offset = saved.offset ?? 0;
		if (!segments.length) settings.captions = "off";
		for (const sync of syncChoices) sync();
		update();
		await restoreBackground(saved === raw);
	}
	video.addEventListener("loadedmetadata", update);
	update();
	return {
		...renderer,
		vertical: () => settings.layout !== "source",
		checkExport() {
			if (
				settings.layout === "split" &&
				settings.background === "file" &&
				(!rights.checked || !renderer.hasLocalVideo())
			)
				throw Error("Attach a permitted background video before exporting.");
		},
		ready: restore(),
		destroy() {
			if (timer !== undefined) {
				window.clearTimeout(timer);
				void save();
			}
			destroyed = true;
			dismissPicker?.();
			video.removeEventListener("loadedmetadata", update);
			renderer.destroy();
		},
	};
}
