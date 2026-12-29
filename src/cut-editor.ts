import {
	type LocalVideo,
	linkedVideo,
	linkVideo,
	mediaAvailable,
} from "./desktop-media.ts";
import type { Segment } from "./engine.ts";
import { exportSettings } from "./export-settings.ts";
import { motion } from "./reveal.js";
import { mountShortControls } from "./short-controls.ts";
import "./cut-editor.css";
import {
	type CutDraft,
	type CutRange,
	identifySource,
	type SourceIdentity,
	validateCutDraft,
	validateRange,
} from "./cut-draft.ts";

export type { CutDraft } from "./cut-draft.ts";

const recordings = new Map<string, File>();
let current: { projectId: string; close: () => void } | undefined;

export function rememberRecording(projectId: string, file: File) {
	recordings.set(projectId, file);
}
export function forgetRecording(projectId: string) {
	recordings.delete(projectId);
	if (current?.projectId === projectId) current.close();
}
export function clearRecordings() {
	recordings.clear();
	current?.close();
}

function mediaEvent(
	video: HTMLVideoElement,
	event: string,
	signal: AbortSignal,
) {
	return new Promise<void>((resolve, reject) => {
		const finish = (error?: Error) => {
			video.removeEventListener(event, ready);
			video.removeEventListener("error", failed);
			signal.removeEventListener("abort", canceled);
			clearTimeout(timer);
			if (error) reject(error);
			else resolve();
		};
		const ready = () => finish();
		const failed = () =>
			finish(
				new Error(
					"VODLoot could not read the recording. Try an H.264 MP4 with AAC audio.",
				),
			);
		const canceled = () => finish(signal.reason);
		const timer = setTimeout(
			() => finish(new Error("The recording took too long to load.")),
			30000,
		);
		video.addEventListener(event, ready);
		video.addEventListener("error", failed);
		signal.addEventListener("abort", canceled, { once: true });
		if (signal.aborted) canceled();
	});
}

// A renderer or media element can take time to acknowledge a browser operation.
function untilCanceled<T>(work: Promise<T>, signal: AbortSignal) {
	return new Promise<T>((resolve, reject) => {
		const cancel = () => reject(signal.reason);
		signal.addEventListener("abort", cancel, { once: true });
		if (signal.aborted) cancel();
		work
			.then(resolve, reject)
			.finally(() => signal.removeEventListener("abort", cancel));
	});
}

