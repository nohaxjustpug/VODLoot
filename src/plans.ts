import type { Subscription } from "./account-client.ts";
import {
	maxRecordingMinutes,
	trialMonthlyMinutes,
	starterCents,
	starterMonthlyMinutes,
	starterRecordingMinutes,
	proCents,
	proMonthlyMinutes,
	proRecordingMinutes,
	type PaidTier,
} from "./recording-limits.ts";

export const offers = {
	starter: {
		name: "Starter",
		price: `$${(starterCents / 100).toFixed(2)}`,
		recording: starterRecordingMinutes,
		monthly: starterMonthlyMinutes,
		description:
			"Transcribe up to 10 hours each month, including longer recordings.",
	},
	pro: {
		name: "Pro",
		price: `$${(proCents / 100).toFixed(2)}`,
		recording: proRecordingMinutes,
		monthly: proMonthlyMinutes,
		description:
			"Track published clips in Intel Lite. Compare views, engagement and retention.",
	},
};

export function planSummary(href?: "/pricing.html" | "#plans") {
	const plans = [
		{ name: "Trial", price: "$0", monthly: trialMonthlyMinutes },
		offers.starter,
		offers.pro,
	];
	return `<section class="plan-summary" aria-labelledby="membership-heading">
   <div class="summary-title"><h2 id="membership-heading">Memberships</h2>
    ${href ? `<a href="${href}">View plans</a>` : ""}</div>
   ${plans
			.map(
				({ name, price, monthly }) => `<article><h3>${name}</h3>
    <span class="summary-price">${price}${price === "$0" ? "" : " / mo"}</span>
    <small>${monthly / 60} hours of transcription${name === "Pro" ? " + Intel Lite" : ""}</small>
   </article>`,
			)
			.join("")}
   <p class="summary-note">Invited testers get Pro free. Planned monthly prices in USD, plus applicable tax. Transcription hours reset monthly.</p>
 </section>`;
}

export function paidTier(plan: Subscription): PaidTier {
	return plan.plan === "pro" || plan.tier === "pro" ? "pro" : "starter";
}

function capacity(minutes: number, allowance: number, label: string) {
	return `<div class="capacity" style="--fill:${(100 * minutes) / allowance}%"><dt>${label}</dt><dd>${minutes} min</dd></div>`;
}

export const proCrown = `<span class="pro-crown" aria-hidden="true">
	<svg viewBox="0 0 48 36" fill="currentColor">
		<path d="M1 6l13 8L24 0l10 14 13-8-5 23H6z"/>
		<path d="M7 32h34l-1 4H8z" opacity=".7"/>
	</svg>
	<img src="/vodloot.svg" alt="" width="15" height="15">
</span>`;

export function plansIntro() {
	return `<div class="plan-intro"><h1 id="billing-title" tabindex="-1">Choose a plan</h1><p>Every plan includes transcription, ranked highlights, clip editing and video exports. Pro adds Intel Lite.</p></div>`;
}

export function testerAccess() {
	return '<div class="plan-info"><p>Pro · Free tester access</p><p>All features are included during testing. No payment or automatic renewal.</p><a href="#intel">Open Intel Lite</a></div>';
}

