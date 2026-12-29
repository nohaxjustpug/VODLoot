import { platforms, systems, platformIcon } from "./platforms.ts";
const programs = {
	testers: {
		title: "Test VODLoot",
		heading: "Bring your next <em>rough cut</em>",
		intro:
			"We’re preparing invitations for Windows 11 x64 and Apple silicon Macs. Invited testers get Pro for free, including Intel Lite. No card or subscription required.",
		steps: [
			[
				"Request an invite",
				"Tell us what you usually edit. We’ll review requests as we open each round of testing.",
			],
			[
				"Try a real edit",
				"If invited, connect the app to your account. Use our sample or trim and export a recording you have permission to edit.",
			],
			[
				"Tell us what got in the way",
				"Point out anything Radar missed or that took too long. No public review or promotion required.",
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
		done: "Request sent. If you’re selected, we’ll email you a private link to use within 24 hours. No account has been created.",
		alternative: "Interested in referrals?",
		other: "affiliates",
	},
	affiliates: {
		title: "Affiliate interest list",
		heading: "Show clippers <em>your process</em>",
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
	<h1>${p.heading}</h1><p class="intro">${p.intro}</p>${
		name === "testers"
			? `<details class="compat">
	<summary>Check computer requirements</summary>
	${systems.map((name) => `<p><strong>${platforms[name].system}</strong> · ${platforms[name].requirements} ${platforms[name].safety} <a href="/download.html#${name}">${platforms[name].label} setup guide</a></p>`).join("")}
	<p>Keep at least 4 GiB free after installation, plus room for recordings and exports.</p>
	</details>`
			: ""
	}</section>
	<ol>${p.steps.map(([title, desc], i) => `<li><span class="time">0${i + 1}</span><div><h2>${title}</h2><p>${desc}</p></div></li>`).join("")}</ol>
	<section class="apply"><h2>${p.title}</h2>
	<form name="${name}" method="post" action="/" ${email ? 'data-netlify="true" netlify-honeypot="bot-field"' : "data-preview"}>
	<label hidden>Leave empty <input name="bot-field" tabindex="-1" autocomplete="off"></label>
	<label for="email">Email address</label>
	<input id="email" name="email" type="email" maxlength="254" autocomplete="email" pattern=".+@.+\\..+" title="Include a dot in the domain after the @ sign" required>
	<label for="focus">${p.label}</label>
	<select id="focus" name="focus" required>
	<option value="">Choose one</option>${p.options.map((v) => `<option>${v}</option>`).join("")}</select>
	${
		name === "testers"
			? `<fieldset class="platform-choice"><legend>Which computer will you use?</legend>
	<div class="platform-switch">
	${systems.map((name) => `<label><input type="radio" id="${name}" name="platform" value="${name}" required><span>${platformIcon(name)}${platforms[name].label}</span></label>`).join("")}
	</div>
	${systems.map((name) => `<label class="consent" hidden><input type="checkbox" name="${name}" value="${platforms[name].qualification}" required><span>${platforms[name].confirm}</span></label>`).join("")}
	</fieldset>`
			: ""
	}
	<label class="consent"><input type="checkbox" name="consent" value="${p.consent}" required><span>${p.consent}</span></label>
	<p class="fine">${name === "testers" ? "Use the email you’ll sign up with. " : ""}Reply to opt out at any time. <a href="/privacy.html#interest">How we use your details</a></p>
	<button class="primary" type="submit" disabled>${p.action} <span aria-hidden="true" class="arrow">→</span></button>
	</form>
	<p role="status" tabindex="-1" data-done="${p.done}">${email ? "If the form is unavailable, use the email below." : ""}</p>
	<p class="fine fallback">${fallback}</p>
	<p class="switch">${p.alternative} <a href="/${p.other}.html">${programs[p.other].title}</a></p></section>
	</div>`;
	return { body, title: p.title, description: p.intro };
}
