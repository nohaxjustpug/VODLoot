import assert from "node:assert/strict";
import test from "node:test";
import { invitationMessage } from "../deploy/invite-message.ts";

const token = Buffer.alloc(32, 251).toString("base64url");
const link = `https://app.vodloot.com/#tester/${token}`;
const deadline = Date.UTC(2027, 0, 10, 4, 19, 59, 444);

test("both invitation versions contain the exact link, issuer deadline and current beta instructions", () => {
	const { subject, text, html } = invitationMessage(link, deadline);
	assert.match(subject, /VODLoot beta invitation/);
	assert.ok(!subject.includes(token));
	for (const body of [text, html]) {
		assert.equal(body.split(link).length, 2);
		for (const term of [
			"one-time",
			"invited email",
			"24 hours",
			"10 Jan 2027 04:19:59 UTC",
			"Create account",
			"12 to 128 characters",
			"Desktop",
			"Check downloaded file",
			"security warning",
			"administrator prompt",
			"Windows 11 x64",
			"EXE",
			"Apple silicon",
			"macOS 14",
			"Applications",
			"DMG",
			"License → Connect account",
			"Approve this device",
			"10 minutes",
			"Tester · Free Pro",
			"Intel Lite",
			"No card",
			"Settings → Write feedback",
			"Share with owner",
			"Link expired?",
			"https://vodloot.com/support",
		])
			assert.ok(body.includes(term), `Missing ${term}`);
	}
});

test("the invitation has no remote assets, tracking links or private dashboard details", () => {
	const { text, html } = invitationMessage(link, deadline);
	assert.doesNotMatch(html, /<(?:img|script|form|iframe|object|link)\b|url\(/i);
	assert.deepEqual(
		Array.from(html.matchAll(/href="([^"]+)"/g), ([, href]) => href),
		[link, "https://vodloot.com/support"],
	);
	assert.doesNotMatch(
		text + html,
		/admin\.vodloot|127\.0\.0\.1|localhost|#owner|\bTerminal\b/i,
	);
});

test("untrusted destinations and malformed bearer links cannot be interpolated or logged", () => {
	for (const invalid of [
		link.replace("https", "http"),
		link.replace("app.", "admin."),
		link.replace(".com/", ".com.example.invalid/"),
		link.replace(".com/", ".com@example.invalid/"),
		link.replace("/#tester/", "/?token="),
		link.replace("#tester", "#recover"),
		link.slice(0, -1),
		`${link}x`,
		`${link}\n`,
		`${link}?utm_source=email`,
		`${link}"><script>`,
		link.replace(token, "~".repeat(43)),
		[link] as unknown as string,
	]) {
		assert.throws(() => invitationMessage(invalid, deadline), {
			message: "Invalid tester invitation.",
		});
	}
});

test("an invalid expiry is rejected instead of inventing a deadline", () => {
	for (const invalid of [
		NaN,
		Infinity,
		-1,
		0,
		1.25,
		Number.MAX_SAFE_INTEGER,
		"123" as unknown as number,
	]) {
		assert.throws(() => invitationMessage(link, invalid), {
			message: "Invalid tester invitation.",
		});
	}
});
