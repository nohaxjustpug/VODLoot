import "./owner-inbox.css";
import {
	account,
	accountHeaders,
	checkAccountResponse,
} from "./account-client.ts";

const reviews = {
	new: "New",
	approved: "Approved",
	waitlist: "Waitlist",
	declined: "Declined",
	"do-not-contact": "Do not contact",
} as const;
const programs = { testers: "Tester", affiliates: "Affiliate" } as const;
type RequestRow = {
	id: string;
	version: number;
	program: keyof typeof programs;
	email: string;
	createdAt: number;
	focus: string;
	platform: string;
	system: string;
	consent: boolean;
	review: keyof typeof reviews;
	sentAt: number | null;
	followedUp: boolean;
	notes: string;
	access?: "active" | "pending" | "expired" | null;
	delivery?: "sending" | "sent" | "failed" | "unknown" | null;
};
type Inbox = {
	requests: RequestRow[];
	lastReceived: number | null;
	emailEnabled: boolean;
	emailReady?: boolean;
};
const pageSize = 8;

function node<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	text = "",
	cls = "",
) {
	const element = document.createElement(tag);
	element.textContent = text;
	element.className = cls;
	return element;
}
function button(text: string, click: () => void, style = "") {
	const element = node("button", text, `btn ${style}`);
	element.type = "button";
	element.onclick = click;
	return element;
}
function select(entries: Record<string, string>) {
	const control = node("select");
	for (const [key, text] of Object.entries(entries))
		control.add(new Option(text, key));
	control.autocomplete = "off";
	return control;
}
function field(name: string, input: HTMLElement, check = false) {
	const label = node("label", "", check ? "check" : "field");
	if (check) label.append(input, name);
	else label.append(name, input);
	return label;
}
function checkbox(value: boolean) {
	const control = node("input");
	control.type = "checkbox";
	control.autocomplete = "off";
	control.checked = value;
	return control;
}
function stamp(value: number) {
	return new Date(value).toLocaleDateString(undefined, {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}
function localDay(time: number) {
	const date = new Date(time);
	return new Date(time - date.getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 10);
}
function systemName(row: RequestRow) {
	if (row.platform === "windows")
		return row.system === "11-x64" ? "Windows 11 x64" : "Windows";
	if (row.platform === "mac")
		return row.system === "apple-silicon" ? "Mac · Apple silicon" : "Mac";
	return "";
}

function deliveryStatus(row?: RequestRow) {
	switch (row?.delivery) {
		case "sent":
			if (row.sentAt !== null)
				return `Invite accepted for sending to ${row.email}.`;
			break;
		case "sending":
			return "Sending the invitation. Refresh to check its status.";
		case "failed":
			return "Invitation email failed. Check tester access before trying again.";
	}
	return "Email status unknown. Check the sending service before replacing the link.";
}

export function mountInbox(
	before: HTMLElement,
	lock: () => void,
	denied: () => void,
	invite: (email: string) => void,
) {
	const controller = new AbortController();
	const { signal } = controller;
	const owner = account?.id;
	const panel = node("section", "", "panel owner-inbox");
	const current = () =>
		!signal.aborted &&
		!document.hidden &&
		panel.isConnected &&
		location.hash === "#owner" &&
		account?.owner === true &&
		owner === account.id;
	const header = node("div", "", "oi-header");
	const title = node("h2", "Form requests");
	title.id = "owner-requests-title";
	panel.setAttribute("aria-labelledby", title.id);
	const refresh = button("Refresh", () => void update(), "plain");
	header.append(title, refresh);
	const summary = node("p");
	const filters = node("div", "", "oi-filters");
	const search = node("input");
	search.type = "search";
	search.placeholder = "Search by email";
	search.autocomplete = "off";
	search.spellcheck = false;
	search.autocapitalize = "none";
	const program = select({
		"": "All programs",
		testers: "Testers",
		affiliates: "Affiliates",
	});
	const review = select({ "": "All statuses", ...reviews });
	filters.append(
		field("Email", search),
		field("Program", program),
		field("Review status", review),
	);
	const status = node("p");
	status.setAttribute("role", "status");
	const error = node("p");
	error.setAttribute("role", "alert");
	const list = node("ul", "", "oi-list");
	const pager = node("div", "", "oi-pager");
	panel.append(header, summary, filters, status, error, list, pager);
	before.before(panel);

	let rows: RequestRow[] = [];
	let emailEnabled = false;
	let emailReady = false;
	const refreshNeeded = new Set<string>();
	let page = 0;
	let expanded: string | undefined;
	let busy = false;
	let dirty = false;
	const filter = () => {
		if (busy || dirty) return;
		status.textContent = "";
		expanded = undefined;
		page = 0;
		render();
	};
	search.oninput = filter;
	program.onchange = review.onchange = filter;

	// Preserve the draft while paging, filtering, or refreshing could replace its row.
	function syncControls() {
		refresh.disabled = busy || dirty;
		filters.inert = pager.inert = busy || dirty;
		list.inert = busy;
		for (const item of list.querySelectorAll<HTMLButtonElement>(".oi-row"))
			item.disabled = dirty;
	}
	function editor(row: RequestRow) {
		const form = node("form", "", "oi-editor");
		form.autocomplete = "off";
		const tester = row.program === "testers";
		const details = node("p", "", "oi-details");
		const consent = row.consent === true;
		const contact = node(
			"strong",
			consent ? "Email consent given" : "No confirmed consent",
			consent ? "" : "oi-stop",
		);
		const info = [
			`Submitted ${new Date(row.createdAt).toLocaleString()}`,
			row.focus,
			tester && row.access ? `Tester access ${row.access}` : "",
		].filter(Boolean);
		details.append(contact, info.length ? ` · ${info.join(" · ")}` : "");
		const state = select(reviews);
		state.value = row.review;
		const held = row.review === "declined" || row.review === "do-not-contact";
		const awaiting = row.delivery === "sending" || row.delivery === "unknown";
		const canEmail =
			emailEnabled &&
			tester &&
			consent &&
			!held &&
			!row.access &&
			row.sentAt === null &&
			(!row.delivery || row.delivery === "failed");
		for (const option of state.options)
			if (option.value === "approved")
				option.disabled = !consent || (held && tester && emailEnabled);
		const sent = checkbox(row.sentAt !== null);
		const sentDate = node("input");
		sentDate.type = "date";
		sentDate.max = localDay(Date.now());
		const originalDate = row.sentAt === null ? "" : localDay(row.sentAt);
		sentDate.value = originalDate;
		sent.onchange = () => {
			if (sent.checked && !sentDate.value) sentDate.value = sentDate.max;
		};
		const followed = checkbox(row.followedUp);
		const flags = node("div", "", "oi-flags");
		flags.append(
			field(tester ? "Link sent" : "Email sent", sent, true),
			field("Followed up", followed, true),
		);
		const fields = node("div", "", "oi-fields");
		fields.append(field("Review", state), flags, field("Date sent", sentDate));
		const notes = node("textarea");
		notes.rows = 2;
		notes.maxLength = 1000;
		notes.value = row.notes;
		notes.autocomplete = "off";
		notes.spellcheck = false;
		const actions = node("div", "", "oi-actions");
		const save = node("button", "Save changes", "btn primary");
		save.type = "submit";
		// Only explicit activation can request an email. Saving a note or hitting
		// Enter in a field must never send an invitation.
		const send = button(
			"Email invite",
			() => {
				if (
					send.hidden ||
					send.disabled ||
					!canEmail ||
					refreshNeeded.has(row.id) ||
					!form.reportValidity()
				)
					return;
				submit(true);
			},
			"primary",
		);
		send.setAttribute("aria-describedby", "oi-invite-guide");
		const discard = button("Discard changes", () => {
			if (busy || !current()) return;
			dirty = false;
			render(row.id);
		});
		const access = button(
			"Open tester access",
			() => {
				if (
					current() &&
					!busy &&
					!dirty &&
					tester &&
					consent &&
					row.review === "approved"
				)
					invite(row.email);
			},
			"primary",
		);
		const guide = node("p");
		guide.id = "oi-invite-guide";
		guide.setAttribute("aria-live", "polite");
		const remove = button(
			"Remove request",
			() => {
				prompt.hidden = false;
				remove.hidden = true;
				back.focus();
			},
			"plain",
		);
		const prompt = node("div", "", "oi-confirm");
		prompt.hidden = true;
		const back = button("Cancel", () => {
			prompt.hidden = true;
			remove.hidden = false;
			remove.focus();
		});
		const confirm = button(
			"Confirm removal",
			() => void update(row, { remove: true }),
			"danger",
		);
		prompt.append(
			node(
				"p",
				"Remove this request and your notes from the dashboard? This leaves Netlify records, invitations and accounts unchanged.",
			),
			back,
			confirm,
		);
		const localError = node("p");
		localError.setAttribute("role", "alert");
		localError.tabIndex = -1;
		actions.append(send, save, discard, access, remove);
		form.append(
			details,
			fields,
			field("Private notes", notes),
			guide,
			localError,
			actions,
			prompt,
		);

		function syncEditor() {
			// Disabling the list can blur a notes field and fire one last change.
			if (busy) return;
			const blocked =
				!consent ||
				state.value === "do-not-contact" ||
				state.value === "declined";
			sent.disabled =
				blocked || canEmail || awaiting || row.delivery === "sent";
			followed.disabled = blocked || canEmail || awaiting;
			if (blocked) {
				sent.checked = row.sentAt !== null;
				sentDate.value = originalDate;
				followed.checked = row.followedUp;
			}
			sentDate.disabled = sent.disabled || !sent.checked;
			sentDate.required = !sentDate.disabled;
			dirty =
				state.value !== row.review ||
				notes.value !== row.notes ||
				(!blocked &&
					(followed.checked !== row.followedUp ||
						sent.checked !== (row.sentAt !== null) ||
						(sent.checked && sentDate.value !== originalDate)));
			if (dirty) status.textContent = "";
			const approving =
				canEmail && row.review !== "approved" && state.value === "approved";
			const ready = canEmail && row.review === "approved" && !dirty;
			save.hidden = save.disabled = !dirty || approving;
			send.hidden = !approving && !ready;
			send.disabled = send.hidden || !emailReady || refreshNeeded.has(row.id);
			send.textContent = refreshNeeded.has(row.id)
				? "Refresh required"
				: approving
					? "Approve & email invite"
					: "Email invite";
			discard.hidden = !dirty;
			remove.hidden = dirty || awaiting;
			prompt.hidden = true;
			access.hidden =
				dirty || awaiting || !tester || !consent || row.review !== "approved";
			access.classList.toggle("primary", send.hidden);
			state.disabled = notes.disabled = row.delivery === "sending";
			guide.className = send.hidden ? "" : "oi-invite-guide";
			guide.classList.toggle(
				"oi-warning",
				row.delivery === "unknown" ||
					row.delivery === "failed" ||
					refreshNeeded.has(row.id),
			);
			if (blocked) {
				guide.textContent =
					"Contact tracking is paused. Existing dates and tester access stay unchanged.";
			} else if (!tester) {
				guide.textContent =
					"Affiliate interest only. Saving won’t enroll or email anyone.";
			} else if (awaiting) {
				guide.textContent = deliveryStatus(row);
			} else if (refreshNeeded.has(row.id)) {
				guide.textContent =
					"Discard any edits and refresh the requests to check the last attempt.";
			} else if (!send.hidden && !emailReady) {
				guide.textContent =
					"Invitations are paused. Refresh once tester access is available.";
			} else if (!send.hidden) {
				guide.textContent = `${row.delivery === "failed" ? "The last email failed. " : ""}Email ${row.email} a one-time link and setup instructions from support@vodloot.com. The link expires in 24 hours.`;
			} else if (row.delivery === "sent") {
				guide.textContent =
					"The email service accepted the invitation. Saving edits won’t send another email.";
			} else if (row.delivery === "failed") {
				guide.textContent = deliveryStatus(row);
			} else if (row.access) {
				guide.textContent =
					"Check the existing invitation or account in Tester access. Saving changes won’t email this tester.";
			} else if (state.value !== "approved") {
				guide.textContent =
					held && emailEnabled
						? "To reconsider, save as Waitlist first."
						: "Choose Approved to review the invitation options.";
			} else if (dirty) {
				guide.textContent =
					"Save your changes to open tester access. Saving won’t send an email.";
			} else {
				guide.textContent =
					"Create or manage the invitation in Tester access. Mark the link sent after you email it.";
			}
			syncControls();
		}
		form.oninput = form.onchange = syncEditor;
		syncEditor();
		form.onsubmit = (event) => {
			event.preventDefault();
			event.stopPropagation();
			if (dirty && !save.disabled) submit(false);
		};
		function submit(emailInvite: boolean) {
			if (busy || !current() || row.delivery === "sending") return;
			const sentAt = sent.disabled
				? row.sentAt
				: !sent.checked
					? null
					: sentDate.value === originalDate
						? row.sentAt
						: new Date(`${sentDate.value}T00:00:00`).getTime();
			void update(row, {
				review: state.value,
				sentAt,
				followedUp: followed.disabled ? row.followedUp : followed.checked,
				notes: notes.value,
				...(emailInvite ? { invite: true as const } : {}),
			});
		}
		return form;
	}

	function render(focusId?: string) {
		list.replaceChildren();
		pager.replaceChildren();
		const term = search.value.trim().toLowerCase();
		const filtered = rows.filter(
			(row) =>
				(!program.value || program.value === row.program) &&
				(!review.value || review.value === row.review) &&
				row.email.toLowerCase().includes(term),
		);
		page = Math.min(
			page,
			Math.max(0, Math.ceil(filtered.length / pageSize) - 1),
		);
		const start = page * pageSize;
		let target: HTMLButtonElement | undefined;
		if (!filtered.length)
			list.append(
				node(
					"li",
					rows.length
						? "No requests match these filters."
						: "No form requests yet.",
					"oi-empty",
				),
			);
		for (const row of filtered.slice(start, start + pageSize)) {
			const item = node("li");
			const open = row.id === expanded;
			const toggle = button("", () => {
				if (busy || dirty || !current()) return;
				expanded = open ? undefined : row.id;
				render(row.id);
			});
			toggle.className = "oi-row";
			toggle.setAttribute("aria-expanded", String(open));
			const identity = node("span", "", "oi-identity");
			const info = [
				programs[row.program],
				row.program === "testers" ? systemName(row) : row.focus,
				row.delivery === "failed" && "Email failed",
				row.delivery === "unknown" && "Email unconfirmed",
				row.delivery === "sending" && "Sending invite…",
				row.sentAt === null ? "" : `Sent ${stamp(row.sentAt)}`,
				row.followedUp ? "Followed up" : "",
				row.consent ? "" : "Consent missing",
			]
				.filter(Boolean)
				.join(" · ");
			identity.append(node("bdi", row.email), node("span", info));
			const date = node("time", stamp(row.createdAt));
			date.dateTime = new Date(row.createdAt).toISOString();
			date.title = `Submitted ${new Date(row.createdAt).toLocaleString()}`;
			const badge = node("strong", reviews[row.review], `oi-${row.review}`);
			toggle.append(identity, date, badge);
			item.append(toggle);
			if (open) item.append(editor(row));
			list.append(item);
			if (focusId === row.id) target = toggle;
		}
		if (filtered.length > pageSize) {
			const move = (delta: number) => {
				page += delta;
				expanded = undefined;
				render();
				list.querySelector("button")?.focus();
			};
			const previous = button("Previous", () => move(-1));
			const next = button("Next", () => move(1));
			previous.disabled = page === 0;
			next.disabled = start + pageSize >= filtered.length;
			pager.append(
				previous,
				node(
					"p",
					`${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length}`,
				),
				next,
			);
		}
		syncControls();
		if (focusId)
			(target ?? list.querySelector("button") ?? search).focus({
				preventScroll: true,
			});
	}

	async function update(
		row?: RequestRow,
		changes?:
			| { remove: true }
			| {
					review: string;
					sentAt: number | null;
					followedUp: boolean;
					notes: string;
					invite?: true;
			  },
	) {
		if (!current() || busy) return;
		const body = row
			? { id: row.id, version: row.version, ...changes }
			: undefined;
		const removing = changes && "remove" in changes;
		const emailing = changes && "invite" in changes && changes.invite;
		const message = list.querySelector<HTMLElement>('[role="alert"]') ?? error;
		error.textContent = message.textContent = "";
		status.classList.remove("oi-warning");
		status.textContent = emailing
			? "Sending invitation…"
			: row
				? "Saving…"
				: "Checking requests…";
		const send = emailing
			? list.querySelector<HTMLButtonElement>(
					'[aria-describedby="oi-invite-guide"]',
				)
			: null;
		if (row && send) {
			refreshNeeded.add(row.id);
			send.disabled = true;
			send.textContent = "Sending…";
		}
		busy = true;
		syncControls();
		try {
			const response = await fetch("/api/account/owner/requests", {
				method: body ? "POST" : "GET",
				mode: "same-origin",
				credentials: "same-origin",
				cache: "no-store",
				redirect: "error",
				referrerPolicy: "same-origin",
				signal,
				headers: {
					...accountHeaders(),
					...(body ? { "Content-Type": "application/json" } : {}),
				},
				body: body ? JSON.stringify(body) : undefined,
			});
			if (!current()) return;
			checkAccountResponse(response);
			if (!current()) return;
			if (response.status === 428) return lock();
			if ([401, 403, 404, 412].includes(response.status)) return denied();
			if (!response.ok) {
				message.textContent =
					emailing && response.status !== 409
						? "Couldn’t confirm the invitation. Discard any edits and refresh before trying again."
						: response.status === 409
							? "This request changed elsewhere. Discard any edits and refresh to see the latest version."
							: response.status === 429
								? "Too many requests. Wait a few minutes and try again."
								: response.status === 400
									? "Check the review, date and notes before saving again."
									: "Requests are unavailable. Refresh before trying again.";
				return;
			}
			const data: Inbox = await response.json();
			if (!current()) return;
			rows = data.requests.sort((a, b) => b.createdAt - a.createdAt);
			emailEnabled = data.emailEnabled === true;
			emailReady = data.emailReady !== false;
			refreshNeeded.clear();
			const last =
				data.lastReceived === null
					? ""
					: ` · Last received ${new Date(data.lastReceived).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;
			summary.textContent = `${rows.filter((item) => item.review === "new").length} new · ${rows.length} total${last}`;
			dirty = false;
			expanded = row && !removing ? row.id : undefined;
			busy = false;
			render(row?.id);
			if (emailing) {
				const updated = rows.find((item) => item.id === row?.id);
				status.classList.toggle(
					"oi-warning",
					updated?.delivery !== "sending" &&
						!(updated?.delivery === "sent" && updated.sentAt !== null),
				);
				status.textContent = deliveryStatus(updated);
			} else
				status.textContent = row
					? removing
						? "Request removed."
						: "Changes saved."
					: "";
		} catch {
			if (current())
				message.textContent = emailing
					? "Couldn’t confirm the email. Discard any edits and refresh to check before trying again."
					: row
						? "Save could not be confirmed. Refresh before trying again."
						: "Couldn’t load requests. Try refreshing.";
		} finally {
			if (current()) {
				busy = false;
				syncControls();
				if (message.textContent) {
					if (send) send.textContent = "Refresh required";
					status.textContent = "";
					if (message !== error) message.focus();
				}
			}
		}
	}
	void update();
	return {
		destroy() {
			controller.abort();
			rows = [];
			panel.replaceChildren();
			panel.remove();
		},
	};
}
