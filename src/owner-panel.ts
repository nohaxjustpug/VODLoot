import "./owner-panel.css";
import {
	account,
	accountHeaders,
	checkAccountResponse,
} from "./account-client.ts";
import type { OwnerAnalytics } from "./owner-model.ts";
import { mountTesters } from "./owner-testers.ts";
import { reveal } from "./reveal.js";

interface OwnerReport {
	generatedAt: number;
	analytics?: OwnerAnalytics;
	sections: { title: string; rows: { label: string; value: string }[] }[];
}

function element<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	content = "",
	classes = "",
) {
	const node = document.createElement(tag);
	node.textContent = content;
	if (classes) node.className = classes;
	return node;
}

const count = (n: number) => n.toLocaleString();
function minutes(seconds: number) {
	return seconds > 0 && seconds < 6
		? "<0.1"
		: (seconds / 60).toLocaleString(undefined, { maximumFractionDigits: 1 });
}
function overview(data: OwnerAnalytics) {
	const { tiers, mode, linked, months } = data;
	const summary = element("dl", "", "owner-totals");
	for (const [label, amount, detail] of [
		[
			"Subscriptions",
			count(tiers.starter + tiers.pro),
			mode === "stripe-test"
				? "Stripe test mode"
				: mode === "local"
					? "Simulated billing"
					: "Billing disabled",
		],
		["Testers", count(tiers.tester), "Free Pro access"],
		["Linked devices", count(linked), "Across all plans"],
		["Minutes", minutes(months.at(-1)?.seconds ?? 0), "This month · UTC"],
	]) {
		const group = element("div");
		const value = element("dd", amount);
		value.append(element("small", detail));
		group.append(element("dt", label), value);
		summary.append(group);
	}
	return summary;
}
function chart(title: string, subtitle: string) {
	const section = element("section", "", "panel owner-chart");
	section.append(element("h2", title), element("p", subtitle));
	return section;
}
function distribution({ accounts, tiers, billing }: OwnerAnalytics) {
	const panel = chart(
		"Account mix",
		"Each account counts once. Only Starter and Pro count as subscriptions.",
	);
	const view = element("div", "", "owner-mix");
	const ring = element("div", "", "owner-ring");
	const segments = element("ul", "", "owner-segments");
	const svgNS = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(svgNS, "svg");
	svg.setAttribute("viewBox", "0 0 100 100");
	svg.setAttribute("aria-hidden", "true");
	const pieces = [
		["Starter", tiers.starter, "var(--fg)"],
		["Pro", tiers.pro, "var(--accent)"],
		["Trial", tiers.trial, "var(--muted)"],
		["Testers", tiers.tester, "var(--success)"],
		["Owner", tiers.owner, "#86bfff"],
	] as const;
	let start = 0;
	for (const [name, n, color] of pieces) {
		const segment = element("li");
		const swatch = element("i");
		swatch.style.backgroundColor = color;
		segment.append(swatch, element("span", name), element("strong", count(n)));
		segments.append(segment);
		if (!n || !accounts) continue;
		const pct = (n / accounts) * 100;
		const arc = document.createElementNS(svgNS, "circle");
		arc.setAttribute("cx", "50");
		arc.setAttribute("cy", "50");
		arc.setAttribute("r", "44");
		arc.setAttribute("pathLength", "100");
		arc.setAttribute("stroke", color);
		arc.setAttribute("stroke-dasharray", `${pct} ${100 - pct}`);
		arc.setAttribute("stroke-dashoffset", String(-start));
		svg.append(arc);
		start += pct;
	}
	const center = element("div");
	center.append(
		element("strong", count(accounts)),
		element("span", "Accounts"),
	);
	ring.append(svg, center);
	view.append(ring, segments);
	panel.append(
		view,
		element(
			"p",
			`${count(billing.pastDue)} past due · ${count(billing.canceling)} ending at renewal`,
			"owner-footnote",
		),
	);
	return panel;
}

