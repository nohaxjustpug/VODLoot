import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import https, { type RequestOptions } from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import {
	invitationSender,
	type MailJob,
	resendSender,
} from "../deploy/invite-mail.ts";

function invitation(): MailJob {
	return {
		email: "clipper+test@example.invalid",
		link: `https://app.vodloot.com/#tester/${"a".repeat(43)}`,
		expiresAt: Date.now() + 86_400_000,
		attempt: randomUUID(),
	};
}

test("the mail envelope binds one approved recipient, the fixed sender and both invitation versions", async () => {
	const job = {
		...invitation(),
		to: ["other@example.invalid"],
		from: "fake@example.invalid",
		reply_to: "other@example.invalid",
		bcc: "other@example.invalid",
		headers: { "X-Injected": "unused" },
		notes: "private owner note",
	};
	const receipts: string[] = [];
	const send = invitationSender(async ({ body }) => {
		receipts.push(body);
		return { status: 200, id: randomUUID() };
	});
	assert.equal(await send(job), "sent");
	assert.equal(receipts.length, 1);
	const message = JSON.parse(receipts[0]);
	assert.deepEqual(Object.keys(message).sort(), [
		"from",
		"html",
		"reply_to",
		"subject",
		"text",
		"to",
	]);
	assert.equal(message.from, "VODLoot <support@vodloot.com>");
	assert.equal(message.reply_to, "support@vodloot.com");
	assert.deepEqual(message.to, [job.email]);
	assert.match(message.subject, /VODLoot/);
	assert.doesNotMatch(message.subject, /[\r\n]/);
	assert.doesNotMatch(
		receipts[0],
		/other@|fake@|private owner note|X-Injected/,
	);
	for (const part of [message.text, message.html]) {
		assert.ok(part.includes(job.link));
		assert.match(part, /24 hours/);
		assert.match(part, /Share with owner/);
	}
});

test("provider idempotency keys are stable per attempt and independent of the recipient and invitation token", async () => {
	const job = invitation();
	const replacement = { ...job, attempt: randomUUID() };
	const attempts: { key: string; body: string }[] = [];
	const send = invitationSender(async (msg) => {
		attempts.push(msg);
		return { status: 201, id: randomUUID() };
	});
	for (const input of [job, job, replacement])
		assert.equal(await send(input), "sent");
	assert.equal(attempts.length, 3);
	assert.deepEqual(attempts[0], attempts[1]);
	assert.equal(attempts[0].key, `tester-invite/${job.attempt}`);
	assert.equal(attempts[2].key, `tester-invite/${replacement.attempt}`);
	assert.notEqual(attempts[0].key, attempts[2].key);
});

test("reject malformed recipient, header, expiry and link inputs before transport", async () => {
	const job = invitation();
	let calls = 0;
	const send = invitationSender(async () => {
		calls++;
		return { status: 200, id: randomUUID() };
	});
	for (const invalid of [
		{ email: `${job.email}\r\nBcc: other@example.invalid` },
		{ email: `${job.email}\n` },
		{ email: `${job.email},other@example.invalid` },
		{ email: `Name <${job.email}>` },
		{ email: `\0${job.email}` },
		{ email: `${"x".repeat(250)}@example.invalid` },
		{ attempt: `${job.attempt}\r\nAuthorization: injected` },
		{ attempt: `\r\n${job.attempt.slice(2)}` },
		{ attempt: "" },
		{ link: job.link.replace("app.", "untrusted.") },
		{ link: `${job.link}\r\n` },
		{ expiresAt: Date.now() - 1 },
		{ expiresAt: Date.now() + 90_000_000 },
		{ expiresAt: Number.NaN },
	])
		assert.equal(await send({ ...job, ...invalid }), "failed");
	assert.equal(calls, 0);
});

