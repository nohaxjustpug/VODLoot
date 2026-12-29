const testerLink = /^https:\/\/app\.vodloot\.com\/#tester\/[A-Za-z0-9_-]{43}$/;
const support = "https://vodloot.com/support";
const subject = "Your VODLoot beta invitation";
const welcome = "You’re invited to test VODLoot";
const benefit =
	"You get free Pro and Intel Lite during testing. No card or automatic renewal.";
const signup =
	"While signed out, use this email address and a new password of 12 to 128 characters.";
const action = "Create account";
const privacy =
	"This one-time link only works with your invited email. Keep it private.";
const help =
	"Link expired? Reply to support@vodloot.com for a new one. Never share your link, password or device code.";
const steps = [
	{
		title: "1. Download and install",
		copy: [
			"Under Desktop, download your installer. Select Check downloaded file and choose the saved file.",
			"If the file doesn’t match or you see a security warning or administrator prompt, stop. Leave protections on and contact support.",
			"Windows 11 x64 · Run the EXE, follow Setup and open VODLoot Beta from Start.",
			"Mac (Apple silicon, macOS 14 or later) · Open the DMG, drag VODLoot to Applications, eject the DMG and open VODLoot.",
		],
	},
	{
		title: "2. Connect your computer",
		copy: [
			"Choose License → Connect account in VODLoot. Sign in if prompted. Check your email address and match the codes in the app and browser before clicking Approve this device within 10 minutes. Look for Tester · Free Pro in the app.",
		],
	},
	{
		title: "3. Tell us how it went",
		copy: [
			"What helped you find a clip? What slowed you down? Feedback is optional. Open Settings → Write feedback, answer a question and select Share with owner.",
		],
	},
];

/** Render only trusted copy, a validated first-party invitation and the issuer’s deadline. */
export function invitationMessage(link: string, expiresAt: number) {
	if (
		typeof link !== "string" ||
		!testerLink.test(link) ||
		!Number.isSafeInteger(expiresAt) ||
		expiresAt <= 0 ||
		expiresAt > 8_640_000_000_000_000
	)
		throw new Error("Invalid tester invitation.");

	const deadline = new Date(expiresAt).toUTCString().slice(5, -4);
	const expiry = `Your link expires in 24 hours (${deadline} UTC).`;
	const text = [
		welcome,
		benefit,
		signup,
		`${action}\n${link}`,
		`${expiry} ${privacy}`,
		...steps.map(({ title, copy }) => [title, ...copy].join("\n\n")),
		`${help}\nVODLoot support\n${support}`,
	].join("\n\n");

	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${subject}</title>
</head>
<body style="margin:0;background:#0B0B0D;color:#F5F5F7">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#0B0B0D">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;text-align:left">
<tr><td style="padding:24px;font:bold 19px/24px Menlo,Consolas,monospace;color:#B69BFF">VODLoot</td></tr>
<tr><td bgcolor="#161619" style="padding:24px;font:16px/24px Arial,sans-serif;color:#F5F5F7">
<h1 style="font-size:26px;line-height:32px;margin:0 0 12px">${welcome}</h1>
<p style="margin:0 0 12px">${benefit}</p>
<p style="margin:0 0 20px">${signup}</p>
<a href="${link}" style="display:inline-block;background:#B69BFF;color:#0B0B0D;border:12px solid #B69BFF;border-radius:7px;padding:0 8px;text-decoration:none;font-weight:bold">${action}</a>
<p style="margin:16px 0 4px;font-weight:bold">${expiry}</p>
<p style="margin:0;color:#C8C8D0">${privacy}</p>
</td></tr>
${steps
	.map(
		({
			title,
			copy,
		}) => `<tr><td style="padding:20px 24px;border-bottom:1px solid #303035;color:#D9D9E0;font:16px/24px Arial,sans-serif">
<h2 style="margin:0;color:#F5F5F7;font-size:18px;line-height:24px">${title}</h2>
${copy.map((p) => `<p style="margin:10px 0 0">${p}</p>`).join("\n")}
</td></tr>`,
	)
	.join("\n")}
<tr><td style="padding:20px 24px;color:#C8C8D0;font:15px/22px Arial,sans-serif">
<p style="margin:0">${help}</p>
<a href="${support}" style="display:inline-block;color:#B69BFF;padding:12px 0">Contact VODLoot support</a>
</td></tr></table>
</td></tr></table>
</body></html>`;
	return { subject, html, text };
}