function historyChart({ months }: OwnerAnalytics) {
	const panel = chart(
		"Transcription minutes",
		"Six UTC months including this month so far. Tester history follows current access.",
	);
	const maximum = Math.max(0, ...months.map((m) => m.seconds));
	const bars = element("ol", "", "owner-bars");
	const fmt = new Intl.DateTimeFormat("en-US", {
		month: "short",
		timeZone: "UTC",
	});
	for (const { month, seconds, testerSeconds } of months) {
		const label = element(
			"time",
			fmt.format(new Date(`${month}-01T00:00:00Z`)),
		);
		label.dateTime = month;
		const column = element("li");
		const bar = element("div");
		bar.setAttribute("aria-hidden", "true");
		for (const amount of [seconds - testerSeconds, testerSeconds]) {
			const block = element("i");
			block.style.height = `${maximum ? (amount / maximum) * 100 : 0}%`;
			bar.append(block);
		}
		const text = element("span", minutes(seconds));
		text.prepend(element("span", "Total minutes ", "sr"));
		const tester = element("span", minutes(testerSeconds), "owner-tester");
		tester.prepend(element("span", "Tester minutes ", "sr"));
		column.append(label, bar, text, tester);
		bars.append(column);
	}
	const legend = element("p", "", "owner-footnote");
	if (maximum)
		legend.append(
			"Total above · ",
			element("span", "Tester minutes below", "owner-tester"),
		);
	else legend.textContent = "No transcription minutes reported yet.";
	panel.append(bars, legend);
	return panel;
}

function groups(data: OwnerAnalytics) {
	const panel = chart(
		"Activity by access",
		"Projects and minutes include this month’s voluntary desktop reports. Minutes reset each UTC month. Responses cover 90 days.",
	);
	const table = element("table", "", "owner-cohorts");
	const labels = [
		"Group",
		"Accounts",
		"Devices",
		"Projects",
		"Minutes",
		"Responses",
	];
	const header = table.createTHead().insertRow();
	for (const label of labels) {
		const th = element("th", label);
		th.scope = "col";
		header.append(th);
	}
	const body = table.createTBody();
	for (const group of data.cohorts) {
		const row = body.insertRow();
		const label = element("th", group.label);
		label.scope = "row";
		row.append(label);
		[
			count(group.accounts),
			count(group.linked),
			count(group.projects),
			minutes(group.seconds),
			count(group.respondents),
		].forEach((text, i) => {
			const cell = row.insertCell();
			const mobile = element("span", labels[i + 1]);
			mobile.setAttribute("aria-hidden", "true");
			cell.append(mobile, text);
		});
	}
	panel.append(table);
	return panel;
}

function feedbackView({ feedback: f }: OwnerAnalytics) {
	const panel = chart(
		"Shared feedback",
		"Latest response per account in the past 90 days.",
	);
	if (!f.total) {
		panel.append(
			element(
				"p",
				"No responses shared yet. Private clip notes stay in the workspace.",
				"owner-empty",
			),
		);
		return panel;
	}
	const question = element("h3", "Would you use VODLoot for your next cut?");
	const answers = element("ul", "", "owner-answers");
	for (const [label, n, color] of [
		["Yes", f.yes, "var(--success)"],
		["Unsure", f.unsure, "var(--accent)"],
		["No", f.no, "var(--error)"],
		["Skipped", f.total - f.yes - f.unsure - f.no, "var(--muted)"],
	] as const) {
		const line = element("li");
		const track = element("div");
		const fill = element("i");
		fill.style.width = `${(n / f.total) * 100}%`;
		fill.style.backgroundColor = color;
		track.append(fill);
		line.append(element("span", label), track, element("strong", count(n)));
		answers.append(line);
	}
	panel.append(
		question,
		answers,
		element(
			"p",
			`${count(f.total)} ${f.total === 1 ? "response" : "responses"}`,
		),
	);
	const comments = element("details", "", "owner-comments");
	if (f.recent.length) {
		comments.append(element("summary", `Recent comments (${f.recent.length})`));
		for (const item of f.recent) {
			const article = element("article");
			article.append(
				element(
					"h3",
					`${item.tester ? "Tester" : "Account"} · ${new Date(item.at).toLocaleString()}`,
				),
			);
			for (const [label, value] of [
				["Worked well", item.worked],
				["Got stuck", item.obstacle],
				["First change", item.change],
			]) {
				if (!value) continue;
				const quote = element("p", value);
				quote.dir = "auto";
				article.append(element("strong", label), quote);
			}
			comments.append(article);
		}
		panel.append(comments);
	}
	return panel;
}

