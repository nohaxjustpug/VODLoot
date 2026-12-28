import { reveal } from "./reveal.js";
import {
	account,
	accountHeaders,
	checkAccountResponse,
} from "./account-client.ts";

interface OwnerReport {
	generatedAt: number;
	sections: { title: string; rows: { label: string; value: string }[] }[];
}

function element<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	content: string,
) {
	const node = document.createElement(tag);
	node.textContent = content;
	return node;
}

function reportView(report: OwnerReport, expiry: number) {
	const fragment = document.createDocumentFragment();
	const localTime = (value: number) => new Date(value).toLocaleTimeString();
	fragment.append(
		element(
			"p",
			`Updated at ${localTime(report.generatedAt)} · Verification ends at ${localTime(expiry)}`,
		),
	);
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
		fragment.append(panel);
	}
	return fragment;
}

export function mountOwnerPanel(container: HTMLElement, denied: () => void) {
	const listeners = new AbortController();
	const ownerId = account?.id;
	let active: AbortController | undefined;
	let expires = 0;
	let poll = 0;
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
		container.replaceChildren();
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

	function verification(challenge: string) {
		// Only the locally generated identifier is displayed in an operator command.
		if (
			typeof challenge !== "string" ||
			!/^[A-Za-z0-9_-]{8,128}$/.test(challenge)
		)
			throw new Error("Invalid challenge.");
		const panel = element("section", "");
		panel.className = "panel";
		const form = element("form", "");
		form.autocomplete = "off";
		const label = element("label", "Authorization code");
		label.className = "field";
		const input = element("input", "");
		input.type = "password";
		input.required = true;
		input.maxLength = 200;
		input.autocomplete = "off";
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
			const code = input.value.trim();
			input.value = "";
			error.textContent = "Checking code…";
			try {
				const response = await fetch("/api/account/owner/verify", {
					method: "POST",
					credentials: "same-origin",
					cache: "no-store",
					redirect: "error",
					headers: { ...accountHeaders(), "Content-Type": "application/json" },
					body: JSON.stringify({ challenge, code }),
					signal: request.signal,
				});
				if (!current(request)) return;
				checkAccountResponse(response);
				if (response.status === 404) return denied();
				if (response.ok) return void refresh();
				if (response.status === 429)
					return showRetry(
						"Too many attempts. Wait before checking access again.",
					);
				if (response.status === 403 || response.status === 428)
					return showRetry(
						"Authorization failed or expired. Check access again to request a new code.",
					);
				throw new Error("Verification unavailable");
			} catch {
				if (current(request))
					showRetry("Verification is unavailable. Check access again.");
			}
		};
		panel.append(
			element("h2", "Verify owner access"),
			element(
				"p",
				"From the VODLoot project folder on your Mac, run this command. Approve the request, then enter the code it prints.",
			),
			element("code", `npm run owner -- authorize ${challenge}`),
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
			if (response.status === 428) {
				stopReportMotion();
				container.replaceChildren(verification(body.challenge));
				return;
			}
			const { report, expiresAt } = body;
			// Derive the lifetime from server time so a slow client clock cannot extend a grant.
			const remaining = Math.min(
				expiresAt - report.generatedAt,
				expiresAt - Date.now(),
				300000,
			);
			if (!Number.isFinite(remaining) || remaining <= 0)
				return showRetry("Owner verification expired.");
			// Keep periodic report refreshes still.
			const opening = !container.querySelector("dl");
			stopReportMotion();
			container.replaceChildren(reportView(report, expiresAt));
			if (opening) stopReveals = reveal(container, ".panel");
			expires = window.setTimeout(
				() => showRetry("Owner verification expired."),
				remaining,
			);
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
