const programs = {
	testers: {
		title: "Test VODLoot",
		heading: "Bring your next <em>rough cut.</em>",
		intro:
			"Try Pro for free during the private beta. Help us spot the moments Radar misses and the parts of editing that still take too long.",
		steps: [
			[
				"Request an invite",
				"Tell us what you usually edit. We’ll review requests as we open each round of testing.",
			],
			[
				"Try a real edit",
				"If selected, use our sample or a recording you have permission to edit. Pick a highlight, trim it and try an export.",
			],
			[
				"Tell us what got in the way",
				"Honest feedback helps. No card, public review or promotion required.",
			],
		],
		label: "What do you usually clip?",
		options: [
			"Gaming & streams",
			"Podcasts & interviews",
			"Sports & events",
			"Other videos",
			"I’m just starting",
		],
		consent: "Email me about testing VODLoot and my invitation.",
		action: "Request an invite",
		done: "Request sent. If you’re selected, we’ll email you a private invitation. No account has been created.",
		alternative: "Interested in referrals?",
		other: "affiliates",
	},
	affiliates: {
		title: "Affiliate interest list",
		heading: "Show clippers <em>your process.</em>",
		intro:
			"We’re planning a referral program for creators who teach editing, run clipping communities or share their own workflow.",
		steps: [
			[
				"Tell us where you share",
				"Choose the channel where you reach other editors. Keep your profile and audience stats private for now.",
			],
			[
				"Review the offer first",
				"If the program opens, we’ll email the details. Rates, eligibility and payout terms haven’t been set.",
			],
			[
				"Decide later",
				"Joining this list doesn’t enroll you as a partner. There are no referral codes or commissions yet.",
			],
		],
		label: "Where do you reach other clippers?",
		options: [
			"YouTube",
			"TikTok",
			"Instagram",
			"Discord",
			"Twitch",
			"Newsletter",
			"Another channel",
		],
		consent: "Email me about the VODLoot affiliate program.",
		action: "Join the interest list",
		done: "Interest sent. If the program opens, we’ll email the details.",
		alternative: "Want to try VODLoot?",
		other: "testers",
	},
} as const;

export type Program = keyof typeof programs;
export function programPage(name: Program, email?: string) {
	const p = programs[name];
	const fallback = email
		? `Email <a href="mailto:${email}?subject=${encodeURIComponent(p.title)}">${email}</a> about ${name === "testers" ? "testing" : "affiliates"}.`
		: "Local preview only. No information will be sent.";
	const body = `<div class="page program">
	<section><p class="mono light">${name === "testers" ? "Private beta" : "Future affiliates"}</p>
	<h1>${p.heading}</h1><p class="intro">${p.intro}</p></section>
	<ol>${p.steps.map(([title, desc], i) => `<li><span class="time">0${i + 1}</span><div><h2>${title}</h2><p>${desc}</p></div></li>`).join("")}</ol>
	<section class="apply"><h2>${p.title}</h2>
	<form name="${name}" method="post" action="/" ${email ? 'data-netlify="true" netlify-honeypot="bot-field"' : "data-preview"}>
	<label hidden>Leave empty <input name="bot-field" tabindex="-1" autocomplete="off"></label>
	<label for="email">Email address</label>
	<input id="email" name="email" type="email" maxlength="254" autocomplete="email" required>
	<label for="focus">${p.label}</label>
	<select id="focus" name="focus" required>
	<option value="">Choose one</option>${p.options.map((v) => `<option>${v}</option>`).join("")}</select>
	<label class="consent"><input type="checkbox" name="consent" value="${p.consent}" required><span>${p.consent}</span></label>
	<p class="fine">Reply to opt out at any time. <a href="/privacy.html#interest">How we use your details</a></p>
	<button class="primary" type="submit" disabled>${p.action} <span aria-hidden="true" class="arrow">→</span></button>
	</form>
	<p role="status" tabindex="-1" data-done="${p.done}">${email ? "If the form is unavailable, use the email below." : ""}</p>
	<p class="fine fallback">${fallback}</p>
	<p class="switch">${p.alternative} <a href="/${p.other}.html">${programs[p.other].title}</a></p></section>
	</div>`;
	return { body, title: p.title, description: p.intro };
}
