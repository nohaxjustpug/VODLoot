import { backgrounds } from "./background-library.ts";
import "./background-picker.css";

type Clip = (typeof backgrounds)[number];
const time = (seconds: number) =>
	`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function openBackgroundPicker(
	current: string,
	onPick: (id: string) => void,
) {
	const dialog = document.createElement("dialog");
	dialog.className = "background-picker";
	dialog.setAttribute("aria-label", "Background library");
	dialog.innerHTML = `
	<div class="library-head">
		<h2>Background library</h2>
		<button type="button" class="btn" data-library-file>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v4q0 2 2 2h12q2 0 2-2v-4M12 3v12M6 9l6-6 6 6"/></svg>
			My video
		</button>
		<button type="button" class="btn iconbtn" aria-label="Close library" title="Close library" data-library-close>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg>
		</button>
	</div>
	<div class="library-catalog">
		<div class="library-search field">
			<input type="search" data-library-search aria-label="Search backgrounds" placeholder="Search videos" autocomplete="off">
			<span role="status" data-library-count></span>
		</div>
		<div class="library-filters" role="group" aria-label="Categories"></div>
		<div class="library-grid" role="group" aria-label="Background videos"></div>
		<div class="library-empty" hidden>
			<strong>No matching videos</strong>
			<button type="button" class="btn" data-library-reset>Clear filters</button>
		</div>
	</div>
	<div class="library-preview">
		<div class="library-heading" aria-live="polite" aria-atomic="true">
			<span data-library-category></span>
			<h3></h3>
		</div>
		<div class="library-screen">
			<video muted playsinline loop preload="auto" disablepictureinpicture aria-label="Muted preview at half split"></video>
			<span role="status" data-library-status></span>
		</div>
		<div class="library-transport">
			<button class="btn iconbtn" type="button" data-library-play aria-label="Play preview">
				<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 3.5v17L20 12z"/><path d="M5 4h5v16H5zm9 0h5v16h-5z"/></svg>
			</button>
			<input type="range" min="0" step="0.01" value="0" aria-label="Preview position" data-library-seek>
			<span data-library-clock></span>
		</div>
		<p data-library-note></p>
		<button type="button" class="btn primary" data-library-use>Use video</button>
	</div>`;
	const find = <T extends HTMLElement = HTMLElement>(selector: string) => {
		const element = dialog.querySelector<T>(selector);
		if (!element) throw new Error("Missing background library control");
		return element;
	};
	const search = find<HTMLInputElement>("[data-library-search]");
	const grid = find(".library-grid");
	const filters = find(".library-filters");
	const empty = find(".library-empty");
	const video = find<HTMLVideoElement>("video");
	const seek = find<HTMLInputElement>("[data-library-seek]");
	const play = find<HTMLButtonElement>("[data-library-play]");
	const use = find<HTMLButtonElement>("[data-library-use]");
	const clock = find("[data-library-clock]");
	const status = find("[data-library-status]");
	const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
	const lifetime = new AbortController();
	const { signal } = lifetime;
	let autoplay = !motion.matches;
	let category = "";
	let visible: Clip[] = [];
	let selected: Clip | undefined;

	function close() {
		if (signal.aborted) return;
		lifetime.abort();
		video.pause();
		video.removeAttribute("src");
		video.load();
		dialog.close();
		dialog.remove();
	}
	function commit(id: string) {
		close();
		onPick(id);
	}
	dialog.onclose = close;
	dialog.oncancel = (event) => {
		event.preventDefault();
		close();
	};
	find("[data-library-close]").onclick = close;
	find("[data-library-file]").onclick = () => commit("file");
	use.onclick = () => {
		if (selected) commit(selected.id);
	};

	function syncTime() {
		const duration = Number.isFinite(video.duration)
			? video.duration
			: (selected?.seconds ?? 0);
		seek.max = String(duration);
		seek.valueAsNumber = video.currentTime;
		seek.style.setProperty(
			"--played",
			`${duration ? (100 * video.currentTime) / duration : 0}%`,
		);
		clock.textContent = time(video.currentTime);
		clock.dataset.length = time(Math.round(duration));
		seek.setAttribute(
			"aria-valuetext",
			`${clock.textContent} of ${clock.dataset.length}`,
		);
	}
	function syncPlay() {
		play.dataset.playing = String(!video.paused && !video.error);
		const label = video.error
			? "Retry preview"
			: video.paused
				? "Play preview"
				: "Pause preview";
		play.setAttribute("aria-label", label);
		play.title = label;
	}
	const playPreview = () => {
		void video.play().catch((error) => {
			if (signal.aborted || error.name === "AbortError" || video.error) return;
			status.textContent = "Press play to preview.";
			syncPlay();
		});
	};
	video.onplay = syncPlay;
	video.onpause = syncPlay;
	video.ontimeupdate = syncTime;
	video.onloadeddata = () => {
		status.textContent = "";
		seek.disabled = use.disabled = false;
		syncTime();
	};
	video.onplaying = () => {
		status.textContent = "";
		syncPlay();
	};
	video.onerror = () => {
		status.textContent = "Preview unavailable. Press play to retry.";
		use.disabled = seek.disabled = true;
		syncPlay();
	};
	seek.oninput = () => {
		video.currentTime = seek.valueAsNumber;
		syncTime();
	};
	play.onclick = () => {
		if (video.error) video.load();
		autoplay = video.paused;
		if (autoplay) playPreview();
		else video.pause();
	};
	document.addEventListener(
		"visibilitychange",
		() => {
			if (document.hidden) video.pause();
			else if (autoplay && visible.length) playPreview();
		},
		{ signal },
	);
	motion.addEventListener(
		"change",
		() => {
			if (motion.matches) {
				autoplay = false;
				video.pause();
			}
		},
		{ signal },
	);

	const cards = new Map<Clip, HTMLButtonElement>();
	function preview(clip: Clip) {
		if (clip === selected) return;
		if (selected) {
			const old = cards.get(selected);
			if (old) {
				old.setAttribute("aria-pressed", "false");
				old.tabIndex = -1;
			}
		}
		selected = clip;
		const card = cards.get(clip);
		if (card) {
			card.setAttribute("aria-pressed", "true");
			card.tabIndex = 0;
		}
		find("h3").textContent = clip.title;
		find("[data-library-category]").textContent = clip.category;
		find("[data-library-note]").textContent = clip.ownerOnly
			? "Owner preview only. Keep footage and edits private."
			: clip.id === "garden"
				? "Credit required. Share edits under CC BY-SA 4.0."
				: "Credit required. Copy it from Format before sharing.";
		use.disabled = seek.disabled = true;
		status.textContent = "Loading preview…";
		video.pause();
		video.poster = `/backgrounds/${clip.id}.jpg`;
		video.src = `/backgrounds/${clip.id}.mp4`;
		video.muted = true;
		syncTime();
		syncPlay();
		if (autoplay) playPreview();
	}
	for (const clip of backgrounds) {
		const card = document.createElement("button");
		card.type = "button";
		card.tabIndex = -1;
		card.dataset.libraryItem = clip.id;
		card.setAttribute("aria-pressed", "false");
		card.innerHTML = `<span><img alt="" draggable="false"><time></time>
			<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg>
		</span><strong></strong>`;
		const image = card.querySelector("img");
		if (image) image.src = `/backgrounds/${clip.id}.jpg`;
		const duration = card.querySelector("time");
		if (duration) duration.textContent = time(Math.round(clip.seconds));
		const title = card.querySelector("strong");
		if (title) title.textContent = clip.title;
		card.title = clip.title;
		card.onclick = () => preview(clip);
		cards.set(clip, card);
		grid.append(card);
	}
	function filter() {
		const terms = search.value.trim().toLowerCase().split(/\s+/);
		visible = backgrounds.filter((clip) => {
			const topic =
				clip.category === "Parkour"
					? "minecraft"
					: clip.category === "Mega Ramp"
						? "gta 5"
						: "";
			const words =
				`${clip.title} ${clip.category} ${clip.id} ${topic}`.toLowerCase();
			const match =
				(!category || clip.category === category) &&
				terms.every((term) => words.includes(term));
			const card = cards.get(clip);
			if (card) card.hidden = !match;
			return match;
		});
		for (const button of filters.querySelectorAll("button"))
			button.setAttribute(
				"aria-pressed",
				String(button.dataset.libraryFilter === (category || "All")),
			);
		find("[data-library-count]").textContent =
			`${visible.length} ${visible.length === 1 ? "video" : "videos"}`;
		empty.hidden = visible.length > 0;
		grid.hidden = !empty.hidden;
		find(".library-preview").hidden = !visible.length;
		if (!visible.length) video.pause();
		else if (!selected || !visible.includes(selected)) preview(visible[0]);
		else if (autoplay && video.paused) playPreview();
		grid.scrollTop = 0;
	}
	for (const name of [
		"",
		...new Set(backgrounds.map((clip) => clip.category)),
	]) {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = name || "All";
		button.dataset.libraryFilter = button.textContent;
		button.onclick = () => {
			category = name;
			filter();
		};
		filters.append(button);
	}
	search.oninput = filter;
	find("[data-library-reset]").onclick = () => {
		search.value = "";
		category = "";
		filter();
		search.focus();
	};
	grid.onkeydown = (event) => {
		if (!selected || !visible.length) return;
		const columns =
			getComputedStyle(grid).gridTemplateColumns.split(" ").length;
		const position = visible.indexOf(selected);
		const moves: Record<string, number> = {
			ArrowLeft: position - 1,
			ArrowRight: position + 1,
			ArrowUp: position - columns,
			ArrowDown: position + columns,
			Home: 0,
			End: visible.length - 1,
		};
		if (!Object.hasOwn(moves, event.key)) return;
		event.preventDefault();
		const next = visible[moves[event.key]];
		if (next) {
			preview(next);
			cards.get(next)?.focus();
		}
	};
	document.body.append(dialog);
	dialog.showModal();
	const start = backgrounds.find((clip) => clip.id === current);
	if (start) preview(start);
	filter();
	if (selected) cards.get(selected)?.scrollIntoView({ block: "nearest" });
	return close;
}
