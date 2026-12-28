import type { Subscription } from "./account-client.ts";
import {
	maxRecordingMinutes,
	trialMonthlyMinutes,
	starterCents,
	starterMonthlyMinutes,
	starterRecordingMinutes,
} from "./recording-limits.ts";

export const starterPrice = `$${(starterCents / 100).toFixed(2)}`;

function capacity(minutes: number, allowance: number, label: string) {
	return `<div class="capacity" style="--fill:${(100 * minutes) / allowance}%"><dt>${label}</dt><dd>${minutes} min</dd></div>`;
}

export function plansIntro() {
	return `<div class="plan-intro"><h1 id="billing-title" tabindex="-1">Choose a plan</h1><p>Both plans include automatic transcription, ranked highlights, clip editing and video exports.</p></div>`;
}

export function comparePlans(plan?: Subscription, demo = false, status = "") {
	const local = plan?.mode === "local";
	const active = plan?.plan === "starter";
	const pending = plan?.status === "pending";
	const managed =
		active ||
		plan?.status === "past_due" ||
		(!local && plan?.status === "refunded");
	const trialAction = demo
		? '<a class="btn" href="#radar">Open Radar</a>'
		: !plan
			? '<a class="btn" href="#register">Start free</a>'
			: '<a class="btn" href="#radar">Back to Radar</a>';
	const starterAction = demo
		? '<a class="btn primary" href="https://127.0.0.1:44174/#plans">Open private workspace</a>'
		: !plan
			? '<a class="btn primary" href="#plans/register">Choose Starter</a>'
			: managed
				? '<a class="btn primary" href="#settings">Manage subscription</a>'
				: `<button class="btn primary" type="button" data-billing="checkout">${local ? "Simulate upgrade" : pending ? "Resume Stripe checkout" : "Continue to Stripe"}</button>`;
	const note = demo
		? "This demo has no checkout. Open the private workspace on this Mac to try Starter."
		: !plan
			? 'Private beta · Invitation required. Already have an account? <a href="#plans/login">Sign in to choose a plan</a>.'
			: local
				? "Local simulation · No payment form or charge."
				: "Stripe test mode · No real charges. Use test payment details only.";
	const trial = `<section aria-labelledby="trial-plan">
		<div class="plan-name"><h2 id="trial-plan">Trial</h2>${plan && !active ? "<span>Current plan</span>" : ""}</div>
		<p class="plan-price"><strong>$0</strong> No card required</p>
		<dl>${capacity(maxRecordingMinutes, starterRecordingMinutes, "Per recording")}${capacity(trialMonthlyMinutes, starterMonthlyMinutes, "Per month")}</dl>
		${trialAction}
	</section>`;
	const starter = `<section class="starter-plan" aria-labelledby="starter-plan">
		<div class="plan-name"><h2 id="starter-plan">Starter</h2>${active ? "<span>Current plan</span>" : ""}</div>
		<p class="plan-price"><strong>${starterPrice}</strong> USD / month</p>
		<dl>${capacity(starterRecordingMinutes, starterRecordingMinutes, "Per recording")}${capacity(starterMonthlyMinutes, starterMonthlyMinutes, "Per month")}</dl>
		${starterAction}
	</section>`;
	const testHint =
		plan && !local && !managed
			? '<details class="test-card"><summary>Which card can I use for testing?</summary><p>Use Stripe’s test Visa <code>4242 4242 4242 4242</code>, any future expiration date and a three-digit security code. Use fictional billing details.</p></details>'
			: "";
	return `${status ? `<p class="plan-outcome">${status}</p>` : ""}
	<div class="plan-comparison">${plan ? starter + trial : trial + starter}</div>
	<div class="plan-info">
	<p>${note}</p>
	${testHint}
	<p>Starter renews monthly at ${starterPrice} USD plus applicable tax. Cancel in Settings before renewal. Transcription minutes reset on the first of each month (UTC). Changing plans keeps this month’s usage.</p>
	</div>`;
}
