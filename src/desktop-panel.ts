import {
	account,
	accountAction,
	activation,
	billingEnabled,
	installer,
	macInstaller,
	verifySession,
} from "./account-client.ts";
import "./desktop-panel.css";

interface Plan {
	plan: "trial" | "starter" | "pro";
	source: "owner" | "tester" | "trial" | "subscription";
}
interface Devices extends Plan {
	devices: { id: string; linkedAt: number }[];
}
interface Connection extends Plan {
	origin: string;
	linked: boolean;
	expiresAt: number | null;
	pending: boolean;
	code?: string;
	until?: number;
	offline: boolean;
}
const format = (time: number) =>
	new Date(time).toLocaleString(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	});
function formatCode(value?: string) {
	return value && /^[A-Z2-9]{12}$/.test(value)
		? value.match(/.{4}/g)?.join("-")
		: undefined;
}
function summary(state: Plan) {
	const type =
		state.source === "owner"
			? "Owner"
			: state.source === "tester"
				? "Tester"
				: null;
	const label = type
		? `${type} · Free Pro`
		: state.plan === "pro"
			? "Pro"
			: state.plan === "starter"
				? "Starter"
				: "Trial";
	const details = type
		? "All Pro tools, including Intel Lite. No card or automatic billing."
		: state.source === "subscription"
			? "Test subscription · No live charges"
			: "No payment required";
	return `<div class="lic-plan"><strong>${label}</strong><p>${details}</p></div>`;
}
const platforms = ["Windows", "Mac"] as const;
type Platform = (typeof platforms)[number];
function releaseFor(platform: Platform) {
	return platform === "Windows"
		? installer?.name.endsWith("-x64.exe")
			? installer
			: undefined
		: (macInstaller ??
				(installer?.name.endsWith(".dmg") ? installer : undefined));
}
function installerCard(state: Devices) {
	const allowed = state.source === "tester" || state.source === "owner";
	const preferred =
		installer?.name.endsWith(".dmg") ||
		(macInstaller && /Mac/.test(navigator.platform))
			? "Mac"
			: "Windows";
	const tabs = platforms
		.map((platform) => {
			const selected = platform === preferred;
			const file = releaseFor(platform);
			const label = file
				? allowed
					? "Available"
					: "Invite only"
				: "Preparing";
			return `<button type="button" role="tab" id="lic-${platform}" aria-controls="lic-${platform}-panel"
			aria-selected="${selected}" tabindex="${selected ? 0 : -1}">
			<strong>${platform}</strong><span>${label}</span></button>`;
		})
		.join("");
	const panels = platforms
		.map((platform) => {
			const windows = platform === "Windows";
			const release = releaseFor(platform);
			const requirements = windows
				? "Use your own Windows login on an Intel or AMD PC. BitLocker is optional."
				: "Use macOS 14 or later. FileVault is optional.";
			const available = release && allowed;
			const closed = release
				? "Sign in with the account you created from your tester invitation."
				: `We’re preparing the ${platform} installer for invited testers. You can still link an existing installation.`;
			const path =
				!windows && macInstaller
					? "/api/account/installer/mac"
					: "/api/account/installer";
			const warning = windows
				? "This preview is unsigned. Keep security settings on. If SmartScreen or your browser warns you, stop and contact support."
				: "This build has an ad hoc signature and lacks Apple notarization. Keep Gatekeeper on. If macOS or your browser warns you, stop and contact support.";
			const setup = windows
				? "After checking the file, open Setup and launch VODLoot Beta from Start."
				: "After checking the disk image, open it, drag VODLoot to Applications and eject the image.";
			const prefix = windows ? "lic-check" : "lic-mac-check";
			return `<div role="tabpanel" id="lic-${platform}-panel" aria-labelledby="lic-${platform}" tabindex="0" ${platform !== preferred ? "hidden" : ""}>
		<h3>${windows ? "WINDOWS 11 X64" : "APPLE SILICON"}</h3>
		<p>${requirements} Keep at least 4 GiB free after installation.</p>
		${
			available
				? `<p class="lic-warning">${warning}</p>
		<a class="btn primary" href="${path}" download>
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
			Download for ${platform}
		</a>
		<p class="lic-file">${release.name} · ${Math.ceil(release.bytes / 1048576)}&nbsp;MiB</p>
		<div class="lic-verify">
		<p>Your browser checks the file on this computer. A match confirms the contents only.</p>
		<input id="${prefix}-file" type="file" accept="${windows ? ".exe" : ".dmg"}" hidden>
		<button type="button" class="btn" id="${prefix}">Check downloaded file</button>
		<p id="${prefix}-result" class="lic-result" aria-live="polite"></p>
		<details><summary>Verify SHA-256</summary><code>${release.sha256}</code></details>
		</div>
		<p>${setup}</p>`
				: `<p>${closed}</p>`
		}
		<a class="lic-guide" href="https://vodloot.com/download#${platform.toLowerCase()}" target="_blank" rel="noopener noreferrer">${platform} setup guide ↗</a>
		</div>`;
		})
		.join("");
	return `<section class="panel"><h2>Install VODLoot</h2>
	<div class="lic-platforms" role="tablist" aria-label="Operating system">${tabs}</div>${panels}</section>`;
}

