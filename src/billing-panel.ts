import { comparePlans, starterPrice as amount } from "./plans.ts";
import {
	type BillingAction,
	type Subscription,
	subscription,
	verifySession,
} from "./account-client.ts";
import {
	maxRecordingMinutes,
	starterMonthlyMinutes,
	starterRecordingMinutes,
	trialMonthlyMinutes,
} from "./recording-limits.ts";

const price = `${amount} USD / month plus applicable tax`;
const starterTerms = `${starterMonthlyMinutes} transcription minutes per UTC calendar month. Up to ${starterRecordingMinutes} minutes per recording.`;
const trialTerms = `${trialMonthlyMinutes} transcription minutes per UTC calendar month and up to ${maxRecordingMinutes} minutes per recording.`;
const labels = {
	trial: "Trial",
	active: "Active",
	canceling: "Cancellation scheduled",
	expired: "Expired",
	refunded: "Refunded",
	pending: "Checkout pending",
	past_due: "Payment overdue",
	canceled: "Canceled",
};

function period(plan: Subscription) {
	return plan.endsAt === null
		? "the end of this period"
		: `${new Date(plan.endsAt).toLocaleDateString(undefined, {
				month: "long",
				day: "numeric",
				year: "numeric",
				timeZone: "UTC",
			})} UTC`;
}

function summary(plan: Subscription) {
	const end = period(plan);
	switch (plan.status) {
		case "active":
			return plan.mode === "local"
				? `Test access ends on ${end}.`
				: `Renews on ${end}.`;
		case "canceling":
			return `Starter access continues until ${end}. The trial limit applies after that.`;
		case "refunded":
			if (plan.mode === "stripe-test")
				return "This test payment was refunded. Check the recurring subscription in the Stripe checkout and refresh its status here.";
			return "The test payment was refunded. Your trial limit applies again.";
		case "pending":
			return "Complete test checkout or refresh to check for a confirmed payment.";
		case "past_due":
			return "The test payment is overdue. Refresh after resolving it in Stripe.";
		case "expired":
			if (plan.mode === "stripe-test")
				return "This test checkout expired. Choose Starter to try again.";
			return "Starter access ended. You can still use your trial allowance.";
		case "canceled":
			return "Starter access ended. You can still use your trial allowance.";
		default:
			return `Your trial includes ${trialTerms}`;
	}
}

function button(action: BillingAction | "retry", title: string, style = "") {
	return `<button type="button" class="btn ${style}" data-billing="${action}">${title}</button>`;
}

function panel(plan: Subscription) {
	const local = plan.mode === "local";
	const actions = [];
	switch (plan.status) {
		case "pending":
			actions.push('<a class="btn primary" href="#plans">Resume checkout</a>');
			break;
		case "canceling":
			actions.push(button("resume", "Resume subscription"));
			break;
		case "active":
		case "past_due":
			actions.push(button("cancel", "Cancel subscription"));
			break;
		case "refunded":
			if (local) actions.push(button("checkout", "Review Starter", "primary"));
			break;
		default:
			if (local) actions.push(button("checkout", "Review Starter", "primary"));
	}
	if (plan.status !== "pending")
		actions.push(
			`<a class="btn ${!local && plan.plan === "trial" ? "primary" : ""}" href="#plans">Compare plans</a>`,
		);
	if (local && plan.plan === "starter")
		actions.push(button("refund", "Test refund"));
	if (!local && plan.status !== "trial")
		actions.push(button("refresh", "Refresh status"));
	return `<div class="billing-meta"><span>Test mode · ${local ? "Local simulation" : "Stripe checkout"}</span><span>${labels[plan.status]}</span></div>
	<p>${summary(plan)}</p>
	<div class="billing-plan"><div><h3>Starter</h3><span>${price}</span></div>
	<p>${starterTerms}</p></div>
	<div class="actions">${actions.join("")}</div>`;
}

function confirmation(action: BillingAction, plan: Subscription) {
	const local = plan.mode === "local";
	const details = {
		checkout: [
			"Test checkout",
			local
				? "Simulate one month of Starter access. No card is needed and no money will move."
				: "Continue to Stripe’s test checkout. Use only test payment details.",
			local ? "Confirm test payment" : "Continue to Stripe",
		],
		cancel: [
			"Cancel subscription",
			plan.status === "past_due"
				? "Stop renewal of this test subscription."
				: `Keep Starter until ${period(plan)}. After that your trial includes ${trialTerms}`,
			"Confirm cancellation",
		],
		resume: [
			"Resume subscription",
			local
				? `Undo the cancellation. Your test access runs through ${period(plan)}.`
				: `Restore monthly renewal at ${price} in Stripe’s test environment.`,
			"Confirm renewal",
		],
		refund: [
			"Test refund",
			`Simulate a full ${amount} refund and end Starter access now. Your trial includes ${trialTerms} Minutes already used this month still count.`,
			"Confirm refund",
		],
	};
	if (action === "refresh" || action === "decline")
		throw Error("Invalid action.");
	const [title, text, confirm] = details[action];
	return {
		title,
		body: `<div class="billing-confirm">
	<p>Test mode · No real charges</p>
	<p>${text}</p>
	${
		action === "checkout"
			? `<dl><div><dt>Starter</dt><dd>${price}</dd></div></dl>
	<p>${starterTerms} Minutes already used this month still count.</p>`
			: ""
	}
	<div class="actions">${button(action, confirm, action === "refund" || action === "cancel" ? "danger" : "primary")}${local && action === "checkout" ? button("decline", "Simulate decline") : ""}<button type="button" class="btn" data-act="close">Back</button></div></div>`,
	};
}

