import { request } from "node:https";
import type { Outcome } from "./admin-forms.ts";
import { invitationMessage } from "./invite-message.ts";

export type MailJob = {
	email: string;
	link: string;
	expiresAt: number;
	attempt: string;
};
export type InviteSender = (job: MailJob) => Promise<Outcome>;
type Envelope = { body: string; key: string };
type Receipt = { status: number; id?: unknown };

// Use a verified sender and a monitored Zoho alias. Do not
// infer sender, reply address, destination URLs or headers from form fields.
const support = "support@vodloot.com";
export function invitationSender(
	deliver: (msg: Envelope) => Promise<Receipt>,
): InviteSender {
	return async ({ email, link, expiresAt, attempt }) => {
		if (
			typeof attempt !== "string" ||
			!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
				attempt,
			) ||
			typeof email !== "string" ||
			typeof link !== "string" ||
			!Number.isSafeInteger(expiresAt) ||
			email.length > 254 ||
			!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(
				email,
			) ||
			expiresAt <= Date.now() ||
			expiresAt > Date.now() + 86400000
		)
			return "failed";
		let msg: Envelope;
		try {
			msg = {
				key: `tester-invite/${attempt}`,
				body: JSON.stringify({
					from: "VODLoot <support@vodloot.com>",
					reply_to: support,
					to: [email],
					...invitationMessage(link, expiresAt),
				}),
			};
		} catch {
			return "failed";
		}
		try {
			const receipt = await deliver(msg);
			if (
				[200, 201].includes(receipt.status) &&
				typeof receipt.id === "string" &&
				/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
					receipt.id,
				)
			)
				return "sent";
			// A timeout, ambiguous reply, or idempotency conflict might mean the provider
			// has already sent the invitation. Never repeat or revoke it automatically.
			if (
				[400, 401, 402, 403, 404, 405, 413, 415, 422, 429].includes(
					receipt.status,
				)
			)
				return "failed";
		} catch {
			/* No response text, credentials or bearer links in logs. */
		}
		return "unknown";
	};
}

export function resendSender(
	credential: string,
	socketPath: string,
): InviteSender {
	if (
		!/^re_[a-zA-Z0-9_-]{16,256}$/.test(credential) ||
		!socketPath.startsWith("/")
	)
		throw Error("Verify invitation mail configuration.");
	// The server's restricted socket connects exclusively to api.resend.com:443.
	// The dashboard has no general outbound network permission. TLS authentication
	// and encryption cover the entire connection from this process to Resend.
	return invitationSender(
		({ body, key }) =>
			new Promise<Receipt>((resolve, reject) => {
				const req = request(
					{
						hostname: "api.resend.com",
						servername: "api.resend.com",
						socketPath,
						minVersion: "TLSv1.2",
						rejectUnauthorized: true,
						agent: false,
						method: "POST",
						path: "/emails",
						signal: AbortSignal.timeout(8000),
						headers: {
							"Content-Type": "application/json",
							"Content-Length": Buffer.byteLength(body),
							"Idempotency-Key": key,
							Authorization: `Bearer ${credential}`,
							"User-Agent": "VODLoot/1.0",
						},
					},
					(res) => {
						let size = 0;
						const chunks: Buffer[] = [];
						res.on("error", reject);
						res.on("data", (chunk: Buffer) => {
							size += chunk.length;
							if (size > 8192) res.destroy(Error("Invalid mail receipt."));
							else chunks.push(chunk);
						});
						res.on("end", () => {
							const status = res.statusCode ?? 0;
							if (status !== 200 && status !== 201) return resolve({ status });
							try {
								resolve({
									status,
									id: JSON.parse(Buffer.concat(chunks).toString("utf8")).id,
								});
							} catch {
								reject(Error("Invalid mail receipt."));
							}
						});
					},
				);
				req.on("error", reject);
				req.end(body);
			}),
	);
}
