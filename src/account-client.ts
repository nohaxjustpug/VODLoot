import type { Publication } from "./intel-model.ts";
import type { RecordV1 } from "./store.ts";

interface Account {
	id: string;
	email: string;
	owner?: boolean;
}
interface Usage {
	plan: "trial" | "starter" | "pro";
	tester: boolean;
	projects: number;
	maxProjects: number;
	bytes: number;
	maxBytes: number;
	usedSeconds: number;
	maxSeconds: number;
	maxRecordingMinutes: number;
}
interface Session {
	account: Account | null;
	usage: Usage | null;
}
interface Entry {
	record: RecordV1;
	revision: number;
}

export let licensing = false;
export let activation = false;
type Release = { name: string; bytes: number; sha256: string };
export let installer: Release | undefined;
export let macInstaller: Release | undefined;
function releaseInfo(release?: Release) {
	return licensing &&
		release &&
		typeof release.name === "string" &&
		/^VODLoot-\d+\.\d+\.\d+-(?:x64\.exe|arm64\.dmg)$/.test(release.name) &&
		Number.isSafeInteger(release.bytes) &&
		release.bytes > 0 &&
		release.bytes <= 512 * 1024 ** 2 &&
		typeof release.sha256 === "string" &&
		/^[a-f0-9]{64}$/.test(release.sha256)
		? release
		: undefined;
}
export function accountAction<T>(
	path: "devices" | "activation" | "feedback",
	input?: object,
) {
	return json<T>(`/api/account/${path}`, input ? "POST" : "GET", input, true);
}
export let billingEnabled = false;
export let portableAudio = false;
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

