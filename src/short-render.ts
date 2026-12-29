import type { CutRange } from "./cut-draft.ts";
import type { LocalVideo } from "./desktop-media.ts";
import type { Segment } from "./engine.ts";
import { footage } from "./footage.ts";
import { maxRecordingBytes } from "./recording-limits.ts";

export type ShortSettings = {
	layout: "source" | "portrait" | "split";
	background: string;
	captions: "off" | "pop" | "ink" | "clean";
	accent: string;
	split?: number;
	focus?: number;
	captionY?: number;
	offset?: number;
};

type Cue = Pick<Segment, "start_ms" | "end_ms" | "text">;
type Context = CanvasRenderingContext2D;
const clamp = (x: number, min: number, max: number) =>
	Math.min(max, Math.max(min, x));
const seam = (s: ShortSettings) => clamp(s.split ?? 50, 35, 65) / 100;

// Word highlights interpolate within the original cue. Clip boundaries prune
// the displayed phrase, without editing or retiming any source segments.
export function captionTrack(segments: readonly Cue[]) {
	const ends: number[] = [];
	for (const cue of segments) ends.push(Math.max(cue.end_ms, ends.at(-1) ?? 0));
	let cached: Cue | undefined;
	let words: string[] = [];
	return (ms: number, kind: ShortSettings["captions"], piece?: CutRange) => {
		if (
			kind === "off" ||
			(piece && (ms < piece.start_ms || ms >= piece.end_ms))
		)
			return;
		let left = 0,
			right = segments.length;
		while (left < right) {
			const i = (left + right) >>> 1;
			if (segments[i].start_ms <= ms) left = i + 1;
			else right = i;
		}
		let i = left - 1;
		while (i >= 0 && segments[i].end_ms <= ms && ends[i] > ms) i--;
		if (i < 0 || ends[i] <= ms) return;
		const cue = segments[i];
		if (cached !== cue) {
			cached = cue;
			words = cue.text.trim().split(/\s+/).filter(Boolean);
		}
		if (!words.length) return;
		const length = cue.end_ms - cue.start_ms;
		const index = (at: number) => ((at - cue.start_ms) * words.length) / length;
		const position = index(ms);
		const start = piece ? Math.max(0, Math.floor(index(piece.start_ms))) : 0;
		const end = piece
			? Math.min(words.length, Math.ceil(index(piece.end_ms)))
			: words.length;
		const group = kind === "pop" ? 3 : 4;
		const first =
			start + Math.floor((Math.floor(position) - start) / group) * group;
		return {
			words: words.slice(first, Math.min(end, first + group)),
			active: Math.floor(position) - first,
			progress: position % 1,
		};
	};
}

