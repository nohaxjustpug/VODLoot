import "./cut-editor.css";
import {
	identifySource,
	validateCutDraft,
	validateRange,
	type CutDraft,
	type CutRange,
	type SourceIdentity,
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
					"This browser could not read the recording. Try an H.264 MP4 with AAC audio.",
				),
			);
		const canceled = () => finish(new DOMException("Closed", "AbortError"));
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

function labelTime(ms: number) {
	return `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(2).padStart(5, "0")}`;
}
const mp4Types = [
	"video/mp4;codecs=avc3.42E01E,mp4a.40.2",
	"video/mp4;codecs=avc1.42E01E,mp4a.40.2",
	"video/mp4",
];
function mp4Type() {
	return typeof MediaRecorder === "undefined"
		? undefined
		: mp4Types.find((type) => MediaRecorder.isTypeSupported(type));
}

export function openCutEditor(
	project: { id: string; name: string },
	initial: CutRange | undefined,
	options: { draft: CutDraft | null; save: (draft: CutDraft) => Promise<void> },
) {
	current?.close();
	const draft = options.draft
		? structuredClone(validateCutDraft(options.draft))
		: null;
	const cuts = draft?.cuts ?? [];
	const dialog = document.createElement("dialog");
	dialog.className = "cut-editor";
	dialog.setAttribute("aria-labelledby", "cut-editor-title");
	dialog.innerHTML = `
<div class="cut-head"><div><h2 id="cut-editor-title">Cut editor</h2><p class="cut-title"></p></div>
<button type="button" class="btn" data-close>Close editor</button></div>
<label class="field cut-source">Attach authorized source video<input type="file" accept="video/*,.mp4,.mov,.m4v"></label>
<video playsinline controls preload="metadata" aria-label="Source video"></video>
<p role="status" aria-live="polite" class="cut-message"></p>
<div class="cut-body"><section><h3>Trim a cut</h3>
<label class="field">Cut title<input data-title maxlength="200"></label>
<div class="cut-range"><label class="field">Start (seconds)<input data-start type="number" min="0" step="0.001"></label><label class="field">End (seconds)<input data-end type="number" min="0" step="0.001"></label></div>
<div class="cut-range"><input class="cut-trim" aria-label="Trim start" type="range" data-start-range min="0" step=".01"><input class="cut-trim" aria-label="Trim end" type="range" data-end-range min="0" step=".01"></div>
<div class="cut-tools"><button class="btn" data-in>Mark start here</button><button class="btn" data-out>Mark end here</button></div>
<div class="cut-actions"><button class="btn" data-preview>Preview cut</button><button class="btn primary" data-add>Add to sequence</button><button class="btn" data-single>Export this clip</button></div>
</section><section><h3>Sequence</h3><p class="cut-total"></p><ol></ol>
<div class="cut-actions"><button class="btn" data-play>Play sequence</button><button class="btn" data-export>Export sequence</button></div>
</section></div><button class="btn" data-stop hidden>Stop playback</button>`;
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
	const attach = q<HTMLInputElement>('[type="file"]');
	const stop = q<HTMLButtonElement>("[data-stop]");
	const life = new AbortController();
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
		playController?.abort();
		video.pause();
		video.removeAttribute("src");
		video.load();
		if (loadedUrl) URL.revokeObjectURL(loadedUrl);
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
	function setRange(a: number, b: number) {
		start.value = String(a / 1000);
		end.value = String(b / 1000);
		startRange.value = start.value;
		endRange.value = end.value;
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
	function render() {
		list.replaceChildren();
		const total = cuts.reduce((n, c) => n + c.end_ms - c.start_ms, 0);
		q(".cut-total").textContent = cuts.length
			? `${cuts.length} ${cuts.length === 1 ? "cut" : "cuts"} · ${labelTime(total)}`
			: "Add a cut to start your sequence.";
		for (const [i, c] of cuts.entries()) {
			const row = document.createElement("li");
			row.className = "cut-row";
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
		for (const control of dialog.querySelectorAll<
			HTMLInputElement | HTMLButtonElement
		>(".cut-body input,.cut-actions button,.cut-tools button"))
			control.disabled = busy || !source;
		for (const key of ["[data-play]", "[data-export]"])
			q<HTMLButtonElement>(key).disabled = busy || !source || !cuts.length;
		attach.disabled = busy;
		video.controls = !busy;
		stop.hidden = !playController;
		q("[data-add]").textContent = editing
			? "Save cut changes"
			: "Add to sequence";
	}
	let loadedFile: File | undefined;
	let boundSource = draft?.source ?? null;
	async function load(file: File, knownOriginal = false) {
		const url = URL.createObjectURL(file);
		const previous = loadedUrl;
		source = null;
		loadedUrl = url;
		video.src = url;
		if (previous) URL.revokeObjectURL(previous);
		await mediaEvent(video, "loadedmetadata", life.signal);
		const durationMs = Math.floor(video.duration * 1000);
		if (
			!video.videoWidth ||
			!Number.isSafeInteger(durationMs) ||
			durationMs < 1
		)
			throw new Error("Choose a playable video with a known duration.");
		const identity = await identifySource(file, durationMs);
		life.signal.throwIfAborted();
		const expected = boundSource;
		if (
			expected &&
			(identity.fingerprint !== expected.fingerprint ||
				identity.size !== expected.size ||
				Math.abs(identity.durationMs - expected.durationMs) > 20)
		) {
			video.removeAttribute("src");
			video.load();
			throw new Error(
				`This recording differs from the draft source. Reattach ${expected.name}.`,
			);
		}
		source = identity;
		loadedFile = file;
		if (knownOriginal || expected) {
			boundSource = identity;
			rememberRecording(project.id, file);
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
				: `${file.name} · ${labelTime(durationMs)}`;
	}
	async function action(task: () => Promise<void>) {
		if (busy) return;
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
			if (!life.signal.aborted) render();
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
		};
		slider.oninput = () => {
			field.value = slider.value;
			video.currentTime = Number(slider.value);
		};
	}
	q("[data-in]").onclick = () => {
		start.value = video.currentTime.toFixed(3);
		startRange.value = start.value;
	};
	q("[data-out]").onclick = () => {
		end.value = video.currentTime.toFixed(3);
		endRange.value = end.value;
	};

	async function run(pieces: CutRange[], exportVideo: boolean) {
		if (!source || !pieces.length) return;
		for (const piece of pieces) validateRange(piece, source.durationMs);
		const controller = new AbortController();
		playController = controller;
		const signal = AbortSignal.any([controller.signal, life.signal]);
		let canvas: HTMLCanvasElement | undefined, paint: number | undefined;
		let recorder: MediaRecorder | undefined, frames: MediaStream | undefined;
		let finished: Promise<Blob> | undefined;
		let drawFrame: (() => void) | undefined;
		const priorRate = video.playbackRate;
		const priorMute = video.muted;
		const priorVolume = video.volume;
		try {
			render();
			video.playbackRate = 1;
			if (exportVideo) {
				video.muted = false;
				video.volume = 1;
				const type = mp4Type();
				if (!type)
					throw new Error(
						"This browser cannot encode MP4. Open the editor in a current desktop Chrome browser.",
					);
				if (!audioGraph) {
					const ctx = new AudioContext();
					const dest = ctx.createMediaStreamDestination();
					const node = ctx.createMediaElementSource(video);
					node.connect(dest);
					node.connect(ctx.destination);
					audioGraph = { ctx, dest };
				}
				await audioGraph.ctx.resume();
				canvas = document.createElement("canvas");
				canvas.width = video.videoWidth;
				canvas.height = video.videoHeight;
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Video rendering is unavailable.");
				frames = canvas.captureStream(30);
				const stream = new MediaStream([
					...frames.getVideoTracks(),
					...audioGraph.dest.stream.getAudioTracks(),
				]);
				recorder = new MediaRecorder(stream, { mimeType: type });
				const parts: Blob[] = [];
				finished = new Promise<Blob>((resolve, reject) => {
					if (!recorder) return;
					recorder.ondataavailable = (e) => {
						if (e.data.size) parts.push(e.data);
					};
					recorder.onerror = () => {
						controller.abort();
						reject(new Error("MP4 encoding failed."));
					};
					recorder.onstop = () =>
						resolve(new Blob(parts, { type: "video/mp4" }));
				});
				void finished.catch(() => {});
				drawFrame = () => ctx.drawImage(video, 0, 0);
				const draw = () => {
					drawFrame?.();
					paint = requestAnimationFrame(draw);
				};
				draw();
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
				message.textContent = exportVideo
					? `Exporting cut ${index + 1} of ${pieces.length} in real time. Keep this tab visible.`
					: `Playing cut ${index + 1} of ${pieces.length}.`;
				drawFrame?.();
				if (recorder?.state === "inactive") recorder.start(1000);
				else if (recorder?.state === "paused") recorder.resume();
				await video.play();
				await new Promise<void>((resolve, reject) => {
					const stopAt =
						performance.now() + (piece.end_ms - piece.start_ms) + 30000;
					const check = () => {
						if (signal.aborted || video.error || performance.now() > stopAt) {
							finish();
							reject(
								signal.aborted
									? new DOMException("Stopped", "AbortError")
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
				if (recorder?.state === "recording") recorder.pause();
			}
			if (recorder && finished) {
				recorder.stop();
				const blob = await finished;
				signal.throwIfAborted();
				if (!blob.size) throw new Error("MP4 encoding produced an empty file.");
				const url = URL.createObjectURL(blob);
				const link = document.createElement("a");
				link.href = url;
				link.download = `${project.name.replace(/[^\p{L}\p{N}_ -]/gu, "").slice(0, 100) || "firstcut"}-${pieces.length === 1 ? "clip" : "sequence"}.mp4`;
				link.click();
				window.setTimeout(() => URL.revokeObjectURL(url), 30000);
				message.textContent = "MP4 exported.";
			} else message.textContent = "Preview finished.";
		} finally {
			video.pause();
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
	] as const)
		q(selector).onclick = () =>
			void action(() => run(sequence ? [...cuts] : [selection()], exportVideo));

	dialog.showModal();
	render();
	const remembered = recordings.get(project.id);
	if (remembered) void action(() => load(remembered, true));
	else
		message.textContent = draft
			? `Reattach ${draft.source.name} to resume this draft.`
			: "Attach the authorized source video to review and trim the footage.";
}
