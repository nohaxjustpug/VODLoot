import "./update-view.css";

type Status = {
	version: string;
	automatic: boolean;
	phase:
		| "idle"
		| "link"
		| "checking"
		| "current"
		| "downloading"
		| "ready"
		| "opening"
		| "error";
	next?: string;
	percent?: number;
};
type UpdateBridge = {
	status(): Promise<Status>;
	check(): Promise<Status>;
	install(): Promise<Status>;
	automatic(enabled: boolean): Promise<Status>;
	subscribe(listener: (state: Status) => void): () => void;
};

function node<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	className: string,
	text?: string,
) {
	const el = document.createElement(tag);
	el.className = className;
	if (text) el.textContent = text;
	return el;
}

export function installUpdateView() {
	const api = (window as Window & { vodlootUpdates?: UpdateBridge })
		.vodlootUpdates;
	const root = document.getElementById("app");
	if (!api || !root) return;
	const panel = node("section", "panel update-panel");
	const header = node("div", "update-heading");
	const title = node("h2", "", "App updates");
	title.id = "update-heading";
	panel.setAttribute("aria-labelledby", title.id);
	const version = node("span", "update-version");
	header.append(title, version);
	const row = node("div", "update-line");
	const progress = node("progress", "update-progress");
	progress.max = 100;
	progress.setAttribute("aria-label", "Update download");
	const description = node("div", "update-info");
	const message = node("strong", "update-state");
	message.setAttribute("role", "status");
	const hint = node("p", "update-hint");
	description.append(message, hint, progress);
	const action = node("button", "btn");
	action.type = "button";
	const link = node("a", "btn", "Connect account");
	link.href = "#desktop";
	row.append(description, action, link);
	const automatic = node("button", "update-toggle");
	automatic.type = "button";
	automatic.setAttribute("role", "switch");
	automatic.append(
		node("span", "", "Download updates automatically"),
		node("span", "update-track"),
	);
	panel.append(header, row, automatic);
	const notice = node("button", "update-notice", "Update ready");
	notice.type = "button";
	let state: Status = { version: "", automatic: false, phase: "idle" };
	let pending = false,
		focusOnMount = false,
		revision = 0;
	// The workspace redraws #app's direct children on navigation. Only watch
	// those children, never progress messages or the panels we insert.
	function attach() {
		if (!root) return;
		const settings = root.querySelector('main [data-act="study-feedback"]');
		const first = root.querySelector("main section.panel");
		if (settings && first && !panel.isConnected) first.before(panel);
		const foot = root.querySelector("aside .railfoot");
		if (state.phase === "ready" && !settings && foot) {
			if (!notice.isConnected) foot.before(notice);
		} else notice.remove();
		if (focusOnMount && panel.isConnected) {
			focusOnMount = false;
			requestAnimationFrame(() => {
				if (panel.isConnected) action.focus();
			});
		}
	}
	function render() {
		const { phase, next, percent } = state;
		const release = next ? `VODLoot ${next}` : "the update";
		const ready = phase === "ready";
		const download = phase === "downloading";
		const active = download || phase === "checking" || phase === "opening";
		const amount =
			typeof percent === "number" && Number.isFinite(percent)
				? Math.min(100, Math.max(0, Math.round(percent)))
				: undefined;
		const statuses: Record<Status["phase"], string> = {
			idle: "Check for a new version",
			link: "Connect your account for updates",
			checking: "Checking for updates…",
			current: "You’re up to date",
			downloading: `Downloading ${release}`,
			ready: next ? `VODLoot ${next} is ready` : "Update ready",
			opening: "Opening the installer…",
			error: "Update unavailable",
		};
		panel.dataset.phase = phase;
		version.textContent = state.version ? `Installed · ${state.version}` : "";
		if (message.textContent !== statuses[phase])
			message.textContent = statuses[phase];
		hint.textContent = ready
			? "Finish your edits first. You’ll confirm before VODLoot closes."
			: phase === "error"
				? "Check your connection and try again. Your current version still works."
				: phase === "link"
					? "Use License to link this computer to your VODLoot account."
					: download
						? "Keep editing while the update downloads."
						: phase === "opening"
							? "Follow the installation steps to finish updating."
							: state.automatic
								? "New versions download in the background. You choose when to install."
								: "Check manually to download the latest version.";
		// Manual mode needs a way to recheck after the user links a device.
		link.hidden = phase !== "link";
		action.disabled = active || pending;
		action.classList.toggle("primary", ready);
		action.textContent =
			phase === "link"
				? "Check again"
				: ready
					? "Install update"
					: download
						? amount === undefined
							? "Downloading…"
							: `${amount}%`
						: phase === "opening"
							? "Opening…"
							: phase === "checking"
								? "Checking…"
								: phase === "error"
									? "Try again"
									: "Check for updates";
		progress.hidden = !download || amount === undefined;
		if (amount !== undefined) progress.value = amount;
		automatic.setAttribute("aria-checked", String(state.automatic));
		automatic.disabled =
			pending || phase === "opening" || (active && !state.automatic);
		attach();
	}
	function receive(value: Status) {
		revision++;
		state = value;
		render();
	}
	async function run(operation: () => Promise<Status>) {
		if (pending) return;
		pending = true;
		const before = revision;
		render();
		try {
			const value = await operation();
			if (before === revision) receive(value);
		} catch {
			if (before === revision) receive({ ...state, phase: "error" });
		} finally {
			pending = false;
			render();
		}
	}
	action.addEventListener(
		"click",
		() =>
			void run(() => (state.phase === "ready" ? api.install() : api.check())),
	);
	automatic.addEventListener(
		"click",
		() => void run(() => api.automatic(!state.automatic)),
	);
	notice.addEventListener("click", () => {
		focusOnMount = true;
		location.hash = "#settings";
	});
	const observer = new MutationObserver(attach);
	observer.observe(root, { childList: true });
	const unsubscribe = api.subscribe(receive);
	window.addEventListener(
		"pagehide",
		() => {
			observer.disconnect();
			unsubscribe();
		},
		{ once: true },
	);
	void run(() => api.status());
}