function caption(
	ctx: Context,
	s: ShortSettings,
	line: ReturnType<ReturnType<typeof captionTrack>>,
) {
	if (!line?.words.length) return;
	const { width: w, height: h } = ctx.canvas;
	const pop = s.captions === "pop",
		clean = s.captions === "clean";
	const center =
		s.layout === "split" ? seam(s) : s.layout === "portrait" ? 0.68 : 0.78;
	const y = (clamp(s.captionY ?? center * 100, 10, 84) * h) / 100;
	const size = Math.min(w * (pop ? 0.086 : 0.071), h * 0.092);
	const words = line.words.map((word) => (pop ? word.toUpperCase() : word));
	ctx.save();
	ctx.translate(w * (s.layout === "source" ? 0.5 : 0.47), y);
	ctx.font = `${pop ? "italic 900" : clean ? "600" : "850"} ${size}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
	ctx.textBaseline = "middle";
	ctx.textAlign = "center";
	ctx.lineJoin = "round";
	const widths = words.map((word) => ctx.measureText(word).width);
	const gap = size * (pop ? 0.29 : 0.36);
	const span = (a: number, b: number) =>
		widths.slice(a, b).reduce((l, r) => l + r, 0) + gap * (b - a - 1);
	const max = w * 0.79;
	let split = words.length;
	if (words.length > 1 && span(0, split) > max) {
		let best = Infinity;
		for (let k = 1; k < words.length; k++) {
			const longest = Math.max(span(0, k), span(k, words.length));
			if (longest < best) {
				split = k;
				best = longest;
			}
		}
	}
	const rows = split === words.length ? [0, split] : [0, split, words.length];
	const step = size * 1.25;
	const widest = Math.max(span(0, split), span(split, words.length));
	const scale = Math.min(1, max / widest);
	ctx.scale(scale, scale);
	const height = step * (rows.length - 1);
	if (!pop) {
		ctx.fillStyle = clean ? "rgba(9,9,12,.84)" : "rgba(10,9,17,.89)";
		ctx.beginPath();
		ctx.roundRect(
			-widest / 2 - gap,
			-height / 2 - size * 0.13,
			widest + 2 * gap,
			height + size * 0.26,
			size * 0.2,
		);
		ctx.fill();
		if (clean) {
			ctx.fillStyle = s.accent;
			ctx.fillRect(
				-widest / 2 - gap * 0.45,
				-height / 2 + size * 0.09,
				size * 0.055,
				height - size * 0.18,
			);
		}
	}
	for (let r = 0; r < rows.length - 1; r++) {
		const from = rows[r],
			to = rows[r + 1];
		let x = -span(from, to) / 2;
		for (let i = from; i < to; i++) {
			const active = i === line.active;
			const width = widths[i];
			ctx.save();
			ctx.translate(x + width / 2, step * (r + 0.5) - height / 2);
			ctx.fillStyle = "#ffffff";
			if (pop) {
				if (active) {
					ctx.fillStyle = s.accent;
					const pulse =
						1 + 0.045 * Math.sin(Math.PI * Math.min(1, line.progress * 2));
					ctx.scale(pulse, pulse);
				}
				ctx.strokeStyle = "#090910";
				ctx.lineWidth = size * 0.145;
				ctx.shadowColor = "#06050b";
				ctx.shadowOffsetY = size * 0.057;
				ctx.shadowBlur = size * 0.058;
				ctx.strokeText(words[i], 0, 0);
				ctx.shadowColor = "transparent";
			} else if (active && !clean) {
				ctx.fillStyle = s.accent;
				ctx.beginPath();
				ctx.roundRect(
					-width / 2 - size * 0.14,
					-size * 0.56,
					width + size * 0.28,
					size * 1.12,
					size * 0.155,
				);
				ctx.fill();
				const rgb = Number.parseInt(s.accent.slice(1), 16);
				const lum =
					(rgb >> 16) * 0.299 +
					((rgb >> 8) & 255) * 0.587 +
					(rgb & 255) * 0.114;
				ctx.fillStyle = lum > 145 ? "#100d1c" : "#fff";
			}
			ctx.fillText(words[i], 0, pop ? 0 : size * 0.025);
			ctx.restore();
			x += width + gap;
		}
	}
	ctx.restore();
}

// Keep attribution attached even when a platform drops file metadata.
function drawCredit(
	ctx: Context,
	name: keyof typeof footage,
	w: number,
	h: number,
) {
	const item = footage[name];
	const lines = [
		`${item.title}  ·  ${item.author}`,
		item.source.slice(8),
		(name === "garden" ? "Adaptation " : "Footage ") +
			item.license +
			"  ·  " +
			item.terms.slice(8) +
			"  ·  Edited, muted & looped",
	];
	const unit = w / 1080;
	const shade = ctx.createLinearGradient(0, h - 133 * unit, 0, h);
	shade.addColorStop(0, "rgba(5,4,10,0)");
	shade.addColorStop(0.4, "rgba(5,4,10,0.74)");
	shade.addColorStop(1, "rgba(5,4,10,0.9)");
	ctx.fillStyle = shade;
	ctx.fillRect(0, h - 133 * unit, w, 133 * unit);
	ctx.fillStyle = "#fff";
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	for (const [i, text] of lines.entries()) {
		ctx.font = `${(i === 0 ? "600 " : "400 ") + 22 * unit}px system-ui, sans-serif`;
		ctx.fillText(text, 28 * unit, h - (78 - 26 * i) * unit, w - 56 * unit);
	}
}

function cover(
	ctx: Context,
	video: HTMLVideoElement,
	w: number,
	h: number,
	focus = 50,
) {
	const ratio = Math.max(w / video.videoWidth, h / video.videoHeight);
	const anchor = clamp(focus, 0, 100) / 100;
	const width = w / ratio,
		height = h / ratio;
	ctx.drawImage(
		video,
		(video.videoWidth - width) * anchor,
		(video.videoHeight - height) * anchor,
		width,
		height,
		0,
		0,
		w,
		h,
	);
}

const backgroundError =
	"Choose a playable background video with a known duration.";
function ready(
	video: HTMLVideoElement,
	event: "loadeddata" | "seeked",
	signal: AbortSignal,
) {
	return new Promise<void>((resolve, reject) => {
		const done = (error?: Error) => {
			clearTimeout(timer);
			video.removeEventListener(event, ok);
			video.removeEventListener("error", fail);
			signal.removeEventListener("abort", abort);
			if (error) reject(error);
			else resolve();
		};
		const ok = () => done();
		const fail = () => done(Error(backgroundError));
		const abort = () => done(signal.reason);
		const timer = setTimeout(fail, 15000);
		video.addEventListener(event, ok);
		video.addEventListener("error", fail);
		signal.addEventListener("abort", abort, { once: true });
		if (signal.aborted) abort();
	});
}

// Preview and MP4 capture share one compositor. The primary source remains
// the only element connected to the recorder's audio graph.
export function createShortRenderer(
	video: HTMLVideoElement,
	preview: HTMLCanvasElement,
	segments: readonly Cue[],
	onError: (message: string) => void,
	getCutStart: () => number,
) {
	const lifetime = new AbortController();
	const { signal } = lifetime;
	const lookup = captionTrack(segments);
	let settings: ShortSettings = {
		layout: "source",
		background: "drop",
		captions: "off",
		accent: "#b69bff",
	};
	let backdrop: HTMLCanvasElement | undefined;
	let background: HTMLVideoElement | undefined;
	let pending: AbortController | undefined;
	let frame = 0;
	let piece: CutRange | undefined;
	let localBackground: HTMLVideoElement | undefined;
	// Release the last decoder when changing clips. Browsing a large collection
	// should not leave every previous movie buffering in the background.
	let preset:
		| { id: string; video: HTMLVideoElement; events: AbortController }
		| undefined;
	function releasePreset() {
		if (!preset) return;
		preset.events.abort();
		preset.video.pause();
		preset.video.removeAttribute("src");
		preset.video.load();
		preset = undefined;
	}
	const split = () => settings.layout === "split";
	const playhead = (bg: HTMLVideoElement, seconds: number) =>
		(seconds + (clamp(settings.offset ?? 0, 0, 95) / 100) * bg.duration) %
		bg.duration;
	function selectBackground() {
		const id = settings.background;
		let next: HTMLVideoElement | undefined;
		if (!split() || preset?.id !== id) releasePreset();
		if (split() && id !== "file") {
			next = preset?.video;
			if (!next) {
				const bg = document.createElement("video");
				const events = new AbortController();
				preset = { id, video: bg, events };
				bg.muted = bg.defaultMuted = bg.playsInline = bg.loop = true;
				bg.volume = 0;
				bg.preload = "auto";
				bg.addEventListener(
					"loadeddata",
					() => {
						if (background === bg) sync();
					},
					{ signal: events.signal },
				);
				bg.addEventListener("seeked", manualPreview, { signal: events.signal });
				bg.addEventListener(
					"error",
					() => {
						if (background === bg)
							onError(
								"Could not load the included footage. Select a different bottom video.",
							);
					},
					{ signal: events.signal },
				);
				bg.src = `/backgrounds/${id}.mp4`;
				next = bg;
			}
		} else if (split()) next = localBackground;
		if (background !== next) background?.pause();
		background = next;
	}
	const styled = () =>
		settings.layout !== "source" || settings.captions !== "off";
	const size = (): [number, number] =>
		settings.layout === "source"
			? [video.videoWidth, video.videoHeight]
			: [1080, 1920];

	function paint(ctx: Context) {
		const { width: w, height: h } = ctx.canvas;
		const time = video.currentTime * 1000;
		if (settings.layout === "source") {
			ctx.drawImage(video, 0, 0, w, h);
		} else if (settings.layout === "portrait") {
			// Blur a small copy so a 4K source doesn't require a 4K blur.
			if (!backdrop) {
				backdrop = document.createElement("canvas");
				backdrop.width = 90;
				backdrop.height = 160;
			}
			const tiny = backdrop.getContext("2d");
			if (!tiny) throw Error("Portrait rendering is unavailable.");
			tiny.filter = "blur(5px)";
			tiny.setTransform(1, 0, 0, 1, -14, -14);
			cover(tiny, video, 118, 188);
			ctx.drawImage(backdrop, 0, 0, w, h);
			ctx.fillStyle = "rgba(8,7,12,.34)";
			ctx.fillRect(0, 0, w, h);
			const fit = Math.min(w / video.videoWidth, h / video.videoHeight);
			const sw = video.videoWidth * fit,
				sh = video.videoHeight * fit;
			ctx.drawImage(video, (w - sw) / 2, (h - sh) / 2, sw, sh);
		} else {
			const top = Math.round(h * seam(settings));
			cover(ctx, video, w, top, settings.focus);
			ctx.save();
			ctx.translate(0, top);
			ctx.beginPath();
			ctx.rect(0, 0, w, h - top);
			ctx.clip();
			if (background && background.readyState >= 2)
				cover(ctx, background, w, h - top);
			else {
				ctx.fillStyle = "#19191f";
				ctx.fillRect(0, 0, w, h - top);
			}
			if (
				(settings.background === "drop" || settings.background === "garden") &&
				background &&
				background.readyState >= 2
			)
				drawCredit(ctx, settings.background, w, h - top);
			ctx.restore();
		}
		caption(ctx, settings, lookup(time, settings.captions, piece));
	}

	function draw(output?: Context) {
		if (signal.aborted) return;
		if (video.readyState < 2 || !video.videoWidth) return;
		if (!styled()) {
			if (output)
				output.drawImage(
					video,
					0,
					0,
					output.canvas.width,
					output.canvas.height,
				);
			return;
		}
		if (piece && split() && (!background || background.error))
			throw Error(backgroundError);
		if (output) paint(output);
		if (preview.hidden || document.hidden) return;
		const ctx = preview.getContext("2d");
		if (!ctx) throw Error("Video preview is unavailable.");
		if (output)
			ctx.drawImage(output.canvas, 0, 0, preview.width, preview.height);
		else paint(ctx);
	}
	function cancelFrame() {
		window.cancelAnimationFrame(frame);
		frame = 0;
	}
	function manualPreview() {
		cancelFrame();
		if (piece || signal.aborted || preview.hidden || document.hidden) return;
		try {
			draw();
		} catch {
			onError("Cannot render this preview. Reattach the video.");
			return;
		}
		if (!video.paused && !video.ended)
			frame = requestAnimationFrame(manualPreview);
	}
	function sync() {
		if (signal.aborted || piece) return;
		const [width, height] = size();
		preview.hidden = !styled() || !video.videoWidth || video.readyState < 2;
		if (!preview.hidden) {
			const ratio = Math.min(1, 960 / Math.max(width, height));
			const w = Math.max(1, Math.round(width * ratio)),
				h = Math.max(1, Math.round(height * ratio));
			if (preview.width !== w) preview.width = w;
			if (preview.height !== h) preview.height = h;
		}
		const bg = background;
		if (bg) {
			if (!split() || video.paused || document.hidden) bg.pause();
			if (
				split() &&
				!preview.hidden &&
				!document.hidden &&
				bg.readyState >= 2 &&
				Number.isFinite(bg.duration) &&
				bg.duration > 0
			) {
				const target = playhead(
					bg,
					Math.max(0, video.currentTime - getCutStart()),
				);
				if (Math.abs(target - bg.currentTime) > 0.08) bg.currentTime = target;
				if (!video.paused && bg.paused)
					void bg.play().catch(() => {
						if (
							background === bg &&
							split() &&
							!piece &&
							!video.paused &&
							!document.hidden
						)
							onError(backgroundError);
					});
			}
		}
		manualPreview();
	}
	for (const event of [
		"loadeddata",
		"seeked",
		"playing",
		"pause",
		"emptied",
		"ended",
	])
		video.addEventListener(event, sync, { signal });
	document.addEventListener("visibilitychange", sync, { signal });

	// Abort a pending decode as well as an already-loaded loop. No URL, file
	// handle, background audio or derived media is retained in the draft.
	function release() {
		pending?.abort();
		pending = undefined;
		if (background === localBackground) background = undefined;
		localBackground = undefined;
	}
	async function attach(file: File | LocalVideo | null) {
		signal.throwIfAborted();
		release();
		sync();
		if (!file) return;
		if (!file.size || file.size > maxRecordingBytes)
			throw Error("Choose a nonempty background video up to 32 GiB.");
		const request = new AbortController();
		pending = request;
		const bg = document.createElement("video");
		const url = file instanceof File ? URL.createObjectURL(file) : file.url;
		bg.muted = bg.defaultMuted = true;
		bg.volume = 0;
		bg.playsInline = bg.loop = true;
		bg.preload = "auto";
		request.signal.addEventListener(
			"abort",
			() => {
				bg.pause();
				bg.removeAttribute("src");
				bg.load();
				if (file instanceof File) URL.revokeObjectURL(url);
			},
			{ once: true },
		);
		try {
			bg.src = url;
			await ready(bg, "loadeddata", request.signal);
			request.signal.throwIfAborted();
			if (
				!bg.videoWidth ||
				!bg.videoHeight ||
				!Number.isFinite(bg.duration) ||
				bg.duration <= 0
			)
				throw Error(backgroundError);
			localBackground = bg;
			selectBackground();
			bg.addEventListener("seeked", manualPreview, { signal: request.signal });
			sync();
		} catch (error) {
			if (request === pending) release();
			throw error;
		}
	}
	return {
		size,
		draw,
		styled,
		sync,
		attach,
		set(next: ShortSettings) {
			settings = {
				...next,
				accent: /^#[0-9a-f]{6}$/i.test(next.accent) ? next.accent : "#b69bff",
			};
			selectBackground();
			sync();
		},
		async start(cut: CutRange, elapsedMs: number, playSignal: AbortSignal) {
			cancelFrame();
			piece = cut;

			if (!split()) return;
			const bg = background;
			if (!bg || bg.error)
				throw Error(
					"Attach a permitted background video or choose a library clip.",
				);
			// A manual preview seek temporarily drops readyState to HAVE_METADATA.
			// loadeddata only fires on initial load. Wait for seeked on that path.
			if (bg.seeking) await ready(bg, "seeked", playSignal);
			else if (bg.readyState < 2) await ready(bg, "loadeddata", playSignal);
			if (!Number.isFinite(bg.duration) || bg.duration <= 0)
				throw Error(backgroundError);
			// The secondary video follows the edit timeline. A jump to an
			// earlier source cue must not rewind the bottom half of the video.
			const target = playhead(bg, elapsedMs / 1000);
			if (bg.seeking || Math.abs(bg.currentTime - target) > 0.025) {
				bg.currentTime = target;
				await ready(bg, "seeked", playSignal);
			}
			playSignal.throwIfAborted();
			await bg.play();
		},
		pause() {
			background?.pause();
		},
		finish() {
			background?.pause();
			piece = undefined;
		},
		destroy() {
			lifetime.abort();
			cancelFrame();
			release();
			releasePreset();
			background = undefined;
			preview.width = 0;
			backdrop = undefined;
		},
	};
}
