const get = (id) => document.getElementById(id);
const heading = document.querySelector("h1");
const access = get("access");
const code = get("code");
const submit = get("submit");
const error = get("error");
const picker = get("verify");
const result = get("result");
const link = get("download");
const options = {
	windows: {
		name: "VODLoot-0.2.6-x64.exe",
		label: "Windows",
		system:
			"Windows 11 x64 on Intel or AMD. Your Windows login protects saved projects.",
		warning: "This Windows installer is unsigned.",
		steps: "Open the EXE and follow Setup.",
		remove:
			"To replace an older copy, close VODLoot, open Setup, choose Uninstall and run Setup again. Projects stay on this PC.",
	},
	mac: {
		name: "VODLoot-0.2.6-arm64.dmg",
		label: "Mac",
		system:
			"Apple silicon and macOS 14 or newer. Your Mac login protects saved projects.",
		warning: "Apple has not notarized this build.",
		steps:
			"Open the DMG, drag VODLoot to Applications and eject the disk image. Launch VODLoot from Applications.",
		remove:
			"To uninstall, quit VODLoot and drag the app to Trash. Projects stay on this Mac.",
	},
};
let releases = [];
let expires = 0;
let expiryTimer;
let check = 0;
let active;

async function request(path, body) {
	return fetch(path, {
		method: body ? "POST" : "GET",
		mode: "same-origin",
		// With a document-wide no-referrer policy Firefox and WebKit
		// can send Origin: null on a same-origin POST. Keep the strict
		// server check and restrict this exception to local requests.
		referrerPolicy: "same-origin",
		credentials: "same-origin",
		cache: "no-store",
		redirect: "error",
		headers: body ? { "Content-Type": "application/json" } : {},
		body: body ? JSON.stringify(body) : undefined,
		signal: AbortSignal.timeout(15000),
	});
}

function clearFile() {
	check++;
	picker.value = "";
	result.textContent = "";
	document.querySelector("details").open = false;
}

function choose(id) {
	clearFile();
	const option = options[id];
	active = releases.find((release) => release.name === option.name);
	for (const key of Object.keys(options)) {
		get(key).setAttribute("aria-pressed", String(key === id));
	}
	get("system").textContent =
		`${option.system} Leave at least 4 GiB free after installation.`;
	get("warning").textContent = option.warning;
	// The temporary update path can still serve the previous HTML shell.
	const remove = get("remove");
	get("steps").textContent = remove
		? option.steps
		: `${option.steps} ${option.remove}`;
	if (remove) remove.textContent = option.remove;
	link.href = `/files/${active.name}`;
	link.download = active.name;
	link.querySelector("span").textContent = `Download for ${option.label}`;
	get("meta").textContent =
		"v0.2.6 · 20 backgrounds · " +
		(id === "mac" ? "DMG" : "EXE") +
		" · " +
		Math.round(active.bytes / 1000000) +
		" MB";
	get("digest").textContent = active.sha256;
}

function lock(message = "") {
	clearTimeout(expiryTimer);
	expires = 0;
	releases = [];
	active = undefined;
	link.removeAttribute("href");
	link.removeAttribute("download");
	clearFile();
	get("downloads").hidden = true;
	access.hidden = false;
	error.textContent = message;
}

function expire() {
	if (!expires || Date.now() < expires) return false;
	lock("This download window has ended.");
	return true;
}

function show(session) {
	if (
		!Number.isSafeInteger(session.expires) ||
		!Array.isArray(session.releases)
	)
		throw Error();
	const ids = Object.keys(options).filter((id) =>
		session.releases.some((release) => release.name === options[id].name),
	);
	if (
		!ids.length ||
		ids.length !== session.releases.length ||
		session.releases.some(
			(release) =>
				!Number.isSafeInteger(release.bytes) ||
				release.bytes < 1 ||
				release.bytes > 512 * 1024 * 1024 ||
				typeof release.sha256 !== "string" ||
				!/^[0-9a-f]{64}$/.test(release.sha256),
		)
	)
		throw Error();
	if (session.expires <= Date.now())
		return lock("This download window has ended.");
	expires = session.expires;
	releases = session.releases;
	get("platforms").hidden = ids.length < 2;
	const mac = /mac/i.test(
		navigator.userAgentData?.platform || navigator.platform,
	);
	choose(ids.length === 1 ? ids[0] : mac ? "mac" : "windows");
	get("expires").textContent =
		"Access ends " +
		new Date(expires).toLocaleString(undefined, {
			month: "short",
			day: "numeric",
			hour: "numeric",
			minute: "2-digit",
		});
	error.textContent = "";
	access.hidden = true;
	get("downloads").hidden = false;
	expiryTimer = setInterval(expire, 1000);
}

