import { reveal } from "./reveal.js";
import "./intel.css";
import {
	listPublications,
	removePublication,
	savePublication,
} from "./account-client.ts";
import {
	engagement,
	type Metric,
	metrics,
	platforms,
	postLink,
	type Publication,
	rankPosts,
	summarize,
} from "./intel-model.ts";
import { listProjects, listSaved } from "./store.ts";

type Clip = Pick<Publication, "projectId" | "momentId">;
const clipKey = (clip: Clip) => JSON.stringify([clip.projectId, clip.momentId]);
const sameClip = (a: Clip, b: Clip) =>
	a.projectId === b.projectId && a.momentId === b.momentId;

function escapeHtml(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

const keys = Object.keys(metrics) as Metric[];
function required<T extends HTMLElement = HTMLElement>(
	root: HTMLElement,
	selector: string,
) {
	const result = root.querySelector<T>(selector);
	if (!result) throw new Error("Intel view unavailable.");
	return result;
}

const numbers = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function format(key: Metric, value: number | null) {
	if (value === null) return "—";
	const percentage = key === "retention" || key === "engagement";
	const number = value > 0 && value < 0.01 ? "&lt;0.01" : numbers.format(value);
	return percentage ? `${number}%` : number;
}

function clock(time: number) {
	const s = Math.floor(time / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function summary(posts: Publication[]) {
	const totals = summarize(posts);
	return `<dl class="intel-totals">${keys
		.map(
			(key) => `<div>
		<dt>${key === "retention" ? "Avg. retention" : metrics[key]}</dt>
		<dd>${format(key, totals[key])}</dd></div>`,
		)
		.join("")}</dl>
	<p class="intel-note">${posts.length} ${posts.length === 1 ? "post" : "posts"} · Retention reported for ${totals.measured} of ${posts.length}. A dash means the metric is unavailable.</p>
	<details class="intel-note"><summary>How these numbers work</summary>
	<p>Engagement is total likes, comments and shares divided by total views. Retention is the mean of the percentages you entered, with equal weight per post. Each platform counts separately. Editing a post replaces its previous numbers.</p>
	<p>Post age, audience and platform can affect results. Small samples are especially sensitive to outliers. These comparisons cannot tell you what caused a difference.</p></details>`;
}

function postFields(item?: Publication) {
	const today = new Date().toISOString().slice(0, 10);
	return `<label class="field">Published on<input name="published" type="date" required max="${today}" value="${escapeHtml(item?.published ?? today)}" aria-describedby="date-hint"></label>
	<label class="field">Post URL (optional)<input name="url" type="url" maxlength="2048" placeholder="https://" value="${escapeHtml(item?.url ?? "")}"></label>
	<small id="date-hint">Use the publication date in UTC. Links are saved privately. VODLoot doesn’t fetch the post.</small>
	<div class="intel-fields">${(
		["views", "likes", "comments", "shares"] as const
	)
		.map(
			(key) => `
	<label class="field">${metrics[key]}<input name="${key}" type="number" inputmode="numeric" min="0" max="1000000000000" step="1" required value="${item?.[key] ?? ""}"></label>`,
		)
		.join("")}</div>
	<label class="field">Retention % (optional)<input name="retention" type="number" inputmode="decimal" min="0" max="100" step="any" value="${item?.retention ?? ""}" placeholder="0–100"></label>`;
}

export function mountIntel(root: HTMLElement, selected?: Clip) {
	let closed = false;
	let stopReveals: (() => void) | undefined;
	let metric: Metric = "views";
	let posts: Publication[] = [];
	const projects = new Map(
		listProjects().map((project) => [project.id, project]),
	);
	const saved = listSaved();
	const clips = saved.map((clip) => {
		const project = projects.get(clip.projectId);
		const time = `${clock(clip.moment.start_ms)}–${clock(clip.moment.end_ms)}`;
		const source = `${project?.sample ? "Sample · " : ""}${project?.name} · ${time}`;
		return {
			projectId: clip.projectId,
			momentId: clip.momentId,
			title: clip.moment.title,
			source,
		};
	});
	const byId = new Map(clips.map((c) => [clipKey(c), c]));
	function describe(post: Publication) {
		const clip = byId.get(clipKey(post));
		return {
			title: clip?.title ?? "Saved clip unavailable",
			source: clip?.source ?? "Reload to check your Vault",
		};
	}
	function modal(title: string, content: string) {
		const dialog = document.createElement("dialog");
		dialog.setAttribute("aria-labelledby", "intel-dialog-title");
		dialog.innerHTML = `<div class="modalhead"><h2 id="intel-dialog-title">${title}</h2>
			<button type="button" class="btn" data-dismiss>Close</button></div>${content}
			<p role="alert"></p>`;
		root.append(dialog);
		dialog
			.querySelector("button")
			?.addEventListener("click", () => dialog.close());
		dialog.onclose = () => dialog.remove();
		dialog.showModal();
		return dialog;
	}

	function compare() {
		const dialog = modal(
			"Compare posts",
			`<div class="intel-fields">${["First post", "Second post"]
				.map(
					(label, index) =>
						`<label class="field">${label}<select>${posts
							.map(
								(post, i) =>
									`<option value="${i}" ${i === index ? "selected" : ""}>${escapeHtml(post.platform)} · ${escapeHtml(describe(post).title)} · ${escapeHtml(describe(post).source)}</option>`,
							)
							.join("")}</select></label>`,
				)
				.join("")}</div>
			<div aria-live="polite"></div>
			<p class="intel-note">Compare similar post ages and audiences. A dash means no data.</p>`,
		);
		const [first, second] = dialog.querySelectorAll("select");
		const update = () => {
			const pair = [posts[first.selectedIndex], posts[second.selectedIndex]];
			const output = required(dialog, "[aria-live]");
			output.innerHTML =
				pair[0] === pair[1]
					? "<p>Choose two different posts.</p>"
					: `<table class="intel-pair"><caption class="sr">Post performance</caption>
				<thead><tr><th scope="col">Metric</th>${pair.map((post) => `<th scope="col">${escapeHtml(describe(post).title)}<small>${escapeHtml(post.platform)}<br>${escapeHtml(post.published)}</small></th>`).join("")}</tr></thead>
				<tbody>${keys
					.map(
						(key) =>
							`<tr><th scope="row">${metrics[key]}</th>${pair
								.map(
									(post) =>
										`<td>${format(key, key === "engagement" ? engagement(post) : post[key])}</td>`,
								)
								.join("")}</tr>`,
					)
					.join("")}</tbody></table>`;
		};
		first.onchange = second.onchange = update;
		update();
	}

	function openSlots() {
		const used = new Map<string, Set<string>>();
		for (const post of posts) {
			const key = clipKey(post);
			const occupied = used.get(key) ?? new Set<string>();
			occupied.add(post.platform);
			used.set(key, occupied);
		}
		return clips
			.map((clip) => {
				const occupied = used.get(clipKey(clip));
				return {
					...clip,
					available: platforms.filter((platform) => !occupied?.has(platform)),
				};
			})
			.filter((clip) => clip.available.length);
	}

	function editor(item?: Publication, deleting = false, prefill?: Clip) {
		const title = deleting ? "Remove post" : item ? "Edit post" : "Log post";
		const label = deleting
			? "Remove post"
			: item
				? "Save changes"
				: "Save post";
		const choices = item ? [] : openSlots();
		const existing = item
			? `<p>${escapeHtml(describe(item).title)} · ${escapeHtml(item.platform)}</p>`
			: "";
		const dialog = modal(
			title,
			`<form>${existing}
			${
				!item
					? `<label class="field">Vault clip<select name="clip" required>${choices
							.map(
								(clip, i) =>
									`<option value="${i}" ${prefill && sameClip(clip, prefill) ? "selected" : ""}>${escapeHtml(clip.title)} · ${escapeHtml(clip.source)}</option>`,
							)
							.join("")}</select></label>
				<label class="field">Platform<select name="platform" required></select></label>
				<small>One post per clip per platform. Edit an existing entry to update its numbers.</small>`
					: ""
			}
			${deleting ? "<p>This removes the metrics and link from Intel. Your saved clip and the published video stay in place.</p>" : postFields(item)}
			<button type="submit" class="btn ${deleting ? "danger" : "primary"}">${label}</button></form>`,
		);
		const form = required<HTMLFormElement>(dialog, "form");
		if (!item) {
			const clip = required<HTMLSelectElement>(form, '[name="clip"]');
			const platform = required<HTMLSelectElement>(form, '[name="platform"]');
			const update = () => {
				platform.replaceChildren(
					...choices[clip.selectedIndex].available.map(
						(value) => new Option(value, value),
					),
				);
			};
			clip.onchange = update;
			update();
		}
		const submit = required<HTMLButtonElement>(form, "button");
		const error = required(dialog, '[role="alert"]');
		dialog.oncancel = (event) => {
			if (submit.disabled) event.preventDefault();
		};
		form.onsubmit = async (event) => {
			event.preventDefault();
			event.stopPropagation();
			if (submit.disabled) return;
			const data = new FormData(form);
			const field = (key: string) => String(data.get(key) ?? "").trim();
			const clip = item ?? choices[Number(field("clip"))];
			const url = field("url");
			if (url && !postLink(url)) {
				error.textContent =
					"Use a public HTTPS link without credentials or spaces.";
				form.querySelector<HTMLInputElement>('[name="url"]')?.focus();
				return;
			}
			error.textContent = "";
			submit.textContent = deleting ? "Removing…" : "Saving…";
			for (const el of dialog.querySelectorAll<
				HTMLInputElement | HTMLButtonElement | HTMLSelectElement
			>("button,input,select"))
				el.disabled = true;
			try {
				posts =
					item && deleting
						? await removePublication(item)
						: await savePublication({
								projectId: clip.projectId,
								momentId: clip.momentId,
								platform: item?.platform ?? field("platform"),
								url,
								published: field("published"),
								views: Number(field("views")),
								likes: Number(field("likes")),
								comments: Number(field("comments")),
								shares: Number(field("shares")),
								retention: field("retention")
									? Number(field("retention"))
									: null,
								revision: item?.revision ?? 0,
							});
				if (closed) return;
				dialog.close();
				render(deleting ? "Post removed." : "Post saved.");
			} catch (err) {
				if (closed) return;
				error.textContent =
					err instanceof Error
						? err.message
						: "Could not save changes. Try again.";
				submit.textContent = label;
				for (const el of dialog.querySelectorAll<
					HTMLInputElement | HTMLButtonElement | HTMLSelectElement
				>("button,input,select"))
					el.disabled = false;
				submit.focus();
			}
		};
	}

	function results() {
		const ranked = rankPosts(posts, metric);
		const max = ranked[0]?.value ?? 0;
		const list = required(root, "ol");
		list.innerHTML = ranked
			.map(({ post, value }, index) => {
				const clip = describe(post);
				const href = postLink(post.url);
				return `<li>
				<div><small>${escapeHtml(post.platform)} · ${escapeHtml(post.published)}</small>
				<h3>${escapeHtml(clip.title)}</h3><small>${escapeHtml(clip.source)}</small></div>
				<div class="intel-bar"><span>${metrics[metric]}</span><strong>${format(metric, value)}</strong>
				<div aria-hidden="true"><i style="width:${max ? ((value ?? 0) / max) * 100 : 0}%"></i></div></div>
				<div class="actions">${href ? `<a class="btn plain" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">Open post</a>` : ""}
				<button class="btn" data-edit="${index}" type="button">Edit</button>
				<button class="btn danger" data-remove="${index}" type="button">Remove</button></div></li>`;
			})
			.join("");
		stopReveals?.();
		stopReveals = reveal(list, "li");
		list.onclick = (event) => {
			const target = (event.target as Element).closest("button");
			if (!target) return;
			const { edit, remove } = target.dataset;
			editor(ranked[Number(edit ?? remove)].post, remove !== undefined);
		};
	}

	function render(message = "") {
		if (!posts.length) stopReveals?.();
		const available = openSlots();
		const prefill = selected;
		selected = undefined;
		const matched = prefill && available.find((c) => sameClip(c, prefill));
		const logged = prefill && posts.find((p) => sameClip(p, prefill));
		root.innerHTML = `<section class="pagehead"><div><h1>Intel Lite</h1>
			<p>Track published clips using numbers you enter from each platform.</p></div>
			${available.length ? '<button class="btn primary" type="button" data-log>Log post</button>' : ""}</section>
			<p role="status" tabindex="-1">${message}</p>
			${
				posts.length
					? `${summary(posts)}
				<div class="sectionhead"><h2>Published posts</h2>
				<div class="actions"><label class="inline">Rank by<select>${keys.map((key) => `<option value="${key}" ${key === metric ? "selected" : ""}>${metrics[key]}</option>`).join("")}</select></label>
				${posts.length >= 2 ? '<button class="btn" data-compare type="button">Compare posts</button>' : ""}</div></div>
				<ol class="intel-results"></ol>
				${posts.length === 1 ? '<p class="intel-note">Log another post for a side-by-side comparison.</p>' : ""}`
					: `<section class="empty"><h2>No published posts yet</h2>
				${
					clips.length
						? "<p>Log a post from a saved clip to see views, engagement and retention here.</p>"
						: '<p>Save a moment in Radar first. Once you publish the clip, log its numbers here.</p><a class="btn" href="#radar">Open Radar</a>'
				}</section>`
			}`;
		root.querySelector("[data-log]")?.addEventListener("click", () => editor());
		root.querySelector("[data-compare]")?.addEventListener("click", compare);
		const sort = root.querySelector("select");
		if (sort) {
			sort.onchange = () => {
				metric = sort.value as Metric;
				results();
			};
			results();
		}
		if (message) root.querySelector<HTMLElement>('[role="status"]')?.focus();
		if (matched) editor(undefined, false, matched);
		else if (logged) editor(logged);
	}

	async function load() {
		root.innerHTML = '<p role="status">Loading Intel Lite…</p>';
		try {
			posts = await listPublications();
			if (!closed) render();
		} catch (err) {
			if (closed) return;
			root.innerHTML =
				'<p role="alert"></p><button class="btn" type="button">Retry</button>';
			required(root, "p").textContent =
				err instanceof Error ? err.message : "Unable to load posts.";
			required(root, "button").onclick = load;
		}
	}
	void load();
	return () => {
		closed = true;
		stopReveals?.();
		root.querySelector("dialog")?.close();
		root.replaceChildren();
	};
}