function setupPlatforms(container: HTMLElement) {
	const tabs = Array.from(
		container.querySelectorAll<HTMLButtonElement>(".lic-platforms [role=tab]"),
	);
	const select = (target: HTMLButtonElement) => {
		for (const tab of tabs) {
			const active = tab === target;
			tab.setAttribute("aria-selected", String(active));
			tab.tabIndex = active ? 0 : -1;
			const panel = container.querySelector<HTMLElement>(`#${tab.id}-panel`);
			if (panel) panel.hidden = !active;
		}
		target.focus({ preventScroll: true });
	};
	tabs.forEach((tab, i) => {
		tab.onclick = () => select(tab);
		tab.onkeydown = (event) => {
			if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
				return;
			event.preventDefault();
			select(
				tabs[
					event.key === "Home"
						? 0
						: event.key === "End"
							? tabs.length - 1
							: (i + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) %
								tabs.length
				],
			);
		};
	});
	for (const platform of platforms) setupFileCheck(container, platform);
}

function setupFileCheck(container: HTMLElement, platform: Platform) {
	const release = releaseFor(platform);
	const windows = platform === "Windows";
	const prefix = windows ? "#lic-check" : "#lic-mac-check";
	const button = container.querySelector<HTMLButtonElement>(prefix);
	const input = container.querySelector<HTMLInputElement>(`${prefix}-file`);
	const result = container.querySelector<HTMLElement>(`${prefix}-result`);
	if (!release || !button || !input || !result) return;
	button.onclick = () => {
		input.value = "";
		result.textContent = "";
		input.click();
	};
	input.onchange = async () => {
		const file = input.files?.[0];
		if (!file) return;
		button.disabled = true;
		delete result.dataset.state;
		result.textContent = "Checking file…";
		try {
			if (
				file.size !== release.bytes ||
				!file.name.toLowerCase().endsWith(windows ? ".exe" : ".dmg")
			) {
				result.dataset.state = "error";
				result.textContent =
					"File type or size mismatch. Do not run this file.";
				return;
			}
			// Keep browser memory bounded. The beta installer is under 512 MiB.
			if (file.size > 512 * 1024 * 1024) throw Error("File too large");
			const hash = await crypto.subtle.digest(
				"SHA-256",
				await file.arrayBuffer(),
			);
			const actual = Array.from(new Uint8Array(hash), (byte) =>
				byte.toString(16).padStart(2, "0"),
			).join("");
			result.dataset.state = actual === release.sha256 ? "success" : "error";
			result.textContent =
				actual === release.sha256
					? `File matches this release. Stop if ${windows ? "Windows" : "macOS"} shows a warning.`
					: "File mismatch. Do not run this file. Contact support.";
		} catch {
			result.dataset.state = "error";
			result.textContent =
				"Couldn’t verify the file. Keep it closed and contact support.";
		} finally {
			input.value = "";
			button.disabled = false;
		}
	};
}

