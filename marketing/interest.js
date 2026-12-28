const form = document.querySelector("form");
const submit = form.querySelector("button");
const feedback = document.querySelector('[role="status"]');
const preview = form.hasAttribute("data-preview");
// Netlify inserts form-name when it actually detects a static form.
// Leave submission off and show the email fallback until that happens.
const active = form.querySelector('[name="form-name"]')?.value === form.name;
if (active || preview) {
	submit.disabled = false;
	feedback.textContent = "";
}
form.addEventListener("submit", async (event) => {
	event.preventDefault();
	if (submit.disabled) return;
	if (preview || !active) {
		feedback.textContent = "Preview only. Nothing was sent.";
		return;
	}
	submit.disabled = true;
	form.setAttribute("aria-busy", "true");
	feedback.textContent = "Sending…";
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 15000);
	try {
		const response = await fetch("/", {
			method: "POST",
			body: new URLSearchParams(new FormData(form)),
			signal: controller.signal,
			mode: "same-origin",
			credentials: "omit",
		});
		if (!response.ok) throw Error("Submission failed");
		form.reset();
		form.hidden = true;
		feedback.textContent = feedback.dataset.done;
		feedback.focus();
	} catch {
		feedback.textContent =
			"We couldn’t confirm delivery. Try again or use the email below.";
		submit.disabled = false;
		feedback.focus();
	} finally {
		form.removeAttribute("aria-busy");
		clearTimeout(timeout);
	}
});
