import type { RecordV1 } from "./store.ts";

interface Account {
	id: string;
	email: string;
}
interface Usage {
	projects: number;
	maxProjects: number;
	bytes: number;
	maxBytes: number;
	usedSeconds: number;
	maxSeconds: number;
}
interface Session {
	account: Account | null;
	usage: Usage | null;
}
interface Entry {
	record: RecordV1;
	revision: number;
}

export let privateAccounts = false;
export let account: Account | null = null;
export let usage: Usage | null = null;
const entries = new Map<string, Entry>();
const revisions = new WeakMap<RecordV1, number>();
let changes: BroadcastChannel | undefined;
let resetting = false;

function resetWorkspace() {
	if (resetting) return;
	resetting = true;
	account = null;
	usage = null;
	entries.clear();
	window.dispatchEvent(new Event("firstcut-session-clear"));
	location.reload();
}

export function accountHeaders(): Record<string, string> {
	if (!privateAccounts) return {};
	if (!account || resetting) throw new Error("Sign in to open this workspace.");
	return { "X-Firstcut-Account": account.id };
}

export function checkAccountResponse(response: Response) {
	if (!privateAccounts || !account) return;
	if (response.status === 401 || response.status === 412) resetWorkspace();
}

async function json<T>(
	path: string,
	method = "GET",
	body?: unknown,
	protectedRoute = false,
): Promise<T> {
	const headers: Record<string, string> = protectedRoute
		? accountHeaders()
		: {};
	if (body !== undefined) headers["Content-Type"] = "application/json";
	const response = await fetch(path, {
		method,
		headers,
		credentials: "same-origin",
		cache: "no-store",
		redirect: "error",
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	if (protectedRoute) checkAccountResponse(response);
	if (!response.headers.get("content-type")?.includes("application/json"))
		throw new Error(
			"The workspace service is unavailable. Restart the local launcher and retry.",
		);
	const result = await response.json();
	if (!response.ok) {
		if (
			protectedRoute &&
			(response.status === 409 || response.status === 404)
		) {
			// A stale revision must never overwrite another tab's saved edit.
			window.dispatchEvent(new Event("firstcut-project-conflict"));
		}
		throw new Error(
			typeof result.error === "string"
				? result.error
				: "The workspace request failed.",
		);
	}
	return result;
}

export async function startWorkspace() {
	const mode = await json<{ privateAccounts: boolean }>("/api/workspace-mode");
	if (typeof mode.privateAccounts !== "boolean")
		throw new Error("The workspace mode is unavailable.");
	privateAccounts = mode.privateAccounts;
	if (!privateAccounts) return;
	const session = await json<Session>("/api/account/session");
	account = session.account;
	usage = session.usage;
	if (account) {
		const { projects } = await json<{ projects: Entry[] }>(
			"/api/account/projects",
			"GET",
			undefined,
			true,
		);
		entries.clear();
		for (const entry of projects) entries.set(entry.record.project.id, entry);
	}
	if (typeof BroadcastChannel !== "undefined") {
		changes = new BroadcastChannel("firstcut-private-session");
		changes.onmessage = resetWorkspace;
	}
	window.addEventListener("pageshow", (event) => {
		if (event.persisted) resetWorkspace();
	});
	window.setInterval(() => {
		if (account && document.visibilityState === "visible")
			void verifySession().catch(() => {});
	}, 60000);
	window.addEventListener("focus", () => void verifySession().catch(() => {}));
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible")
			void verifySession().catch(() => {});
	});
}

export async function verifySession() {
	if (!privateAccounts || resetting) return;
	const expected = account?.id;
	const next = await json<Session>("/api/account/session");
	if (resetting || expected !== account?.id) return;
	if (next.account?.id !== expected) return resetWorkspace();
	usage = next.usage;
	window.dispatchEvent(new Event("firstcut-usage"));
}

export async function authenticate(
	action: "register" | "login" | "recover",
	email: string,
	password: string,
	code?: string,
) {
	await json(`/api/account/${action}`, "POST", { email, password, code });
	changes?.postMessage("changed");
	if (action !== "recover") resetWorkspace();
}
export async function logout() {
	await json("/api/account/logout", "POST", {}, true);
	history.replaceState(null, "", location.pathname + location.search);
	changes?.postMessage("changed");
	resetWorkspace();
}

export function privateIds() {
	return [...entries.keys()];
}
export function readPrivate(id: string) {
	const entry = entries.get(id);
	if (!entry) throw new Error("This project is unavailable in your workspace.");
	const record = structuredClone(entry.record);
	revisions.set(record, entry.revision);
	return record;
}
export async function writePrivate(record: RecordV1) {
	const id = record.project.id;
	const result = await json<{ revision: number }>(
		`/api/account/projects/${id}`,
		"PUT",
		{ record, revision: revisions.get(record) ?? 0 },
		true,
	);
	if (resetting) throw new Error("The workspace session changed.");
	entries.set(id, {
		record: structuredClone(record),
		revision: result.revision,
	});
	revisions.set(record, result.revision);
}
export async function removePrivate(id: string) {
	const entry = entries.get(id);
	if (!entry) throw new Error("This project has been removed.");
	await json(
		`/api/account/projects/${id}`,
		"DELETE",
		{ revision: entry.revision },
		true,
	);
	entries.delete(id);
}