export function mountDesktop(container: HTMLElement, requestedCode?: string) {
	let timer = 0,
		closed = false,
		busy = false;
	const current = () => !closed && container.isConnected;
	const message = (s: string) => {
		const status = container.querySelector<HTMLElement>("[role=status]");
		if (status) status.textContent = s;
	};
	async function run(task: () => Promise<void>) {
		if (!current() || busy) return;
		busy = true;
		container.setAttribute("aria-busy", "true");
		try {
			await task();
		} catch (error) {
			if (current()) {
				if (!container.querySelector("[role=status]")) {
					container.innerHTML =
						'<p role="status"></p><button type="button" class="btn" id="lic-retry">Try again</button>';
					bind("lic-retry", () => reload());
				}
				message(
					error instanceof Error
						? error.message
						: "Unable to check your plan. Try again.",
				);
			}
		} finally {
			busy = false;
			container.removeAttribute("aria-busy");
		}
	}
	function bind(id: string, handler: () => void) {
		container.querySelector(`#${id}`)?.addEventListener("click", handler);
	}
	function confirmAction(
		id: string,
		label: string,
		handler: () => Promise<void>,
	) {
		const btn = container.querySelector<HTMLButtonElement>(`#${id}`);
		if (!btn) return;
		const original = btn.textContent;
		btn.onclick = () => {
			if (btn.textContent === label) {
				btn.textContent = original;
				void run(handler);
			} else {
				btn.textContent = label;
				btn.onblur = () => {
					btn.textContent = original;
				};
			}
		};
	}
	async function web(input?: object) {
		const state = await accountAction<Devices>("devices", input);
		if (!current()) return;
		const device = state.devices[0];
		const machine = installer?.name.endsWith(".dmg") ? "Mac" : "device";
		const match = formatCode(requestedCode);
		if (match && !device && !input) {
			container.innerHTML = `<section class="panel lic-session" aria-labelledby="lic-title">
				<h2 id="lic-title">Does this code match your app?</h2>
				<p>Link this computer to <strong id="lic-account"></strong> only if you chose Connect account in your own VODLoot app and both codes match.</p>
				<code class="lic-code" id="lic-match" tabindex="-1">${match}</code>
				<p>If someone sent you this link or the codes differ, choose Cancel.</p>
				<div class="actions">
					<button class="btn primary" type="button" id="lic-approve">Approve this device</button>
					<button class="btn" type="button" id="lic-cancel">Cancel</button>
				</div>
				<p role="status"></p>
			</section>`;
			const email = container.querySelector("#lic-account");
			if (email) email.textContent = account?.email ?? "your account";
			container.querySelector<HTMLElement>("#lic-match")?.focus();
			bind("lic-approve", () => {
				if (!requestedCode) return;
				void run(() => web({ action: "approve", code: requestedCode }));
			});
			bind("lic-cancel", () => {
				if (busy) return;
				requestedCode = undefined;
				reload();
			});
			return;
		}
		requestedCode = undefined;
		container.innerHTML = `<div class="lic-top">${summary(state)}
  ${account?.owner ? '<a class="btn" href="#owner">Owner dashboard</a>' : billingEnabled && state.source !== "tester" ? '<a class="btn" href="#plans">Manage plan</a>' : ""}</div>
  <div class="lic-pair">${installerCard(state)}<section class="panel lic-device">
  ${
		device
			? `<h2>${machine === "Mac" ? "Mac" : "Device"} linked</h2><p>${match && !input ? "Your account already has a linked computer. To switch computers, unlink it first and start again in the new app." : "Return to VODLoot. Your plan updates automatically."} Connected ${format(device.linkedAt)}.</p>
  <p>Unlink to move your plan. Offline access can last up to 24 hours. Local projects remain on your device.</p>
  <button type="button" class="btn" id="lic-revoke">Unlink ${machine}</button>`
			: `<h2>Link this ${machine}</h2><p>In VODLoot, go to <strong>License → Connect account</strong>. Approve the matching code in your browser. Each account can link one device.</p>
  <form autocomplete="off">
  <p>If your browser didn’t open, enter the code from your own app.</p>
  <label class="field">Link code<input aria-label="Link code" name="code" required minlength="12" maxlength="14" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" spellcheck="false"></label>
  <button class="btn" type="submit">Approve ${machine}</button></form>`
	}
  </section></div><p role="status"></p>
  <details class="lic-privacy"><summary>Shared feedback and usage</summary><p>Remove your submitted answers and optional desktop usage summaries from this account. This leaves saved projects and your plan’s usage counters intact.</p>
  <button id="lic-delete" class="btn" type="button">Remove shared data</button></details>`;
		setupPlatforms(container);
		const form = container.querySelector("form");
		if (form)
			form.onsubmit = (e) => {
				e.preventDefault();
				e.stopPropagation();
				void run(() =>
					web({ action: "approve", code: new FormData(form).get("code") }),
				);
			};
		if (device)
			confirmAction("lic-revoke", "Confirm unlink", () =>
				web({ action: "revoke", id: device.id }),
			);
		confirmAction("lic-delete", "Confirm removal", async () => {
			await accountAction("feedback", { action: "clear" });
			message(`Shared feedback and ${machine} summaries removed.`);
		});
	}
	async function desktop(action = "refresh") {
		clearTimeout(timer);
		const state = await accountAction<Connection>("activation", { action });
		if (!current()) return;
		await verifySession();
		if (!current()) return;
		if (
			state.origin !== "https://app.vodloot.com" &&
			state.origin !== "https://localhost:44240" &&
			!/^https:\/\/127\.0\.0\.1:\d+$/.test(state.origin)
		)
			throw Error("Unknown account service.");
		const external = (page: "desktop" | "plans" | "owner", text: string) =>
			`<a class="btn" target="_blank" rel="noopener noreferrer" href="${state.origin}/#${page}">${text} ↗</a>`;
		const code = !state.linked && formatCode(state.code);
		const refresh =
			'<button id="lic-refresh" type="button" class="btn">Refresh license</button>';
		const planLink =
			state.linked && state.source === "subscription"
				? external("plans", "Manage plan")
				: "";
		let actions: string;
		let status: string;
		if (state.linked) {
			const privateOwner =
				state.source === "owner" && state.origin === "https://app.vodloot.com";
			const ownerLink =
				state.source === "owner" && !privateOwner && !state.offline
					? external("owner", "Owner dashboard")
					: "";
			actions = `<h2>Device linked</h2>
				<p>Offline access lasts until ${format(state.expiresAt ?? 0)}. VODLoot checks for updates while the app is open.</p>
				<div class="actions"><a href="#radar" class="btn primary">Open Radar</a>
				${privateOwner ? "" : external("desktop", "Open account")}${ownerLink}${refresh}</div>
				${privateOwner ? "<p>Manage your account from the private owner connection on your Mac.</p>" : ""}`;
			status = "License verified.";
		} else if (code) {
			actions = `<h2>Check your browser</h2>
				<p>Sign in if needed. If both codes match, choose <strong>Approve this device</strong> by ${format(state.until ?? 0)}.</p>
				<code class="lic-code">${code}</code>
				<div class="actions"><a class="btn primary" id="lic-open" target="_blank" rel="noopener noreferrer" href="${state.origin}/#desktop/link/${state.code}">Open browser again ↗</a>
				<button type="button" id="lic-copy" class="btn">Copy code</button>${refresh}</div>
				<p>To link manually, <a target="_blank" rel="noopener noreferrer" href="${state.origin}/#desktop">open your account ↗</a> and paste the code into Desktop. Keep it private.</p>`;
			status = "Waiting for approval…";
		} else {
			actions = `<h2>Connect your account</h2>
				<p>Sign in through your browser and confirm the matching code to use your plan. Invited testers get Pro for free.</p>
				<div class="actions"><button id="lic-start" type="button" class="btn primary">Connect account</button>
				<a class="btn" href="#radar">Continue with Trial</a>${state.pending ? refresh : ""}</div>`;
			status = container.querySelector("#lic-open")
				? "That code expired. Choose Connect account to start again."
				: "";
		}
		if (state.offline)
			status = state.linked
				? "Couldn’t refresh your license. You can keep using your plan until the offline access time above."
				: "VODLoot couldn’t reach the account service. You can use Trial and connect later. Your projects will stay on this computer.";
		const content = `<div class="lic-top">${summary(state)}${planLink}</div>
			<section class="panel lic-session">
			${actions}<p role="status">${status}</p></section>`;
		if (content !== lastPanel) {
			container.innerHTML = content;
			lastPanel = content;
			bind("lic-start", () => {
				if (busy) return;
				message("Opening your browser…");
				lastPanel = "";
				void run(() => desktop("start"));
			});
			bind("lic-refresh", () => void run(() => desktop("refresh")));
			if (code)
				bind("lic-copy", async () => {
					try {
						await navigator.clipboard.writeText(code);
						if (current() && content === lastPanel)
							message("Code copied. Paste it in your web account.");
					} catch {
						const text = container.querySelector(".lic-code");
						if (!text || content !== lastPanel || !current()) return;
						window.getSelection()?.selectAllChildren(text);
						message("Code selected. Use your computer’s Copy command.");
					}
				});
		}
		if (code && action === "start")
			container.querySelector<HTMLAnchorElement>("#lic-open")?.click();
		if (code) timer = window.setTimeout(() => void run(() => desktop()), 4000);
	}
	let lastPanel = "";
	function reload() {
		lastPanel = "";
		void run(() => (activation ? desktop() : web()));
	}
	container.textContent = "Checking your license…";
	reload();
	return () => {
		closed = true;
		clearTimeout(timer);
		container.replaceChildren();
	};
}
