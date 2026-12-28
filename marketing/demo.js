const dialog = document.querySelector("dialog");
const choices = document.querySelectorAll("[data-pick]");
for (const [i, button] of choices.entries()) {
	button.addEventListener("click", () => {
		if (button.getAttribute("aria-pressed") === "true") return;
		button.closest(".desk").setAttribute("data-switched", "");
		choices.forEach((item, j) => {
			item.setAttribute("aria-pressed", String(j === i));
		});
		for (const selector of ["[data-cue]", "[data-context]"]) {
			document.querySelectorAll(selector).forEach((node, j) => {
				node.hidden = i !== j;
			});
		}
	});
}
for (const button of document.querySelectorAll("[data-open]")) {
	button.addEventListener("click", () => {
		dialog.showModal();
		dialog.scrollTop = 0;
	});
}
dialog
	.querySelector("[data-close]")
	.addEventListener("click", () => dialog.close());
