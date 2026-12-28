import { reveal } from "./reveal.js";

reveal(
	document,
	[
		".lead",
		".download-copy",
		".download-preview",
		".download-help > *",
		".desk",
		".workflow > div",
		".workflow li",
		".paths > *",
		".plan-summary > :is(div, article)",
		".offer",
		".page > h1",
		".page > .intro",
		".measure > h2",
		".program > section",
		".program li",
		"footer",
	].join(","),
);

// Without JavaScript these two links jump between complete, readable guides.
// Enhance to tabs without changing the deep links or revealing a device type.
const chooser = document.querySelector(".platform-rail .platform-switch");
if (chooser) {
	const tabs = [...chooser.querySelectorAll("a")];
	const panels = tabs.map((tab) => document.getElementById(tab.hash.slice(1)));
	chooser.setAttribute("role", "tablist");
	for (const [index, tab] of tabs.entries()) {
		tab.setAttribute("role", "tab");
		tab.setAttribute("aria-controls", panels[index].id);
		panels[index].setAttribute("role", "tabpanel");
		panels[index].setAttribute("aria-labelledby", tab.id);
	}
	function show(index) {
		for (const [i, tab] of tabs.entries()) {
			tab.setAttribute("aria-selected", String(i === index));
			tab.tabIndex = i === index ? 0 : -1;
			panels[i].hidden = i !== index;
		}
	}
	function fromLocation() {
		const target = document.getElementById(location.hash.slice(1));
		const index = panels.findIndex((panel) => panel.contains(target));
		if (index === -1 && location.hash && location.hash !== "#main") return;
		show(Math.max(0, index));
		if (target && index >= 0)
			target.scrollIntoView({ block: "start", behavior: "instant" });
	}
	function pick(index, replace = false) {
		const next = tabs[index];
		if (next.getAttribute("aria-selected") === "true") return;
		history[replace ? "replaceState" : "pushState"](null, "", next.hash);
		show(index);
		next.focus({ preventScroll: true });
	}
	for (const [index, tab] of tabs.entries()) {
		tab.addEventListener("click", (event) => {
			if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
				return;
			event.preventDefault();
			pick(index);
		});
		tab.addEventListener("keydown", (event) => {
			const keys = {
				ArrowLeft: (index + tabs.length - 1) % tabs.length,
				ArrowRight: (index + 1) % tabs.length,
				Home: 0,
				End: tabs.length - 1,
				" ": index,
			};
			if (!Object.hasOwn(keys, event.key)) return;
			event.preventDefault();
			pick(keys[event.key], true);
		});
	}
	show(0);
	fromLocation();
	window.addEventListener("hashchange", fromLocation);
}