function overviewView(report: OwnerReport, expiry: number) {
	const fragment = document.createDocumentFragment();
	const localTime = (value: number) => new Date(value).toLocaleTimeString();
	const status = element("p", "", "owner-status");
	status.append(
		element("strong", "Owner verified"),
		element("span", `Updated ${localTime(report.generatedAt)}`),
		element("span", `Locks at ${localTime(expiry)}`),
	);
	fragment.append(status);
	if (report.analytics) fragment.append(overview(report.analytics));
	return fragment;
}

function reportView(report: OwnerReport) {
	const fragment = document.createDocumentFragment();
	if (report.analytics) {
		const data = report.analytics;
		const charts = element("div", "", "owner-charts");
		charts.append(
			distribution(data),
			historyChart(data),
			groups(data),
			feedbackView(data),
		);
		fragment.append(charts);
	}
	const grid = element("div", "", "owner-details");
	for (const { title, rows } of report.sections) {
		const panel = element("section", "");
		panel.className = "panel";
		const details = element("dl", "");
		for (const { label, value } of rows) {
			const pair = element("div", "");
			pair.append(element("dt", label), element("dd", value));
			details.append(pair);
		}
		panel.append(element("h2", title), details);
		grid.append(panel);
	}
	fragment.append(grid);
	return fragment;
}