test("only explicit provider acceptances with message IDs mark invitations sent", async () => {
	for (const status of [200, 201]) {
		for (const id of [
			undefined,
			null,
			1234,
			"",
			"malformed",
			`${randomUUID()}\r\n`,
		])
			assert.equal(
				await invitationSender(async () => ({ status, id }))(invitation()),
				"unknown",
			);
		assert.equal(
			await invitationSender(async () => ({ status, id: randomUUID() }))(
				invitation(),
			),
			"sent",
		);
	}
	for (const status of [400, 401, 402, 403, 404, 405, 413, 415, 422, 429])
		assert.equal(
			await invitationSender(async () => ({ status }))(invitation()),
			"failed",
		);
	for (const status of [0, 202, 204, 302, 408, 409, 500, 502, 503, 504])
		assert.equal(
			await invitationSender(async () => ({ status, id: randomUUID() }))(
				invitation(),
			),
			"unknown",
		);
});

test("transport errors return an uncertain outcome without retrying or exposing provider details", async () => {
	let calls = 0;
	const send = invitationSender(async () => {
		calls++;
		throw Error("private diagnostic");
	});
	assert.equal(await send(invitation()), "unknown");
	assert.equal(calls, 1);
});

test("reject malformed API authorization and relative socket paths", () => {
	const key = `re_${"z".repeat(28)}`;
	for (const value of [
		"",
		"re_short",
		`${key}\n`,
		`${key}\r\nBcc: other@example.invalid`,
		`Bearer ${key}`,
	])
		assert.throws(() => resendSender(value, "/missing/test.sock"), {
			message: "Verify invitation mail configuration.",
		});
	assert.throws(() => resendSender(key, "test.sock"), {
		message: "Verify invitation mail configuration.",
	});
});

test("Resend uses the restricted socket, authenticated TLS and bounded receipts with no live transport", async (t) => {
	const key = `re_${"z".repeat(28)}`;
	const socket = "/missing/fixture-no-mail.sock";
	const job = invitation();
	const requests: { options: RequestOptions; body: string }[] = [];
	let status = 200;
	let responseBody = JSON.stringify({ id: randomUUID() });
	const transport = t.mock.method(
		https,
		"request",
		(options: RequestOptions, respond: (stream: PassThrough) => void) => {
			const req = new PassThrough();
			req.once("data", (chunk: Buffer) => {
				requests.push({ options, body: chunk.toString("utf8") });
				const res = Object.assign(new PassThrough(), { statusCode: status });
				respond(res);
				res.end(responseBody);
			});
			return req;
		},
	);
	syncBuiltinESMExports();
	try {
		const send = resendSender(key, socket);
		assert.equal(await send(job), "sent");
		const [{ options, body }] = requests;
		assert.equal(options.hostname, "api.resend.com");
		assert.equal(options.servername, "api.resend.com");
		assert.equal(options.socketPath, socket);
		assert.equal(options.method, "POST");
		assert.equal(options.path, "/emails");
		assert.equal(options.minVersion, "TLSv1.2");
		assert.equal(options.rejectUnauthorized, true);
		assert.equal(options.agent, false);
		assert.ok(options.signal instanceof AbortSignal);
		assert.deepEqual(options.headers, {
			"Content-Type": "application/json",
			"Content-Length": Buffer.byteLength(body),
			"Idempotency-Key": `tester-invite/${job.attempt}`,
			Authorization: `Bearer ${key}`,
			"User-Agent": "VODLoot/1.0",
		});
		assert.ok(!body.includes(key));
		responseBody = "bad JSON";
		assert.equal(await send(invitation()), "unknown");
		responseBody = JSON.stringify({
			id: randomUUID(),
			padding: "x".repeat(8192),
		});
		assert.equal(await send(invitation()), "unknown");
		status = 422;
		responseBody = "private diagnostic";
		assert.equal(await send(invitation()), "failed");
		assert.equal(requests.length, 4);
	} finally {
		transport.mock.restore();
		syncBuiltinESMExports();
	}
});
