import "./onboarding.css";

const recording =
	'.desktop-drop [data-act="recording"], .pagehead [data-act="recording"]';
const steps = [
	{
		target: recording,
		title: "Start with a recording",
		body: "Drop a video here or choose <strong>Import recording</strong>. VODLoot transcribes English on this computer. Add more videos to the queue anytime.",
	},
	{
		target: 'nav a[href="#radar"]',
		title: "Find a moment in Radar",
		body: "Read the transcript around a suggested highlight. Choose <strong>Edit clip</strong> to adjust where it starts and ends.",
	},
	{
		target: 'nav a[href="#vault"]',
		title: "Keep your picks in Vault",
		body: "Choose <strong>Save to Vault</strong> to find a highlight later by phrase or tag. Leave the original video in place so it reopens with your edit.",
	},
	{
		target: '.sourcebox [data-act="sequence"]',
		title: "Export a clip or a sequence",
		body: "Try <strong>Format → Split</strong> or add <strong>Captions</strong>. Choose <strong>Export as</strong> and <strong>Quality</strong> once for a clip or a whole sequence.",
	},
];

export function openTour() {
	// The desktop shell decorates the workspace in a MutationObserver. Wait
	// for those real controls to be in place before measuring the first one.
	queueMicrotask(() => {
		if (
			document.querySelector("dialog[open]") ||
			!document.querySelector('.desktop nav a[href="#radar"][aria-current]')
		)
			return;
		const dialog = document.createElement("dialog");
		dialog.className = "onboarding";
		dialog.setAttribute("aria-label", "VODLoot quick tour");
		dialog.setAttribute("aria-describedby", "tour-copy");
		dialog.innerHTML = `
			<div class="tour-spot" aria-hidden="true"></div>
			<div class="tour-card">
				<div class="tour-top">
					<span><img src="/vodloot.svg" width="20" height="20" alt="">Quick tour</span>
					<span data-tour-number aria-hidden="true"></span>
				</div>
				<div class="tour-track" aria-hidden="true">${steps.map(() => "<span></span>").join("")}</div>
				<div id="tour-copy" class="tour-copy" aria-live="polite" aria-atomic="true"></div>
				<div class="tour-actions">
					<button type="button" class="btn plain" data-tour-skip>Skip tour</button>
					<button type="button" class="btn" data-tour-back>Back</button>
					<button type="button" class="btn primary" data-tour-next autofocus>Next</button>
				</div>
			</div>`;
		document.body.append(dialog);
		function field<T extends HTMLElement = HTMLElement>(selector: string) {
			const el = dialog.querySelector<T>(selector);
			if (!el) throw new Error("Missing tour control");
			return el;
		}
		const card = field(".tour-card");
		const copy = field(".tour-copy");
		const spot = field(".tour-spot");
		const back = field<HTMLButtonElement>("[data-tour-back]");
		const next = field<HTMLButtonElement>("[data-tour-next]");
		const skip = field<HTMLButtonElement>("[data-tour-skip]");
		let index = 0;

		function place() {
			const target = document
				.querySelector(steps[index].target)
				?.getBoundingClientRect();
			const { width, height } = card.getBoundingClientRect();
			const top =
				document.querySelector(".frame > header")?.getBoundingClientRect()
					.bottom ?? 0;
			const gap = 20;
			const left = (innerWidth - width) / 2;
			const middle = (top + innerHeight - height) / 2;
			let x = left;
			let y = middle;
			// If the window is too small for a callout, show a centered card
			// instead of pointing through it or obscuring native window controls.
			spot.hidden = true;
			if (target?.width && target.top >= top && target.bottom <= innerHeight) {
				const beside = target.right + gap + width <= innerWidth - 12;
				const below = target.bottom + gap + height <= innerHeight - 12;
				const above = target.top - gap - height >= top + 12;
				if (beside || below || above) {
					spot.hidden = false;
					spot.style.left = `${target.left - 5}px`;
					spot.style.top = `${target.top - 5}px`;
					spot.style.width = `${target.width + 10}px`;
					spot.style.height = `${target.height + 10}px`;
					x = beside
						? target.right + gap
						: target.left + (target.width - width) / 2;
					y = beside
						? target.top + (target.height - height) / 2
						: below
							? target.bottom + gap
							: target.top - gap - height;
				}
			}
			card.style.left = `${Math.max(12, Math.min(x, innerWidth - width - 12))}px`;
			card.style.top = `${Math.max(top + 12, Math.min(y, innerHeight - height - 12))}px`;
		}
		function show(step: number) {
			index = step;
			const current = steps[index];
			const last = index === steps.length - 1;
			const count = `${index + 1} of ${steps.length}`;
			field("[data-tour-number]").textContent = count;
			dialog.querySelectorAll(".tour-track span").forEach((part, i) => {
				part.classList.toggle("filled", i <= index);
			});
			// All step copy is fixed. Never interpolate project or transcript text.
			copy.innerHTML = `<h2><span class="sr">Step ${count}. </span>${current.title}</h2><p>${current.body}</p>`;
			back.hidden = index === 0;
			skip.hidden = last;
			next.textContent = last ? "Done" : "Next";
			card.scrollTop = 0;
			if (dialog.open) {
				place();
				next.focus({ preventScroll: true });
			}
		}
		const advance = () =>
			index === steps.length - 1 ? dialog.close() : show(index + 1);
		const previous = () => {
			if (index) show(index - 1);
		};
		skip.onclick = () => dialog.close();
		next.onclick = advance;
		back.onclick = previous;
		dialog.onkeydown = (event) => {
			if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
				return;
			if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
				event.preventDefault();
				if (!event.repeat) {
					if (event.key === "ArrowLeft") previous();
					else if (index < steps.length - 1) advance();
				}
			}
		};
		const close = () => dialog.close();
		dialog.onclose = () => {
			window.removeEventListener("resize", place);
			window.removeEventListener("hashchange", close);
			window.removeEventListener("firstcut-session-clear", close);
			dialog.remove();
			document
				.querySelector<HTMLElement>(recording)
				?.focus({ preventScroll: true });
		};
		show(0);
		dialog.showModal();
		document.querySelector(".desktop-radar")?.classList.remove("view-enter");
		place();
		window.addEventListener("resize", place);
		window.addEventListener("hashchange", close);
		window.addEventListener("firstcut-session-clear", close);
	});
}