async function unlock(value) {
	submit.disabled = true;
	submit.textContent = "Checking…";
	error.textContent = "";
	try {
		const response = value
			? await request("/access", { code: value })
			: await request("/session");
		if (response.status === 401)
			return lock(value ? "Check your access code and try again." : "");
		if (response.status === 410) return lock("This download window has ended.");
		if (response.status === 403)
			return lock(
				"Your browser couldn’t verify the site. Open https://download.vodloot.com in a new tab and try again.",
			);
		if (response.status === 429)
			return lock("Too many attempts. Wait a few minutes and try again.");
		if (!response.ok) throw Error();
		show(await response.json());
		if (value) heading.focus();
	} catch {
		lock("Couldn’t check access. Check your connection and try again.");
	} finally {
		get("busy").hidden = true;
		submit.disabled = false;
		submit.textContent = "Continue";
	}
}

function countCharacters() {
	const count = get("count");
	if (count)
		count.textContent = `${code.value.replace(/[\s-]/g, "").length} / 20`;
}
code.addEventListener("input", countCharacters);
function conceal() {
	code.value = "";
	countCharacters();
	code.type = "password";
	get("toggle").textContent = "Show";
}
get("toggle").onclick = () => {
	code.type = code.type === "password" ? "text" : "password";
	get("toggle").textContent = code.type === "password" ? "Show" : "Hide";
};
access.onsubmit = (event) => {
	event.preventDefault();
	const value = code.value.replace(/[\s-]/g, "");
	if (!/^[a-zA-Z0-9]{20}$/.test(value)) {
		error.textContent = "Enter all 20 letters and numbers in your code.";
		code.focus();
		return;
	}
	if (submit.disabled) return;
	conceal();
	unlock(value.toUpperCase());
};

for (const id of Object.keys(options)) {
	get(id).onclick = () => {
		if (
			!expire() &&
			releases.some((release) => release.name === options[id].name)
		)
			choose(id);
	};
}
link.onclick = (event) => {
	if (expire() || !active) event.preventDefault();
};
get("logout").onclick = async () => {
	get("logout").disabled = true;
	link.removeAttribute("href");
	try {
		const response = await request("/logout", {});
		if (!response.ok && ![401, 410].includes(response.status)) throw Error();
		lock();
		code.focus();
	} catch {
		error.textContent =
			"Sign-out couldn’t be confirmed. Try signing out again.";
		if (active) link.href = `/files/${active.name}`;
	} finally {
		get("logout").disabled = false;
	}
};

picker.onchange = async () => {
	const file = picker.files[0];
	if (!file || expire() || !active) return;
	const release = active;
	const current = ++check;
	picker.value = "";
	result.removeAttribute("data-failure");
	result.textContent = "Checking this file…";
	try {
		let match = false;
		if (file.size === release.bytes) {
			const bytes = await crypto.subtle.digest(
				"SHA-256",
				await file.arrayBuffer(),
			);
			match =
				Array.from(new Uint8Array(bytes), (byte) =>
					byte.toString(16).padStart(2, "0"),
				).join("") === release.sha256;
		}
		if (current !== check) return;
		result.toggleAttribute("data-failure", !match);
		result.textContent = match
			? "File matches this release."
			: "File mismatch. Do not open this file.";
	} catch {
		if (current !== check) return;
		result.setAttribute("data-failure", "");
		result.textContent = "Couldn’t check the file. Do not open it. Try again.";
	}
};
window.addEventListener("pagehide", () => {
	conceal();
	lock();
});
window.addEventListener("pageshow", (event) => {
	if (event.persisted) unlock();
});
unlock();
