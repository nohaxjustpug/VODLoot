import "../style.css";
import {
	startAuthentication,
	startRegistration,
} from "@simplewebauthn/browser";
import {
	account,
	startWorkspace,
	authenticate,
	logout,
} from "./account-client.ts";
import { mountOwnerPanel } from "./owner-panel.ts";
import { mountInbox } from "./owner-inbox.ts";
import "./admin.css";

function byId<T extends HTMLElement = HTMLElement>(id: string) {
	return document.getElementById(id) as T;
}
const gate = byId("gate"),
	credentials = byId<HTMLFormElement>("credentials"),
	notice = byId("notice");
const signOut = byId<HTMLButtonElement>("logout"),
	passkey = byId<HTMLButtonElement>("passkey"),
	enroll = byId<HTMLButtonElement>("enroll");
const code = byId<HTMLInputElement>("code"),
	password = byId<HTMLInputElement>("password");
let destroy: (() => void) | undefined;
let busy = false;

async function auth(op: string, input?: unknown) {
	const res = await fetch(`/auth/${op}`, {
		method: input ? "POST" : "GET",
		redirect: "error",
		cache: "no-store",
		credentials: "same-origin",
		mode: "same-origin",
		referrerPolicy: "same-origin",
		headers: input ? { "Content-Type": "application/json" } : {},
		body: input ? JSON.stringify(input) : undefined,
	});
	if (!res.ok) throw Error(String(res.status));
	return res.json();
}
function showLogin(ready: boolean) {
	gate.hidden = ready;
	credentials.hidden = !ready;
	notice.textContent = "";
	if (ready) byId("email").focus();
}
function dashboard() {
	if (!account?.owner) return location.reload();
	history.replaceState(null, "", "/#owner");
	credentials.reset();
	code.value = "";
	byId("entry").hidden = true;
	byId("workspace").hidden = false;
	signOut.hidden = false;
	destroy = mountOwnerPanel(
		byId("owner-panel"),
		() => void leave(),
		mountInbox,
	);
}
async function leave() {
	destroy?.();
	signOut.disabled = true;
	byId("workspace").hidden = true;
	try {
		await logout();
	} catch {
		signOut.disabled = false;
		byId("entry").hidden = false;
		credentials.hidden = gate.hidden = true;
		notice.textContent = "Sign-out couldn’t be confirmed. Try Sign out again.";
	}
}
signOut.onclick = () => void leave();
async function verify(register: boolean) {
	if (busy) return;
	busy = passkey.disabled = enroll.disabled = true;
	notice.textContent = register
		? "Waiting for your new passkey…"
		: "Waiting for your passkey…";
	const setup = code.value.trim();
	code.value = "";
	try {
		const { mode, options } = await auth(
			"options",
			register ? { code: setup } : {},
		);
		if (mode !== (register ? "register" : "authenticate")) throw Error();
		const proof = register
			? await startRegistration({ optionsJSON: options })
			: await startAuthentication({ optionsJSON: options });
		const { registered } = await auth("finish", proof);
		if (registered) {
			byId<HTMLDetailsElement>("setup").open = false;
			notice.textContent = "Passkey saved. Choose Use passkey to sign in.";
		} else showLogin(true);
	} catch (e) {
		notice.textContent =
			e instanceof Error && e.message === "429"
				? "Please wait a minute before trying again."
				: register
					? "Couldn’t save a passkey. Check the setup code or use your existing passkey."
					: "Passkey check cancelled or unavailable. Try again with the passkey you saved.";
	} finally {
		busy = passkey.disabled = enroll.disabled = false;
	}
}
byId<HTMLFormElement>("registration").onsubmit = (e) => {
	e.preventDefault();
	void verify(true);
};
passkey.onclick = () => void verify(false);
credentials.onsubmit = async (e) => {
	e.preventDefault();
	if (busy) return;
	const submit = byId<HTMLButtonElement>("login");
	busy = submit.disabled = true;
	notice.textContent = "Checking account…";
	const secret = password.value;
	password.value = "";
	try {
		if (
			!(await authenticate(
				"login",
				byId<HTMLInputElement>("email").value.trim(),
				secret,
				undefined,
				true,
			))
		)
			throw Error();
		dashboard();
	} catch {
		const valid = await auth("state")
			.then((s) => s.login)
			.catch(() => false);
		showLogin(valid);
		notice.textContent = valid
			? "Sign-in failed. Check the owner email and password, then try again."
			: "Use your passkey again to continue.";
	} finally {
		busy = submit.disabled = false;
	}
};
window.addEventListener("firstcut-session-clear", () => destroy?.());
window.addEventListener("hashchange", () => location.reload());
async function start() {
	history.replaceState(null, "", "/");
	try {
		await startWorkspace();
		if (account?.owner) return dashboard();
		showLogin((await auth("state")).login);
	} catch {
		notice.textContent =
			"Sign-in is unavailable. Reload the page to try again.";
	}
}
void start();