function wholeTime(ms: number) {
	const seconds = Math.floor(ms / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function labelTime(ms: number) {
	return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(2).padStart(5, "0")}`;
}
export function openCutEditor(
	project: { id: string; name: string; segments?: readonly Segment[] },
	initial: CutRange | undefined,
	options: { draft: CutDraft | null; save: (draft: CutDraft) => Promise<void> },
) {
	current?.close();
	const draft = options.draft
		? structuredClone(validateCutDraft(options.draft))
		: null;
	const cuts = draft?.cuts ?? [];
	const desktop = document.documentElement.classList.contains("desktop");
	const dialog = document.createElement("dialog");
	dialog.className = "cut-editor";
	dialog.setAttribute("aria-labelledby", "cut-editor-title");
	dialog.innerHTML = `
<div class="cut-head"><div><h2 id="cut-editor-title">Cut editor</h2><p class="cut-title"></p></div>
<fieldset class="output-options" aria-label="Export settings for clips and sequences"></fieldset>
<button type="button" class="btn" data-close>Close editor</button></div>
<label class="field cut-source">Attach authorized source video<input type="file" accept="video/*,.mp4,.mov,.m4v"></label>
<div class="cut-stage"><video playsinline preload="auto" aria-label="Source video"></video><canvas hidden aria-label="Export preview"></canvas></div>
<p role="status" aria-live="polite" class="cut-message"></p>
<div class="cut-body"><section class="cut-inspector">
<div class="cut-modes" role="group" aria-label="Editing tools">
<button type="button" aria-pressed="true" data-trim-mode>Trim</button>
<button type="button" aria-pressed="false" data-style-mode>Format</button>
<button type="button" aria-pressed="false" data-caption-mode>Captions</button>
</div>
<div class="cut-bounds">
<label class="field">Cut title<input data-title maxlength="200"></label>
<div class="cut-range"><label class="field">Start (seconds)<input data-start type="number" min="0" step="0.001"></label><label class="field">End (seconds)<input data-end type="number" min="0" step="0.001"></label></div>
<div class="cut-range"><input class="cut-trim" aria-label="Trim start" type="range" data-start-range min="0" step=".01"><input class="cut-trim" aria-label="Trim end" type="range" data-end-range min="0" step=".01"></div>
<div class="cut-tools"><button class="btn" data-in>Mark start here</button><button class="btn" data-out>Mark end here</button></div>
</div>
<fieldset class="short-controls" aria-label="Format and captions" hidden></fieldset>
<div class="cut-actions"><button class="btn" data-preview>Preview cut</button><button class="btn primary" data-add>Add to sequence</button><button class="btn" data-single>Export this clip</button></div>
</section><section><div class="cut-sequence-head"><h3>Sequence</h3><p class="cut-total"></p>
<div class="cut-actions"><button class="btn" data-play>Play sequence</button><button class="btn" data-export>Export sequence</button></div></div><ol></ol>
</section></div>
<div class="cut-export" hidden><div class="cut-export-heading"><strong role="status" data-export-stage></strong><span data-export-percent aria-hidden="true"></span></div>
<progress max="100" aria-label="MP4 export progress"></progress>
<small data-export-note><span data-export-time></span>Keep VODLoot visible.</small></div>
<button class="btn" data-stop hidden>Stop playback</button>`;
	document.body.append(dialog);
	const q = <T extends HTMLElement>(selector: string) => {
		const el = dialog.querySelector<T>(selector);
		if (!el) throw new Error("Missing editor control");
		return el;
	};
	const video = q<HTMLVideoElement>("video"),
		list = q<HTMLOListElement>("ol");
	const message = q<HTMLElement>(".cut-message"),
		title = q<HTMLInputElement>("[data-title]");
	const start = q<HTMLInputElement>("[data-start]"),
		end = q<HTMLInputElement>("[data-end]");
	const startRange = q<HTMLInputElement>("[data-start-range]"),
		endRange = q<HTMLInputElement>("[data-end-range]");
	const attach = q<HTMLInputElement>('.cut-source [type="file"]');
	if (!desktop)
		attach.setAttribute("aria-label", "Attach authorized source video");
	const preview = q<HTMLCanvasElement>(".cut-stage canvas");
	const stylePanel = q<HTMLFieldSetElement>(".short-controls");
	const life = new AbortController();
	const shorts = mountShortControls(
		stylePanel,
		video,
		preview,
		project.segments ?? [],
		(text) => {
			if (!life.signal.aborted) message.textContent = text;
		},
		project.id,
		() => start.valueAsNumber || 0,
	);
	const outputControls = q<HTMLFieldSetElement>(".output-options");
	const settings = exportSettings(outputControls, shorts.size, shorts.vertical);
	stylePanel.addEventListener("click", settings.update);
	outputControls.addEventListener("change", () => {
		exportPanel.hidden = true;
	});
	const style = q<HTMLButtonElement>("[data-style-mode]");
	const trim = q<HTMLButtonElement>("[data-trim-mode]");
	const captions = q<HTMLButtonElement>("[data-caption-mode]");
	const modes = [trim, style, captions];
	for (const mode of modes) {
		mode.onclick = () => {
			stylePanel.hidden = mode === trim;
			q(".cut-bounds").hidden = mode !== trim;
			q("[data-format-tools]").hidden = mode !== style;
			q("[data-caption-tools]").hidden = mode !== captions;
			stylePanel.scrollTop = 0;
			for (const item of modes)
				item.setAttribute("aria-pressed", String(mode === item));
		};
	}
	const stop = q<HTMLButtonElement>("[data-stop]");
	const exportPanel = q<HTMLElement>(".cut-export");
	const exportStage = q<HTMLElement>("[data-export-stage]");
	const exportPercent = q<HTMLElement>("[data-export-percent]");
	const exportMeter = q<HTMLProgressElement>(".cut-export progress");
	const exportTime = q<HTMLElement>("[data-export-time]");
	const exportNote = q<HTMLElement>("[data-export-note]");
	let source: SourceIdentity | null = null,
		loadedUrl = "",
		busy = false;
	let audioGraph:
		| { ctx: AudioContext; dest: MediaStreamAudioDestinationNode }
		| undefined;
	let playController: AbortController | undefined;
	let editing: string | undefined;
	// Closing aborts playback and rendering. Source blobs and audio nodes never enter the draft.
	function close() {
		if (life.signal.aborted) return;
		life.abort();
		shorts.destroy();
		playController?.abort();
		video.pause();
		video.removeAttribute("src");
		video.load();
		if (loadedUrl.startsWith("blob:")) URL.revokeObjectURL(loadedUrl);
		if (audioGraph) void audioGraph.ctx.close();
		if (dialog.open) dialog.close();
		dialog.remove();
		if (current?.close === close) current = undefined;
	}
	current = { projectId: project.id, close };
	dialog.addEventListener("close", close);
	q("[data-close]").onclick = close;
	q(".cut-title").textContent = project.name;
	stop.onclick = () => playController?.abort();
	{
		const monitor = document.createElement("div");
		monitor.className = "cut-monitor";
		const stage = q(".cut-stage");
		stage.before(monitor);
		monitor.append(stage);
		video.controls = false;
		monitor.insertAdjacentHTML(
			"beforeend",
			`<div class="transport">
    <button class="btn" data-toggle type="button">Play</button>
    <span class="playhead"></span>
    <input aria-label="Source position" class="cut-trim" data-scrub type="range" min="0" value="0" step=".01">
    <button class="btn" data-volume type="button">Mute</button>
    <button class="btn" data-expand type="button" aria-label="Full screen" title="Full screen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg></button>
  </div>`,
		);
		const toggle = q<HTMLButtonElement>("[data-toggle]");
		const mute = q<HTMLButtonElement>("[data-volume]");
		const scrub = q<HTMLInputElement>("[data-scrub]");
		const clock = q(".playhead");
		function sync() {
			const duration = Number.isFinite(video.duration) ? video.duration : 0;
			const time = wholeTime(video.currentTime * 1000);
			scrub.max = String(duration);
			scrub.value = String(video.currentTime);
			scrub.setAttribute("aria-valuetext", time);
			clock.textContent = `${time} / ${wholeTime(duration * 1000)}`;
			toggle.textContent = video.paused ? "Play" : "Pause";
			mute.textContent = video.muted ? "Unmute" : "Mute";
		}
		for (const event of [
			"play",
			"pause",
			"timeupdate",
			"durationchange",
			"volumechange",
		])
			video.addEventListener(event, sync, { signal: life.signal });
		sync();
		scrub.oninput = () => {
			if (!busy && source) video.currentTime = scrub.valueAsNumber;
		};
		toggle.onclick = () => {
			if (busy || !source) return;
			if (video.paused)
				void video.play().catch(() => {
					message.textContent =
						"Playback could not start. Check the source file.";
				});
			else video.pause();
		};
		video.onclick = () => toggle.click();
		preview.onclick = () => toggle.click();
		mute.onclick = () => {
			video.muted = !video.muted;
		};
		const expand = q<HTMLButtonElement>("[data-expand]");
		expand.onclick = () => {
			const task = document.fullscreenElement
				? document.exitFullscreen()
				: monitor.requestFullscreen();
			void task.catch(() => {
				message.textContent = "Full screen is unavailable.";
			});
		};
		monitor.onfullscreenchange = () => {
			expand.title = document.fullscreenElement
				? "Exit full screen"
				: "Full screen";
			expand.setAttribute("aria-label", expand.title);
		};
	}
	// Show the marked interval on the full recording. Keep a neutral track
	// while either boundary is empty, reversed or outside the recording.
	const scrubTrack = q<HTMLInputElement>("[data-scrub]");
	function showTrim() {
		const a = start.valueAsNumber;
		const b = end.valueAsNumber;
		const length = Number(end.max);
		const valid = a >= 0 && a < b && b <= length;
		scrubTrack.style.setProperty(
			"--cut-in",
			valid ? `${(100 * a) / length}%` : "0%",
		);
		scrubTrack.style.setProperty(
			"--cut-out",
			valid ? `${(100 * b) / length}%` : "0%",
		);
	}
	function setRange(a: number, b: number) {
		start.value = String(a / 1000);
		end.value = String(b / 1000);
		startRange.value = start.value;
		endRange.value = end.value;
		showTrim();
	}
	function selection(): CutRange {
		if (!source) throw new Error("Attach the authorized source video first.");
		const cut = {
			title: title.value.trim(),
			start_ms: Math.round(start.valueAsNumber * 1000),
			end_ms: Math.round(end.valueAsNumber * 1000),
		};
		validateRange(cut, source.durationMs);
		return cut;
	}
	// Capture the old sequence only after a successful save. Rebuilding the
	// editor for playback, export or loading must never animate the list.
	let previousRows: Map<string, number> | undefined;
	function render() {
		list.replaceChildren();
		const total = cuts.reduce((n, c) => n + c.end_ms - c.start_ms, 0);
		q(".cut-total").textContent = cuts.length
			? `${cuts.length} ${cuts.length === 1 ? "cut" : "cuts"} · ${labelTime(total)}`
			: "Add a cut to start your sequence.";
		for (const [i, c] of cuts.entries()) {
			const row = document.createElement("li");
			row.className = "cut-row";
			if (editing === c.id) row.setAttribute("aria-current", "true");
			const desc = document.createElement("div");
			desc.className = "cut-desc";
			const strong = document.createElement("strong");
			strong.textContent = `${i + 1}. ${c.title}`;
			const time = document.createElement("small");
			time.textContent = `${labelTime(c.start_ms)} – ${labelTime(c.end_ms)}`;
			desc.append(strong, time);
			row.append(desc);
			for (const [action, label, blocked] of [
				["edit", "Edit", false],
				["up", "Move up", i === 0],
				["down", "Move down", i === cuts.length - 1],
				["remove", "Remove", false],
			] as const) {
				const button = document.createElement("button");
				button.className = "btn";
				button.textContent = label;
				button.dataset.cut = c.id;
				button.dataset.action = action;
				button.disabled = busy || !source || blocked;
				row.append(button);
			}
			list.append(row);
		}
		if (previousRows && motion.matches) {
			const rows = Array.from(list.children, (node) => node as HTMLElement);
			const tops = rows.map((row) => row.offsetTop);
			for (const [i, row] of rows.entries()) {
				const before = previousRows.get(cuts[i].id);
				if (before === undefined) row.classList.add("added");
				else if (before !== tops[i]) {
					row.style.setProperty("--previous-y", `${before - tops[i]}px`);
					row.classList.add("moved");
				}
			}
		}
		previousRows = undefined;
		for (const control of dialog.querySelectorAll<
			HTMLInputElement | HTMLButtonElement
		>(
			".cut-bounds input,.cut-actions button,.cut-tools button,.transport button,.transport input",
		))
			control.disabled = busy || !source;
		for (const key of ["[data-play]", "[data-export]"])
			q<HTMLButtonElement>(key).disabled = busy || !source || !cuts.length;
		attach.disabled = busy;
		for (const mode of modes) mode.disabled = busy || !source;
		stylePanel.disabled = busy || !source;
		outputControls.disabled = busy || !source;
		settings.update();
		q(".cut-monitor").hidden = !source;
		const label = q(".cut-source");
		label.classList.toggle("attached", !!source);
		if (label.firstChild)
			label.firstChild.textContent = source
				? source.name
				: desktop && mediaAvailable()
					? "Locate original video"
					: "Attach authorized source video";
		stop.hidden = !playController;
		q("[data-add]").textContent = editing
			? "Save cut changes"
			: "Add to sequence";
	}
	let loadedFile: File | undefined;
	let boundSource = draft?.source ?? null;
	let original: LocalVideo | null = null;
	async function load(file: File | LocalVideo, knownOriginal = false) {
		const url = file instanceof File ? URL.createObjectURL(file) : file.url;
		const previous = loadedUrl;
		source = null;
		loadedUrl = url;
		video.src = url;
		if (previous.startsWith("blob:")) URL.revokeObjectURL(previous);
		await mediaEvent(video, "loadedmetadata", life.signal);
		const durationMs = Math.floor(video.duration * 1000);
		if (
			!video.videoWidth ||
			!Number.isSafeInteger(durationMs) ||
			durationMs < 1
		)
			throw new Error("Choose a playable video with a known duration.");
		const identity =
			file instanceof File
				? await identifySource(file, durationMs)
				: {
						name: file.name,
						size: file.size,
						fingerprint: file.fingerprint,
						durationMs,
					};
		await shorts.ready;
		life.signal.throwIfAborted();
		const expected = boundSource ?? original;
		if (
			expected &&
			(identity.fingerprint !== expected.fingerprint ||
				identity.size !== expected.size ||
				("durationMs" in expected &&
					Math.abs(identity.durationMs - expected.durationMs) > 20))
		) {
			video.removeAttribute("src");
			video.load();
			throw new Error(
				`This recording differs from the draft source. Reattach ${expected.name}.`,
			);
		}
		source = identity;
		loadedFile = file instanceof File ? file : undefined;
		let sessionOnly = false;
		if (
			file instanceof File &&
			mediaAvailable() &&
			(!knownOriginal || !original)
		) {
			sessionOnly = !(await linkVideo(project.id, "source", file));
			life.signal.throwIfAborted();
		}
		if (knownOriginal || expected || mediaAvailable()) {
			boundSource = identity;
			if (loadedFile) rememberRecording(project.id, loadedFile);
		}
		for (const el of [start, end, startRange, endRange])
			el.max = String(durationMs / 1000);
		title.value = (initial?.title ?? "Manual cut").slice(0, 200);
		const a = initial?.start_ms ?? 0;
		const b = initial?.end_ms ?? Math.min(15000, durationMs);
		setRange(a, b);
		video.currentTime = Math.min(
			durationMs / 1000,
			Math.max(0, (a - 2000) / 1000),
		);
		message.textContent =
			b > durationMs
				? `The suggested cut ends after this ${labelTime(durationMs)} video. Check the source or enter a range within its duration.`
				: sessionOnly
					? "Video ready for this session. The local file link could not be saved."
					: `${file.name} · ${labelTime(durationMs)}`;
	}
	async function action(
		task: () => Promise<void>,
		trigger?: HTMLButtonElement,
	) {
		if (busy) return;
		exportPanel.hidden = true;
		busy = true;
		render();
		try {
			await task();
		} catch (error) {
			if (!life.signal.aborted)
				message.textContent =
					error instanceof DOMException && error.name === "AbortError"
						? "Stopped."
						: error instanceof Error
							? error.message
							: "Action failed.";
		} finally {
			busy = false;
			if (!life.signal.aborted) {
				render();
				const needsConsent = stylePanel.querySelector<HTMLInputElement>(
					'[data-share-alike][aria-invalid="true"]',
				);
				if (
					needsConsent &&
					(trigger?.hasAttribute("data-single") ||
						trigger?.hasAttribute("data-export"))
				) {
					style.click();
					needsConsent.focus();
				} else if (trigger && document.activeElement === document.body)
					trigger.focus();
			}
		}
	}
	attach.onchange = () => {
		const file = attach.files?.[0];
		if (file) void action(() => load(file));
		attach.value = "";
	};
	async function update(next: CutDraft["cuts"]) {
		if (!source) throw new Error("Attach the source video.");
		const nextDraft = validateCutDraft({ version: 1, source, cuts: next });
		await options.save(structuredClone(nextDraft));
		life.signal.throwIfAborted();
		boundSource = source;
		if (loadedFile) rememberRecording(project.id, loadedFile);
		if (motion.matches)
			previousRows = new Map(
				Array.from(list.querySelectorAll<HTMLElement>(".cut-row"), (row, i) => [
					cuts[i].id,
					row.offsetTop,
				]),
			);
		cuts.splice(0, cuts.length, ...next);
		editing = undefined;
		message.textContent = "Sequence saved.";
	}
	list.onclick = (event) => {
		const el = (event.target as Element).closest<HTMLButtonElement>(
			"button[data-action]",
		);
		if (!el || busy) return;
		const i = cuts.findIndex((c) => c.id === el.dataset.cut);
		if (i < 0) return;
		const c = cuts[i];
		if (el.dataset.action === "edit") {
			editing = c.id;
			trim.click();
			title.value = c.title;
			setRange(c.start_ms, c.end_ms);
			video.currentTime = c.start_ms / 1000;
			title.focus();
			render();
			return;
		}
		const next = [...cuts];
		if (el.dataset.action === "remove") next.splice(i, 1);
		else {
			const j = el.dataset.action === "up" ? i - 1 : i + 1;
			if (j < 0 || j >= next.length) return;
			[next[i], next[j]] = [next[j], next[i]];
		}
		void action(() => update(next));
	};
	q("[data-add]").onclick = () =>
		void action(async () => {
			const cut = selection();
			await update(
				editing
					? cuts.map((c) => (c.id === editing ? { ...cut, id: c.id } : c))
					: [...cuts, { ...cut, id: crypto.randomUUID() }],
			);
		});
	for (const [field, slider] of [
		[start, startRange],
		[end, endRange],
	]) {
		field.oninput = () => {
			slider.value = field.value;
			showTrim();
			if (field === start) shorts.sync();
		};
		slider.oninput = () => {
			field.value = slider.value;
			showTrim();
			video.currentTime = Number(slider.value);
		};
	}
	q("[data-in]").onclick = () => {
		start.value = video.currentTime.toFixed(3);
		startRange.value = start.value;
		showTrim();
		shorts.sync();
	};
	q("[data-out]").onclick = () => {
		end.value = video.currentTime.toFixed(3);
		endRange.value = end.value;
		showTrim();
	};

	async function run(pieces: CutRange[], exportButton?: HTMLButtonElement) {
		if (!source || !pieces.length) return;
		for (const piece of pieces) validateRange(piece, source.durationMs);
		const encoding = exportButton ? settings.current() : undefined;
		const controller = new AbortController();
		playController = controller;
		const signal = AbortSignal.any([controller.signal, life.signal]);
		let canvas: HTMLCanvasElement | undefined, paint: number | undefined;
		let recorder: MediaRecorder | undefined, frames: MediaStream | undefined;
		let finished: Promise<Blob> | undefined;
		const format = encoding?.profile.ext.toUpperCase() ?? "";
		let finishMovie:
			| typeof import("./finalize-video.ts").finalizeMovie
			| undefined;
		let output: CanvasRenderingContext2D | undefined;
		function drawFrame() {
			try {
				shorts.draw(output);
				paint = requestAnimationFrame(drawFrame);
			} catch (error) {
				controller.abort(error);
			}
		}
		const totalMs = pieces.reduce(
			(sum, cut) => sum + cut.end_ms - cut.start_ms,
			0,
		);
		let renderedMs = 0;
		let lastTick = -1;
		function reportRendered(ms: number) {
			const tick = Math.floor(ms / 100);
			if (tick === lastTick) return;
			const value = (100 * ms) / totalMs;
			exportMeter.value = value;
			const percent = `${Math.floor(value)}%`;
			if (exportPercent.textContent !== percent)
				exportPercent.textContent = percent;
			if (Math.floor(tick / 10) !== Math.floor(lastTick / 10)) {
				exportTime.textContent = `${wholeTime(ms)} / ${wholeTime(totalMs)} · `;
			}
			lastTick = tick;
		}
		const priorRate = video.playbackRate;
		const priorMute = video.muted;
		const priorVolume = video.volume;
		function stopIfHidden() {
			// A background tab can keep recording audio while animation frames stop.
			if (document.hidden)
				controller.abort(
					new Error("Export stopped. Keep VODLoot visible and export again."),
				);
		}
		try {
			render();
			video.playbackRate = 1;
			if (exportButton && encoding) {
				exportButton
					.closest(".cut-sequence-head, .cut-inspector")
					?.append(exportPanel);
				exportPanel.append(stop);
				stop.textContent = "Cancel export";
				exportMeter.setAttribute("aria-label", `${format} export progress`);
				exportStage.textContent = `Preparing ${format}…`;
				exportPercent.textContent = "";
				exportTime.textContent = "";
				exportMeter.removeAttribute("value");
				exportMeter.hidden = false;
				exportNote.hidden = false;
				exportPanel.hidden = false;
				shorts.checkExport();
				message.textContent = "";
				stop.focus({ preventScroll: true });
				exportPanel.scrollIntoView({ block: "nearest" });
				document.addEventListener("visibilitychange", stopIfHidden);
				stopIfHidden();
				signal.throwIfAborted();
				video.muted = false;
				video.volume = 1;
				if (!audioGraph) {
					const ctx = new AudioContext();
					const dest = ctx.createMediaStreamDestination();
					const node = ctx.createMediaElementSource(video);
					node.connect(dest);
					node.connect(ctx.destination);
					audioGraph = { ctx, dest };
				}
				await untilCanceled(audioGraph.ctx.resume(), signal);
				canvas = document.createElement("canvas");
				finishMovie = (
					await untilCanceled(import("./finalize-video.ts"), signal)
				).finalizeMovie;
				[canvas.width, canvas.height] = [encoding.width, encoding.height];
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Video rendering is unavailable.");
				output = ctx;
				frames = canvas.captureStream(encoding.rate);
				const stream = new MediaStream([
					...frames.getVideoTracks(),
					...audioGraph.dest.stream.getAudioTracks(),
				]);
				recorder = new MediaRecorder(stream, encoding.options);
				const parts: Blob[] = [];
				finished = new Promise<Blob>((resolve, reject) => {
					if (!recorder) return;
					recorder.ondataavailable = (e) => {
						if (e.data.size) parts.push(e.data);
					};
					recorder.onerror = () => {
						const failure = new Error(
							`${format} encoding failed. Try a lower resolution or a different format.`,
						);
						controller.abort(failure);
						reject(failure);
					};
					recorder.onstop = () =>
						resolve(
							new Blob(parts, {
								type: encoding.options.mimeType.split(";")[0],
							}),
						);
				});
				void finished.catch(() => {});
			}
			for (const [index, piece] of pieces.entries()) {
				signal.throwIfAborted();
				video.pause();
				const begin = piece.start_ms / 1000;
				if (video.currentTime !== begin || video.seeking) {
					const sought = mediaEvent(video, "seeked", signal);
					video.currentTime = begin;
					await sought;
				}
				const pieceMs = piece.end_ms - piece.start_ms;
				if (exportButton) {
					exportStage.textContent = `Exporting cut ${index + 1} of ${pieces.length}`;
					reportRendered(renderedMs);
				} else
					message.textContent = `Playing cut ${index + 1} of ${pieces.length}.`;
				await untilCanceled(shorts.start(piece, renderedMs, signal), signal);
				signal.throwIfAborted();
				if (output || shorts.styled()) drawFrame();
				signal.throwIfAborted();
				if (recorder?.state === "inactive") recorder.start(1000);
				else if (recorder?.state === "paused") recorder.resume();
				await untilCanceled(video.play(), signal);
				await new Promise<void>((resolve, reject) => {
					const stopAt =
						performance.now() + (piece.end_ms - piece.start_ms) + 30000;
					const check = () => {
						if (exportButton) {
							const offsetMs = Math.max(
								0,
								Math.min(pieceMs, video.currentTime * 1000 - piece.start_ms),
							);
							reportRendered(renderedMs + offsetMs);
						}
						if (signal.aborted || video.error || performance.now() > stopAt) {
							finish();
							reject(
								signal.aborted
									? signal.reason
									: new Error("Video playback was interrupted."),
							);
						} else if (
							video.currentTime * 1000 >= piece.end_ms ||
							video.ended
						) {
							finish();
							resolve();
						}
					};
					const timer = window.setInterval(check, 10);
					const finish = () => {
						window.clearInterval(timer);
						signal.removeEventListener("abort", check);
					};
					signal.addEventListener("abort", check, { once: true });
					check();
				});
				video.pause();
				shorts.pause();
				if (paint !== undefined) cancelAnimationFrame(paint);
				if (recorder?.state === "recording") recorder.pause();
				renderedMs += pieceMs;
			}
			if (recorder && finished && encoding && finishMovie) {
				document.removeEventListener("visibilitychange", stopIfHidden);
				exportStage.textContent = `Finalizing ${format}…`;
				exportTime.textContent = "";
				exportMeter.removeAttribute("value");
				exportPercent.textContent = "";
				recorder.stop();
				const raw = await untilCanceled(finished, signal);
				signal.throwIfAborted();
				if (!raw.size)
					throw new Error(`${format} encoding produced an empty file.`);
				const blob = await untilCanceled(
					finishMovie(raw, encoding.profile, signal),
					signal,
				);
				signal.throwIfAborted();
				const url = URL.createObjectURL(blob);
				const link = document.createElement("a");
				link.href = url;
				link.download = `${project.name.replace(/[^\p{L}\p{N}_ -]/gu, "").slice(0, 100) || "vodloot"}-${pieces.length === 1 ? "clip" : "sequence"}.${encoding.profile.ext}`;
				link.click();
				window.setTimeout(() => URL.revokeObjectURL(url), 30000);
				exportStage.textContent = `${format} download requested.`;
			} else message.textContent = "Preview finished.";
		} catch (error) {
			if (!exportButton) throw error;
			exportStage.textContent =
				error instanceof DOMException && error.name === "AbortError"
					? "Export canceled."
					: error instanceof Error
						? error.message
						: `${format} export failed.`;
		} finally {
			if (exportButton) {
				document.removeEventListener("visibilitychange", stopIfHidden);
				exportMeter.hidden = true;
				exportNote.hidden = true;
				exportPercent.textContent = "";
				dialog.append(stop);
				stop.textContent = "Stop playback";
			}
			video.pause();
			shorts.finish();
			if (recorder && recorder.state !== "inactive") recorder.stop();
			if (paint !== undefined) cancelAnimationFrame(paint);
			for (const track of frames?.getTracks() ?? []) track.stop();
			video.playbackRate = priorRate;
			video.muted = priorMute;
			video.volume = priorVolume;
			playController = undefined;
		}
	}
	for (const [selector, sequence, exportVideo] of [
		["[data-preview]", false, false],
		["[data-single]", false, true],
		["[data-play]", true, false],
		["[data-export]", true, true],
	] as const) {
		const trigger = q<HTMLButtonElement>(selector);
		trigger.onclick = () =>
			void action(
				() =>
					run(
						sequence ? [...cuts] : [selection()],
						exportVideo ? trigger : undefined,
					),
				trigger,
			);
	}

	dialog.showModal();
	render();
	const remembered = recordings.get(project.id);
	if (mediaAvailable()) {
		const label = q(".cut-source");
		label.hidden = true;
		message.textContent = "Opening your video…";
		void action(async () => {
			try {
				original = await linkedVideo(project.id, "source").catch(() => null);
				life.signal.throwIfAborted();
				if (remembered && /\.(mp4|m4v|mov|webm)$/i.test(remembered.name))
					return await load(remembered, true);
				if (original) return await load(original, true);
				message.textContent = draft
					? `Locate ${draft.source.name} once. VODLoot will remember it on this computer.`
					: "Choose the original video once to edit this project. It stays on this computer.";
			} catch {
				if (!life.signal.aborted) {
					recordings.delete(project.id);
					const name =
						original?.name ??
						remembered?.name ??
						draft?.source.name ??
						"your video";
					message.textContent = `Couldn't open ${name}. Reconnect its drive or locate the matching original. Your saved cuts are safe.`;
				}
			} finally {
				label.hidden = false;
			}
		});
	} else if (remembered) void action(() => load(remembered, true));
	else
		message.textContent = draft
			? `Reattach ${draft.source.name} to resume this draft.`
			: "Attach the authorized source video to review and trim the footage.";
}