async function requestJson(
	path: string,
	method = "GET",
	body?: unknown,
	protectedRoute = false,
	signal?: AbortSignal,
): Promise<Response> {
	const headers: Record<string, string> = protectedRoute
		? accountHeaders()
		: {};
	if (body !== undefined) headers["Content-Type"] = "application/json";
	const response = await fetch(path, {
		method,
		signal,
		headers,
		// Preserve Origin on API writes even when the page suppresses referrers.
		mode: "same-origin",
		referrerPolicy: "same-origin",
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
	if (!response.ok) {
		const result = await response.json();
		if (
			protectedRoute &&
			method !== "GET" &&
			path.startsWith("/api/account/projects/") &&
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
	return response;
}

async function json<T>(
	path: string,
	method = "GET",
	body?: unknown,
	protectedRoute = false,
	signal?: AbortSignal,
): Promise<T> {
	const response = await requestJson(
		path,
		method,
		body,
		protectedRoute,
		signal,
	);
	return response.json();
}

export async function startWorkspace() {
	const mode = await json<{
		privateAccounts: boolean;
		portableAudio?: boolean;
		billing?: boolean;
		licensing?: boolean;
		activation?: boolean;
		installer?: typeof installer;
		macInstaller?: Release;
	}>("/api/workspace-mode");
	if (typeof mode.privateAccounts !== "boolean")
		throw new Error("The workspace mode is unavailable.");
	privateAccounts = mode.privateAccounts;
	licensing = privateAccounts && mode.licensing === true;
	activation = privateAccounts && mode.activation === true;
	installer = releaseInfo(mode.installer);
	const secondary = releaseInfo(mode.macInstaller);
	macInstaller =
		installer?.name.endsWith(".exe") && secondary?.name.endsWith(".dmg")
			? secondary
			: undefined;
	billingEnabled = privateAccounts && mode.billing === true;
	portableAudio = mode.portableAudio === true;
	if (!privateAccounts) return;
	const session = await json<Session>("/api/account/session");
	account = session.account;
	usage = session.usage;
	if (account && !licensing) {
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
	if (
		next.account?.id !== expected ||
		next.account?.owner !== account?.owner ||
		(!activation && next.usage?.tester !== usage?.tester)
	)
		return resetWorkspace();
	usage = next.usage;
	window.dispatchEvent(new Event("firstcut-usage"));
}

export async function authenticate(
	action: "register" | "login" | "recover",
	email: string,
	password: string,
	code?: string,
	continueLink = false,
) {
	const session = await json<Session>(`/api/account/${action}`, "POST", {
		email,
		password,
		code,
	});
	changes?.postMessage("changed");
	// Only the signed-out licensing page can continue in place. The handoff
	// survives this sign-in without writing its code to browser storage.
	if (
		continueLink &&
		action === "login" &&
		licensing &&
		!activation &&
		!account &&
		!resetting &&
		session.account
	) {
		account = session.account;
		usage = session.usage;
		return true;
	}
	if (action !== "recover") resetWorkspace();
	return false;
}
function leaveAccount() {
	history.replaceState(null, "", location.pathname + location.search);
	changes?.postMessage("changed");
	resetWorkspace();
}

export async function logout() {
	await json("/api/account/logout", "POST", {}, true);
	leaveAccount();
}

export async function exportWorkspace() {
	const owner = account?.id;
	const response = await requestJson(
		"/api/account/export",
		"GET",
		undefined,
		true,
	);
	const file = await response.blob();
	if (!owner || owner !== account?.id || resetting)
		throw new Error("The workspace session changed.");
	return file;
}

export async function deleteAccount(password: string, confirmation: string) {
	await json("/api/account/delete", "POST", { password, confirmation }, true);
	leaveAccount();
}

export interface RecordingJob {
	id: string;
	name: string;
	state:
		| "queued"
		| "running"
		| "succeeded"
		| "canceled"
		| "failed"
		| "interrupted";
	stage: "queued" | "decoding" | "transcribing" | "finalizing" | "done";
	percent: number | null;
	position: number | null;
	waitSeconds: number | null;
	created: number;
	updated: number;
	error: string | null;
}

export function recordingQueue() {
	return json<{ jobs: RecordingJob[]; desktopReady?: boolean }>(
		"/api/transcribe/queue",
		"GET",
		undefined,
		true,
		AbortSignal.timeout(15000),
	);
}

export function cancelRecording(id: string) {
	return json<{ ok: true }>(
		`/api/transcribe/queue?job=${encodeURIComponent(id)}`,
		"DELETE",
		undefined,
		true,
		AbortSignal.timeout(15000),
	);
}

export async function loadRecordingProject(
	jobId: string,
	expectedOwner: string,
) {
	if (entries.has(jobId)) return;
	const entry = await json<Entry>(
		`/api/account/projects/${encodeURIComponent(jobId)}`,
		"GET",
		undefined,
		true,
		AbortSignal.timeout(15000),
	);
	if (resetting || account?.id !== expectedOwner)
		throw new Error("The workspace session changed.");
	if (
		!Number.isSafeInteger(entry?.revision) ||
		entry.revision < 1 ||
		entry.record?.version !== 1 ||
		entry.record.project?.id !== jobId
	)
		throw new Error(
			"Could not confirm the saved recording. Reload Radar to check your projects.",
		);
	// A queue refresh must never replace a copy already being edited.
	if (!entries.has(jobId)) entries.set(jobId, entry);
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

export function recentRecordingJobs() {
	return json<{
		jobs: {
			id: string;
			state: RecordingJob["state"];
			seconds: number;
			updated: number;
		}[];
	}>("/api/account/recording-jobs", "GET", undefined, true);
}

export type BillingAction =
	| "checkout"
	| "expire"
	| "decline"
	| "cancel"
	| "resume"
	| "refund"
	| "refresh";
export interface Subscription {
	mode: "local" | "stripe-test";
	plan: "trial" | "starter" | "pro";
	tier?: "starter" | "pro";
	tester?: boolean;
	proAvailable?: boolean;
	status:
		| "trial"
		| "active"
		| "canceling"
		| "expired"
		| "refunded"
		| "pending"
		| "past_due"
		| "canceled";
	endsAt: number | null;
	revision: number;
	url?: string;
}
export async function subscription(change?: {
	action: BillingAction;
	tier?: "starter" | "pro";
	revision: number;
}) {
	const owner = account?.id;
	if (!billingEnabled || !owner) throw new Error("Billing is unavailable.");
	const result = await json<Subscription>(
		"/api/account/billing",
		change ? "POST" : "GET",
		change,
		true,
		AbortSignal.timeout(30000),
	);
	if (
		resetting ||
		owner !== account?.id ||
		!["local", "stripe-test"].includes(result?.mode) ||
		!["trial", "starter", "pro"].includes(result.plan) ||
		!Number.isSafeInteger(result.revision) ||
		(result.endsAt !== null &&
			!Number.isFinite(new Date(result.endsAt).getTime()))
	)
		throw new Error("Refresh to check your subscription.");
	return result;
}

async function publications(method: string, item?: Publication) {
	const id = account?.id;
	const result = await json<Publication[]>(
		"/api/account/intel",
		method,
		item,
		true,
		AbortSignal.timeout(15000),
	);
	if (!id || id !== account?.id || resetting || !Array.isArray(result))
		throw Error("Reopen Intel to check your workspace.");
	return result;
}
export const listPublications = () => publications("GET");
export const savePublication = (item: Publication) => publications("PUT", item);
export const removePublication = (item: Publication) =>
	publications("DELETE", item);
