import {
	account,
	accountHeaders,
	checkAccountResponse,
} from "./account-client.ts";

type Tester = {
	email: string;
	status: "pending" | "active" | "expired";
	expiresAt: number | null;
	ref: string;
};
type Roster = { ready: boolean; testers: Tester[] };
type Result = { ok: boolean; link?: string; code?: string; expiresAt?: number };
const actions = {
	replace: [
		"Replace link",
		"Confirm replacement",
		"The old invitation will stop working. Copy the new link and send it privately.",
	],
	cancel: [
		"Cancel invite",
		"Confirm cancellation",
		"This invitation will no longer open a tester account.",
	],
	revoke: [
		"Revoke access",
		"Confirm revocation",
		"Free Pro and installer downloads will end. An offline license can last up to 24 hours. Projects stay on the device.",
	],
	recover: [
		"Reset password",
		"Create reset code",
		"Verify the request with the tester at this address first. The new code replaces any earlier reset code.",
	],
} as const;
type Action = keyof typeof actions;

function node<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	text = "",
	cls = "",
) {
	const el = document.createElement(tag);
	el.textContent = text;
	el.className = cls;
	return el;
}
function button(text: string, click: () => void, style = "") {
	const el = node("button", text, `btn ${style}`);
	el.type = "button";
	el.onclick = click;
	return el;
}
function field(name: string, type: string) {
	const label = node("label", name, "field");
	const input = node("input");
	input.type = type;
	input.autocomplete = "off";
	input.spellcheck = false;
	input.autocapitalize = "none";
	label.append(input);
	return { label, input };
}
const stamp = (value: number) =>
	new Date(value).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});