export function mountBillingPanel(
	container: HTMLElement,
	dialog: HTMLDialogElement,
	modal: (title: string, body: string) => void,
	onPlans = false,
) {
	let plan: Subscription | undefined;
	let busy = false;
	const listeners = new AbortController();
	const current = () => container.isConnected && !listeners.signal.aborted;
	const confirming = () =>
		dialog.open && dialog.querySelector(".billing-confirm");

	function lock(value: boolean) {
		busy = value;
		container.setAttribute("aria-busy", String(value));
		for (const button of container.querySelectorAll("button"))
			button.disabled = value;
		if (confirming())
			for (const button of dialog.querySelectorAll("button"))
				button.disabled = value;
	}

	async function update(action?: BillingAction) {
		if (busy || !current()) return;
		lock(true);
		const opened = confirming();
		let leaving = false;
		if (onPlans && action === "checkout" && plan?.mode === "stripe-test") {
			const cta = container.querySelector('[data-billing="checkout"]');
			if (cta) cta.textContent = "Opening Stripe…";
		}
		const error = dialog.querySelector<HTMLElement>("#formerror");
		if (opened && error) error.textContent = "Checking test subscription…";
		try {
			const next = await subscription(
				action && plan ? { action, revision: plan.revision } : undefined,
			);
			if (!current()) return;
			if (!Object.hasOwn(labels, next.status))
				throw Error("Unable to confirm subscription status.");
			if (next.url) {
				const url = new URL(next.url);
				if (
					action !== "checkout" ||
					next.mode !== "stripe-test" ||
					url.origin !== "https://checkout.stripe.com" ||
					!/^\/[cg]\/pay\/cs_test_[A-Za-z0-9]+$/.test(url.pathname) ||
					url.username ||
					url.password
				)
					throw Error("Invalid test checkout address.");
				location.assign(url.href);
				leaving = true;
				return;
			}
			plan = next;
			if (opened) dialog.close();
			const canceled = location.hash === "#plans/cancel";
			const status =
				plan.status === "trial"
					? ""
					: plan.status === "pending" && canceled
						? "Checkout closed. Your plan hasn’t changed. Resume whenever you’re ready."
						: plan.status === "active" && location.hash === "#plans/return"
							? `Starter is active. ${summary(plan)}`
							: summary(plan);
			const refresh =
				plan.mode === "stripe-test" && plan.status !== "trial"
					? button("refresh", "Refresh status")
					: "";
			container.innerHTML = onPlans
				? comparePlans(plan, false, status) + refresh
				: panel(plan);
			if (action && action !== "refresh")
				document.getElementById("billing-title")?.focus();
			if (action || plan.mode === "stripe-test")
				void verifySession().catch(() => {});
		} catch (e) {
			if (!current()) return;
			const message =
				e instanceof Error ? e.message : "Unable to check your subscription.";
			if (opened && error && confirming()) {
				error.textContent = message;
				if (action === "decline") return;
			}
			container.innerHTML = `<p role="alert"></p>${button("retry", "Refresh status")}`;
			const alert = container.querySelector("p");
			if (alert) alert.textContent = message;
		} finally {
			if (current() && !leaving) lock(false);
		}
	}
	function click(event: Event) {
		const action = (event.target as HTMLElement).closest("button")?.dataset
			.billing as BillingAction | "retry" | undefined;
		if (!action || busy || !current()) return;
		if (action === "retry") return void update();
		if (!plan) return;
		if (
			action === "refresh" ||
			confirming() ||
			(onPlans && action === "checkout" && plan.mode === "stripe-test")
		)
			return void update(action);
		const { title, body } = confirmation(action, plan);
		modal(title, body);
	}
	const { signal } = listeners;
	container.addEventListener("click", click, { signal });
	dialog.addEventListener("click", click, { signal });
	dialog.addEventListener(
		"cancel",
		(event) => {
			if (busy && confirming()) event.preventDefault();
		},
		{ signal },
	);
	void update().then(() => {
		if (
			current() &&
			plan?.status === "pending" &&
			plan.mode === "stripe-test" &&
			location.hash !== "#plans/cancel"
		)
			void update("refresh");
	});
	return () => {
		listeners.abort();
		if (confirming()) dialog.close();
	};
}