export function mountOwnerPanel(
	container: HTMLElement,
	denied: () => void,
	mountRequests?: typeof import("./owner-inbox.ts").mountInbox,
) {
	const listeners = new AbortController();
	const ownerId = account?.id;
	let active: AbortController | undefined;
	let expires = 0;
	let poll = 0;
	const summary = element("div");
	const reports = element("div");
	let testers: ReturnType<typeof mountTesters> | undefined;
	let inbox: { destroy(): void } | undefined;
	let stopReveals: (() => void) | undefined;
	function stopReportMotion() {
		stopReveals?.();
		stopReveals = undefined;
	}

	function clear() {
		stopReportMotion();
		active?.abort();
		window.clearTimeout(expires);
		window.clearTimeout(poll);
		inbox?.destroy();
		inbox = undefined;
		testers?.destroy();
		testers = undefined;
		summary.replaceChildren();
		reports.replaceChildren();
		container.replaceChildren();
	}

	function lock() {
		clear();
		container.append(verification());
	}

	function current(request: AbortController) {
		return (
			!request.signal.aborted &&
			container.isConnected &&
			!document.hidden &&
			account?.owner === true &&
			account.id === ownerId &&
			location.hash === "#owner"
		);
	}

	function showRetry(message: string) {
		clear();
		const reason = element("p", message);
		reason.setAttribute("role", "alert");
		const retry = element("button", "Check access again");
		retry.className = "btn";
		retry.type = "button";
		retry.onclick = () => void refresh();
		container.append(reason, retry);
	}

	function verification() {
		const panel = element("section", "");
		panel.className = "panel owner-verify";
		const form = element("form", "");
		const user = element("input", "");
		user.type = "text";
		user.hidden = true;
		user.autocomplete = "username";
		user.value = account?.email ?? "";
		form.append(user);
		const label = element("label", "Account password");
		label.className = "field";
		const input = element("input", "");
		input.type = "password";
		input.required = true;
		input.maxLength = 128;
		input.autocomplete = "current-password";
		input.spellcheck = false;
		label.append(input);
		const verify = element("button", "Open dashboard");
		verify.type = "submit";
		verify.className = "btn primary";
		const error = element("p", "");
		error.setAttribute("role", "alert");
		form.append(label, verify, error);
		form.onsubmit = async (event) => {
			event.preventDefault();
			event.stopPropagation();
			if (verify.disabled) return;
			const request = new AbortController();
			active = request;
			verify.disabled = true;
			const password = input.value;
			input.value = "";
			error.textContent = "Checking password…";
			try {
				const response = await fetch("/api/account/owner/verify", {
					method: "POST",
					mode: "same-origin",
					referrerPolicy: "same-origin",
					credentials: "same-origin",
					cache: "no-store",
					redirect: "error",
					headers: { ...accountHeaders(), "Content-Type": "application/json" },
					body: JSON.stringify({ password }),
					signal: request.signal,
				});
				if (!current(request)) return;
				checkAccountResponse(response);
				if (response.status === 404) return denied();
				if (response.ok) return void refresh();
				if ([429, 403, 428].includes(response.status)) {
					error.textContent =
						response.status === 429
							? "Too many attempts. Wait before signing in again."
							: "The account password was incorrect. Try again.";
					verify.disabled = false;
					input.focus();
					return;
				}
				throw new Error("Verification unavailable");
			} catch {
				if (current(request))
					showRetry("Verification is unavailable. Check access again.");
			}
		};
		panel.append(
			element("h2", "Continue to dashboard"),
			element(
				"p",
				"Enter your account password to unlock the dashboard for five minutes.",
			),
			form,
		);
		return panel;
	}

	async function refresh() {
		active?.abort();
		window.clearTimeout(poll);
		const request = new AbortController();
		active = request;
		if (!current(request)) return clear();
		if (!container.childElementCount)
			container.textContent = "Checking owner access…";
		try {
			const started = performance.now();
			const response = await fetch("/api/account/owner", {
				headers: accountHeaders(),
				credentials: "same-origin",
				cache: "no-store",
				redirect: "error",
				signal: request.signal,
			});
			if (!current(request)) return;
			checkAccountResponse(response);
			if (response.status === 404 || response.status === 403) {
				clear();
				return denied();
			}
			if (!response.ok && response.status !== 428)
				throw new Error("Report unavailable.");
			const body = await response.json();
			if (!current(request)) return;
			window.clearTimeout(expires);
			if (response.status === 428) return lock();
			const { report, expiresAt } = body;
			// Derive the lifetime from server time so a slow client clock cannot extend a grant.
			const remaining = Math.min(
				expiresAt - report.generatedAt - (performance.now() - started),
				300000,
			);
			if (!Number.isFinite(remaining) || remaining <= 0)
				return showRetry("Owner verification expired.");
			// Keep periodic report refreshes still.
			const opening = !summary.isConnected;
			stopReportMotion();
			const expanded =
				container.querySelector<HTMLDetailsElement>(".owner-comments")?.open;
			const focused =
				document.activeElement ===
				container.querySelector(".owner-comments summary");
			// Keep the form and one-time credentials in place across report polls.
			if (opening) container.replaceChildren(summary, reports);
			summary.replaceChildren(overviewView(report, expiresAt));
			reports.replaceChildren(reportView(report));
			if (body.testerManagement === true) {
				if (!testers) {
					testers = mountTesters(
						reports,
						lock,
						() => {
							clear();
							denied();
						},
						refresh,
					);
					inbox = mountRequests?.(
						testers.panel,
						lock,
						() => {
							clear();
							denied();
						},
						(email) => testers?.selectEmail(email),
					);
				}
			} else {
				inbox?.destroy();
				inbox = undefined;
				testers?.destroy();
				testers = undefined;
			}
			const comments =
				container.querySelector<HTMLDetailsElement>(".owner-comments");
			if (comments && expanded) comments.open = true;
			if (comments && focused)
				comments.querySelector("summary")?.focus({ preventScroll: true });
			if (opening) stopReveals = reveal(container, ".panel");
			expires = window.setTimeout(lock, remaining);
			poll = window.setTimeout(() => void refresh(), 15000);
		} catch {
			if (current(request))
				showRetry("The owner report could not be loaded. Check access again.");
		}
	}

	document.addEventListener(
		"visibilitychange",
		() => {
			clear();
			if (!document.hidden) void refresh();
		},
		{ signal: listeners.signal },
	);
	window.addEventListener("pagehide", clear, { signal: listeners.signal });
	void refresh();
	return () => {
		listeners.abort();
		clear();
	};
}