export function mountTesters(
	before: HTMLElement,
	lock: () => void,
	denied: () => void,
	refreshReport: () => Promise<void>,
) {
	const controller = new AbortController();
	const { signal } = controller;
	const id = account?.id;
	const panel = node("section", "", "panel owner-testers");
	const heading = node("h2", "Tester access");
	heading.id = "tester-access-title";
	panel.setAttribute("aria-labelledby", heading.id);
	const header = node("div", "", "ot-header");
	const refresh = button("Refresh list", () => void load(), "plain");
	header.append(heading, refresh);
	const form = node("form", "", "ot-create");
	const email = field("Tester email", "email");
	email.input.required = true;
	email.input.maxLength = 254;
	email.input.placeholder = "name@example.com";
	const create = node("button", "Create link", "btn primary");
	create.type = "submit";
	form.append(email.label, create);
	const warning = node("p");
	const result = node("div", "", "ot-result");
	const error = node("p");
	error.setAttribute("role", "alert");
	const status = node("p");
	status.setAttribute("role", "status");
	const tools = node("div", "", "ot-tools");
	const counts = node("p");
	const search = field("", "search");
	search.input.placeholder = "Search testers";
	search.input.setAttribute("aria-label", "Search testers");
	tools.append(counts, search.label);
	const list = node("ul", "", "ot-list");
	const empty = node("p");
	panel.append(
		header,
		node(
			"p",
			"Each link works once for the invited email and expires in 24 hours. Testers keep free Pro until you revoke it.",
		),
		form,
		warning,
		result,
		status,
		error,
		tools,
		list,
		empty,
	);
	before.before(panel);
	let roster: Roster = { ready: false, testers: [] };
	let busy = false;
	let confirming: { row: Tester; action: Action } | undefined;
	const current = () =>
		!signal.aborted &&
		!document.hidden &&
		panel.isConnected &&
		location.hash === "#owner" &&
		account?.owner === true &&
		id === account.id;

	// Status text is local. Never put a server response, link or reset code in a log or notification.
	async function request<T>(body?: object): Promise<T | undefined> {
		const response = await fetch("/api/account/owner/testers", {
			method: body ? "POST" : "GET",
			mode: "same-origin",
			referrerPolicy: "same-origin",
			credentials: "same-origin",
			cache: "no-store",
			redirect: "error",
			headers: {
				...accountHeaders(),
				...(body ? { "Content-Type": "application/json" } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
			signal,
		});
		if (!current()) return;
		checkAccountResponse(response);
		if (!current()) return;
		if (response.status === 428) {
			lock();
			return;
		}
		if ([401, 403, 404, 412].includes(response.status)) {
			denied();
			return;
		}
		if (!response.ok) {
			error.textContent =
				response.status === 409
					? "The invitation or account already exists or changed. Check the latest list before trying again."
					: response.status === 429
						? "Too many requests. Wait a few minutes and refresh the list."
						: response.status === 400
							? "Check the email address and try again."
							: "Tester access is unavailable. Check service health and refresh the list.";
			return;
		}
		return response.json();
	}

	function clearResult() {
		const secret = result.querySelector("input");
		if (secret) secret.value = "";
		result.replaceChildren();
	}
	function showResult(address: string, data: Result) {
		const invite = !!data.link;
		const value = field(invite ? "Invitation link" : "Reset code", "text");
		value.input.readOnly = true;
		value.input.value = data.link ?? data.code ?? "";
		value.input.onclick = () => value.input.select();
		const copy = button(
			invite ? "Copy link" : "Copy code",
			async () => {
				if (!current() || !value.input.isConnected) return;
				try {
					await navigator.clipboard.writeText(value.input.value);
					if (current() && value.input.isConnected)
						status.textContent = invite ? "Link copied." : "Code copied.";
				} catch {
					if (!current() || !value.input.isConnected) return;
					value.input.focus();
					value.input.select();
					status.textContent =
						"Copy the selected text with your keyboard or device menu.";
				}
			},
			"primary",
		);
		const done = button("Done", () => {
			clearResult();
			status.textContent = "";
			email.input.focus();
		});
		const expiry = data.expiresAt ? ` Expires ${stamp(data.expiresAt)}.` : "";
		const note = node("p");
		note.append(
			"Send privately to ",
			node("bdi", address),
			`.${expiry} Copy now. This is shown only once.`,
		);
		result.append(value.label, copy, done, note);
		copy.focus();
	}

	function renderList() {
		const query = search.input.value.trim().toLowerCase();
		const rows = roster.testers.filter((row) =>
			row.email.toLowerCase().includes(query),
		);
		list.replaceChildren();
		empty.textContent = rows.length
			? ""
			: query
				? "No matching testers."
				: "No testers or pending invitations yet.";
		for (const row of rows) {
			const li = node("li");
			const info = node("div", "", "ot-identity");
			const active = row.status === "active";
			const state = active
				? "Active"
				: row.status === "expired"
					? "Expired"
					: "Pending";
			const detail = node("p");
			detail.append(node("strong", state, `ot-${row.status}`));
			if (active) detail.append(" · Free Pro");
			else if (row.expiresAt)
				detail.append(
					` · ${row.status === "pending" ? "Expires " : ""}${stamp(row.expiresAt)}`,
				);
			info.append(node("bdi", row.email), detail);
			const controls = node("div", "", "actions");
			li.append(info, controls);
			for (const key of active
				? (["recover", "revoke"] as const)
				: (["replace", "cancel"] as const)) {
				const [name, confirmation, hint] = actions[key];
				const ends = key === "cancel" || key === "revoke";
				const item = button(
					name,
					() => {
						if (busy) return;
						confirming = { row, action: key };
						renderList();
					},
					ends ? "danger" : "",
				);
				item.disabled = !ends && !roster.ready;
				controls.append(item);
				if (confirming?.row === row && confirming.action === key) {
					const prompt = node("div", "", "ot-confirm");
					const commit = button(
						confirmation,
						() => void change(key, row.email, row.ref),
						ends ? "danger" : "primary",
					);
					const back = button("Back", () => {
						confirming = undefined;
						prompt.remove();
						item.focus();
					});
					prompt.append(node("p", hint), back, commit);
					li.append(prompt);
				}
			}
			list.append(li);
		}
		list.querySelector<HTMLButtonElement>(".ot-confirm button")?.focus();
	}
	search.input.oninput = () => {
		confirming = undefined;
		renderList();
	};
	function setBusy(value: boolean) {
		busy = value;
		refresh.disabled = value;
		create.disabled = value || !roster.ready;
		email.input.readOnly = value;
		list.inert = value;
	}
	async function load(afterChange = false) {
		if (busy || !current()) return;
		if (!afterChange) {
			error.textContent = "";
			status.textContent = "Checking tester access…";
		}
		setBusy(true);
		try {
			const next = await request<Roster>();
			if (!current()) return;
			if (next) {
				roster = next;
				warning.textContent = next.ready
					? ""
					: "Invites and password resets are paused. Check service health and backup status. You can still remove access.";
				counts.textContent = (["active", "pending", "expired"] as const)
					.map(
						(status) =>
							`${next.testers.filter((row) => row.status === status).length} ${status}`,
					)
					.join(" · ");
			} else roster = { ready: false, testers: [] };
		} catch {
			if (!current()) return;
			roster = { ready: false, testers: [] };
			error.textContent =
				"Couldn’t update tester access. Refresh the list before trying again.";
		} finally {
			if (current()) {
				if (!afterChange) status.textContent = "";
				confirming = undefined;
				setBusy(false);
				renderList();
				if (!roster.ready && !roster.testers.length && error.textContent) {
					empty.textContent = "";
					counts.textContent = "List unavailable";
				}
			}
		}
	}
	async function change(
		action: Action | "create",
		address: string,
		ref?: string,
	) {
		if (busy || !current()) return;
		setBusy(true);
		clearResult();
		error.textContent = "";
		status.textContent = "Updating tester access…";
		try {
			const data = await request<Result>({ action, email: address, ref });
			if (!current()) return;
			status.textContent = "";
			if (data?.ok) {
				if (action === "create") {
					email.input.value = "";
					search.input.value = "";
				}
				if (data.code || data.link) showResult(address, data);
				else
					status.textContent =
						action === "revoke"
							? "Tester access revoked."
							: "Invitation canceled.";
				void refreshReport();
			}
		} catch {
			if (!current()) return;
			status.textContent = "";
			error.textContent =
				"The change could not be confirmed. Check the list before trying again.";
		}
		busy = false;
		if (current()) await load(true);
	}
	form.onsubmit = (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (!create.disabled)
			void change("create", email.input.value.trim().toLowerCase());
	};
	void load();
	return {
		panel,
		selectEmail(address: string) {
			if (signal.aborted || email.input.disabled) return;
			clearResult();
			email.input.value = address;
			panel.scrollIntoView({ block: "start" });
			email.input.focus({ preventScroll: true });
		},
		destroy() {
			controller.abort();
			clearResult();
			panel.remove();
		},
	};
}