export function comparePlans(plan?: Subscription, demo = false, status = "") {
	if (plan?.tester) return testerAccess();
	const local = plan?.mode === "local";
	const paid = plan && paidTier(plan);
	const active = plan && plan.plan !== "trial";
	const pending = plan?.status === "pending";
	const managed =
		active ||
		plan?.status === "past_due" ||
		(!local && plan?.status === "refunded");
	const first =
		pending || managed
			? paid
			: location.hash === "#plans/pro"
				? "pro"
				: "starter";

	function paidAction(tier: PaidTier) {
		const name = offers[tier].name;
		if (demo)
			return `<a class="btn" href="https://127.0.0.1:44174/#plans${tier === "pro" ? "/pro" : ""}">View ${name} in private app</a>`;
		const style = (plan ? tier === first : tier === "pro")
			? "btn primary"
			: "btn";
		if (!plan)
			return `<a class="${style}" href="#plans/${tier === "pro" ? "pro/" : ""}register">Choose ${name}</a>`;
		if ((managed || pending) && tier !== paid) return "";
		if (managed)
			return '<a class="btn primary" href="#settings">Manage subscription</a>';
		if (tier === "pro" && plan.proAvailable === false)
			return '<p class="plan-unavailable">Pro checkout is unavailable. Try again later.</p>';
		const label = local
			? tier === "pro"
				? "Simulate Pro"
				: "Simulate upgrade"
			: pending
				? "Resume Stripe checkout"
				: tier === "pro"
					? "Get Pro with Stripe"
					: "Continue to Stripe";
		return `<button class="${style}" type="button" data-billing="checkout" data-tier="${tier}">${label}</button>`;
	}

	const trialAction = demo
		? '<a class="btn" href="#radar">Open Radar</a>'
		: !plan
			? '<a class="btn" href="#register">Start free</a>'
			: '<a class="btn" href="#radar">Back to Radar</a>';
	const note = demo
		? "This demo has no checkout. Open the private workspace on this computer to test a paid plan."
		: !plan
			? `Private beta · Invitation required. Already have an account? <a href="#plans/${first === "pro" ? "pro/" : ""}login">Sign in to choose a plan</a>.`
			: local
				? "Local simulation · No payment form or charge."
				: "Stripe test mode · No real charges. Use test payment details only.";
	const trial = `<section aria-labelledby="trial-plan">
		<div class="plan-name"><h2 id="trial-plan">Trial</h2>${plan && !active ? "<span>Current plan</span>" : ""}</div>
		<p class="plan-price"><strong>$0</strong> No card required</p>
		<p class="plan-description">Find moments in shorter recordings and save your picks in Vault.</p>
		<dl>${capacity(maxRecordingMinutes, proRecordingMinutes, "Per recording")}${capacity(trialMonthlyMinutes, proMonthlyMinutes, "Per month")}</dl>
		${trialAction}
	</section>`;
	function paidColumn(tier: PaidTier) {
		const offer = offers[tier];
		const flag =
			plan?.plan === tier
				? "Current plan"
				: pending && paid === tier
					? "Pending"
					: "";
		return `<section class="${tier}-plan" aria-labelledby="${tier}-plan">
			<div class="plan-name"><h2 id="${tier}-plan">${offer.name}${tier === "pro" ? proCrown : ""}</h2>${flag ? `<span>${flag}</span>` : ""}</div>
			<p class="plan-price"><strong>${offer.price}</strong> USD / month</p>
			<p class="plan-description">${offer.description}</p>
			<dl>${capacity(offer.recording, proRecordingMinutes, "Per recording")}${capacity(offer.monthly, proMonthlyMinutes, "Per month")}</dl>
			${paidAction(tier)}
		</section>`;
	}
	const starter = paidColumn("starter");
	const pro = paidColumn("pro");
	const testHint =
		plan && !local && !managed
			? '<details class="test-card"><summary>Which card can I use for testing?</summary><p>Use Stripe’s test Visa <code>4242 4242 4242 4242</code>, any future expiration date and a three-digit security code. Use fictional billing details.</p></details>'
			: "";
	const switchNote = pending
		? `<div class="actions"><button type="button" class="btn" data-billing="expire">Change plan</button><span>Close your pending ${offers[paidTier(plan)].name} checkout to choose another plan.</span></div>`
		: managed
			? "<p>To change plans, end your current subscription in Settings. You can choose another plan once your subscription ends.</p>"
			: "";
	return `${status ? `<p class="plan-outcome">${status}</p>` : ""}
	<div class="plan-comparison">${plan ? (first === "pro" ? pro + starter : starter + pro) + trial : pro + starter + trial}</div>
	<div class="plan-info">
	<p>${note}</p>
	${testHint}${switchNote}
	<p>Paid plans renew monthly at the listed price plus applicable tax. Cancel in Settings before renewal. Minutes reset on the first of each month (UTC). Changing plans keeps this month’s usage.</p>
	</div>`;
}
