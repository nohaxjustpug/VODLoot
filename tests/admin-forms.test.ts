import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {
	chmodSync,
	linkSync,
	lstatSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { openForms, type RequestRow } from "../deploy/admin-forms.ts";
import { programPage } from "../marketing/programs.ts";

const secret = randomBytes(32).toString("hex");
const site_id = "020fb7f0-ed32-4da9-802f-f86cc8142e89";
const data = {
	email: "  Editor+test@EXAMPLE.invalid ",
	consent: "Email me about testing VODLoot and my invitation.",
	focus: "Gaming & streams",
	platform: "mac",
	mac: "apple-silicon",
	"bot-field": "",
};
const tester = {
	id: "1234567890abcdef12345678",
	created_at: "2025-01-31T16:10:20.123Z",
	form_id: "6b31d7d1d8797993a89a9e03",
	form_name: "testers",
	site_url: "https://vodloot.com",
	data,
};
const affiliate = {
	id: "1234567890abcdef12345679",
	created_at: "2025-02-01T16:10:20Z",
	form_id: "6b31d7d1d8797993a89a9dfc",
	form_name: "affiliates",
	site_id,
	data: {
		email: data.email,
		consent: "Email me about the VODLoot affiliate program.",
		focus: "Discord",
	},
};

function signature(raw: Buffer, claims = {}, header = {}, signingKey = secret) {
	const part = (obj: unknown) =>
		Buffer.from(JSON.stringify(obj)).toString("base64url");
	const preamble = part({ alg: "HS256", typ: "JWT", ...header });
	const body = part({
		iss: "netlify",
		sha256: createHash("sha256").update(raw).digest("hex"),
		...claims,
	});
	const input = `${preamble}.${body}`;
	return (
		input +
		"." +
		createHmac("sha256", signingKey).update(input).digest("base64url")
	);
}

function file(t: TestContext) {
	const dir = mkdtempSync(join(tmpdir(), "vodloot-form-test-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return join(dir, "forms.sqlite");
}

function setup(t: TestContext, path = file(t), signingKey = secret) {
	const db = openForms(path, signingKey);
	t.after(() => db.close());
	function deliver(record: unknown) {
		const raw = Buffer.from(`${JSON.stringify(record, null, 2)}\n`);
		db.ingest(raw, signature(raw, {}, {}, signingKey));
	}
	return { ...db, deliver, path };
}

function patch({ id, version, review, sentAt, followedUp, notes }: RequestRow) {
	return { id, version, review, sentAt, followedUp, notes };
}

test("only verified raw signed payloads are parsed, with the configured issuer, key and algorithm", (t) => {
	const db = setup(t);
	const raw = Buffer.from(JSON.stringify(tester));
	const valid = signature(raw);
	const [head, body, proof] = valid.split(".");
	const malformed = Buffer.from('{"data": "private@invalid.example"');
	assert.throws(() => db.ingest(malformed, valid), { status: 401 });
	assert.throws(
		() => db.ingest(Buffer.concat([raw, Buffer.from(" ")]), valid),
		{ status: 401 },
	);
	for (const sig of [
		"",
		"x".repeat(4097),
		`${valid}.`,
		`${valid}=`,
		`${head}.${body}.`,
		`${head}.${body}.${proof.slice(0, -3)}`,
		signature(raw, {}, {}, "incorrect"),
		signature(raw, { iss: "other" }),
		signature(raw, { sha256: "wrong" }),
		signature(raw, { exp: 1 }),
		signature(raw, { nbf: Math.ceil(Date.now() / 1000) + 60 }),
		signature(raw, {}, { alg: "none" }),
		signature(raw, {}, { alg: "HS512" }),
		signature(raw, {}, { crit: ["unknown"] }),
	]) {
		assert.throws(() => db.ingest(raw, sig), { status: 401 });
	}
	assert.throws(() => db.ingest(malformed, signature(malformed)), {
		status: 400,
		message: "Invalid request details.",
	});
	const huge = Buffer.alloc(65537);
	assert.throws(() => db.ingest(huge, signature(huge)), { status: 413 });
	assert.deepEqual(db.list(), { lastReceived: null, requests: [] });
	db.ingest(raw, valid);
	assert.ok(db.list().lastReceived);
	assert.equal(db.list().requests.length, 1);
});

test("strict site, form, payload and spam checks leave the inbox and receive time untouched", (t) => {
	const db = setup(t);
	for (const discard of [
		{ spam: true },
		{ verified: false },
		{ state: "spam" },
		{ data: { ...data, "bot-field": "filled" } },
	])
		db.deliver({ ...tester, ...discard });
	for (const bad of [
		null,
		[],
		{ payload: { ...tester }, site_id: "another" },
		...[
			{ form_name: "affiliates" },
			{ form_id: "unapproved" },
			{ form_id: undefined },
			{ site_id: "other" },
			{ site_url: "https://vodloot.com.example.invalid" },
			{ id: [] },
			{ created_at: "not a date" },
			{ created_at: new Date(Date.now() + 3600000).toISOString() },
			{ data: undefined },
			{ data: [] },
			{ data: { ...data, "form-name": "affiliates" } },
			...[
				"x",
				[],
				"a@b",
				"<b>@a.b",
				"test@host.invalid\r\nextra",
				`${"a".repeat(255)}@host.invalid`,
			].map((email) => ({ data: { ...data, email } })),
		].map((overrides) => ({ ...tester, ...overrides })),
	]) {
		assert.throws(() => db.deliver(bad), { status: 400 });
	}
	assert.throws(() => db.seed([tester, { ...affiliate, site_id: "foreign" }]), {
		status: 400,
	});
	assert.deepEqual(db.list(), { lastReceived: null, requests: [] });
});

test("keeps only the minimal approved values, independent tester and affiliate consent and program-specific compatibility", (t) => {
	const db = setup(t);
	for (const record of [tester, affiliate]) {
		const body = programPage(record === tester ? "testers" : "affiliates").body;
		assert.ok(body.includes(`name="consent" value="${record.data.consent}"`));
	}
	const injected = "DO_NOT_STORE_THIS";
	db.deliver({
		payload: {
			...tester,
			site_id,
			ip: injected,
			data: {
				...data,
				focus: "Gaming &amp; streams",
				notes: injected,
				arbitrary: injected,
				review: "approved",
				sentAt: 1,
			},
		},
	});
	db.deliver({ ...affiliate, data: { ...data, ...affiliate.data } });
	const [second, first] = db.list().requests;
	assert.deepEqual(first, {
		id: first.id,
		version: 1,
		program: "testers",
		email: "editor+test@example.invalid",
		createdAt: Date.parse(tester.created_at),
		focus: "Gaming & streams",
		platform: "mac",
		system: "apple-silicon",
		consent: true,
		review: "new",
		sentAt: null,
		followedUp: false,
		notes: "",
	});
	assert.deepEqual(second, {
		...first,
		id: second.id,
		createdAt: Date.parse(affiliate.created_at),
		program: "affiliates",
		focus: "Discord",
		platform: "",
		system: "",
	});
	assert.notEqual(first.id, second.id);
	assert.notEqual(first.id, tester.id);
	assert.equal(readFileSync(db.path).includes(injected), false);
	assert.equal(readFileSync(db.path).includes(secret), false);
	db.seed([
		{
			...tester,
			id: "pc",
			data: {
				...data,
				email: "pc@example.invalid",
				platform: "windows",
				windows: "11-x64",
			},
		},
		{
			...tester,
			id: "legacy",
			data: { email: "old@example.invalid", focus: injected },
		},
		{
			...tester,
			id: "other",
			data: {
				...data,
				email: "other@example.invalid",
				mac: injected,
				consent: affiliate.data.consent,
			},
		},
		{
			...affiliate,
			id: "other-2",
			data: { ...data, email: "other@example.invalid" },
		},
	]);
	const pc = db
		.list()
		.requests.find((row) => row.email === "pc@example.invalid");
	assert.equal(pc?.system, "11-x64");
	assert.equal(pc?.platform, "windows");
	const unknown = db.list().requests.filter((row) => !row.consent);
	assert.equal(unknown.length, 3);
	assert.ok(unknown.every((row) => !row.system));
	assert.equal(readFileSync(db.path).includes(injected), false);
	for (const row of unknown) {
		for (const changes of [
			{ review: "approved" },
			{ sentAt: Date.now() },
			{ followedUp: true },
		])
			assert.throws(() => db.update({ ...patch(row), ...changes }), {
				status: 400,
			});
		db.update({ ...patch(row), review: "do-not-contact" });
	}
});

test("oldest backfill wins and repeated events or new submissions cannot rewrite reviews or dates", (t) => {
	const path = file(t);
	const initial = openForms(path, secret);
	const later = {
		...tester,
		id: "fresh",
		created_at: affiliate.created_at,
		data: {
			...data,
			email: "editor+test@example.invalid",
			platform: "windows",
			windows: "11-x64",
		},
	};
	initial.seed([later, tester]);
	assert.equal(initial.list().lastReceived, null);
	const [row] = initial.list().requests;
	assert.equal(row.platform, "mac");
	const updates = {
		review: "approved",
		notes: "A short note.\nFollow up next week.",
		sentAt: Date.now(),
		followedUp: true,
	};
	initial.update({ ...patch(row), ...updates });
	initial.close();
	const db = setup(t, path);
	db.deliver(tester);
	db.deliver(later);
	db.deliver({
		...later,
		data: { ...data, email: "different@example.invalid" },
	});
	assert.equal(db.list().lastReceived, null);
	db.deliver({ ...later, id: "another" });
	const received = db.list().lastReceived;
	assert.ok(received);
	db.seed([tester, later]);
	assert.deepEqual(db.list(), {
		lastReceived: received,
		requests: [{ ...row, version: 2, ...updates }],
	});
});

test("validates all owner edits and protects against stale updates or removals from a second device", (t) => {
	const db = setup(t);
	const other = setup(t, db.path);
	db.seed([tester]);
	const [row] = other.list().requests;
	const base = patch(row);
	for (const malformed of [
		null,
		{},
		row,
		{ ...base, remove: true },
		...[
			{ version: "1" },
			{ id: 1 },
			{ email: "other@example.invalid" },
			{ review: "invited" },
			{ consent: true },
			{ sentAt: "today" },
			{ sentAt: -1 },
			{ sentAt: Date.now() + 3600000 },
			{ sentAt: 1.1 },
			{ followedUp: 1 },
			{ notes: "a".repeat(1001) },
			{ notes: "\0" },
			{ review: "do-not-contact", sentAt: Date.now() },
			{ review: "declined", followedUp: true },
		].map((change) => ({ ...base, ...change })),
	]) {
		assert.throws(() => db.update(malformed), { status: 400 });
	}
	db.update({ ...base, review: "waitlist", notes: "a".repeat(1000) });
	assert.throws(() => other.update(base), { status: 409 });
	assert.throws(() => other.update({ id: base.id, version: 1, remove: true }), {
		status: 409,
	});
	const taken = other.list().requests[0];
	assert.equal(taken.review, "waitlist");
	other.update({
		...patch(taken),
		review: "approved",
		sentAt: Date.now(),
		followedUp: true,
	});
	const previous = db.list().requests[0];
	db.update({ ...patch(previous), review: "do-not-contact" });
	assert.deepEqual(other.list().requests, [
		{ ...previous, review: "do-not-contact", version: 4 },
	]);
});

test("a removal erases the contact and note, blocks old deliveries after key rotation, and permits a fresh opt-in", (t) => {
	const path = file(t);
	const initial = openForms(path, secret);
	initial.seed([tester]);
	const [row] = initial.list().requests;
	const notes = "FORGET_THIS_NOTE";
	initial.update({ ...patch(row), notes });
	initial.update({ id: row.id, version: 2, remove: true });
	initial.close();
	const fileData = readFileSync(path);
	for (const value of [row.email, notes, tester.id])
		assert.ok(!fileData.includes(value));
	const db = setup(t, path, randomBytes(32).toString("hex"));
	assert.throws(() => db.update(patch(row)), { status: 409 });
	db.deliver(tester);
	db.seed([{ ...tester, id: "missed-old-record" }]);
	const later = new Date(Date.now() + 1000).toISOString();
	db.deliver({
		...tester,
		id: "no-consent",
		created_at: later,
		data: { ...data, consent: "yes" },
	});
	assert.deepEqual(db.list(), { lastReceived: null, requests: [] });
	db.deliver(affiliate);
	db.deliver({ ...tester, id: "new-consent", created_at: later });
	const [fresh, other] = db.list().requests;
	assert.equal(other.program, "affiliates");
	assert.equal(fresh.program, "testers");
	assert.notEqual(fresh.id, row.id);
	assert.equal(fresh.notes, "");
	assert.equal(fresh.review, "new");
});

test("requires a strong configured signing key and private, unlinked storage", (t) => {
	const path = file(t);
	assert.throws(() => openForms(path, "short"), { status: 500 });
	assert.throws(() => openForms(path, `${secret}\n`), { status: 500 });
	const db = openForms(path, secret);
	db.close();
	assert.equal(lstatSync(path).mode & 0o777, 0o600);
	chmodSync(path, 0o644);
	assert.throws(() => openForms(path, secret), { status: 500 });
	chmodSync(path, 0o600);
	symlinkSync(path, `${path}-link`);
	assert.throws(() => openForms(`${path}-link`, secret), { status: 500 });
	writeFileSync(`${path}-journal`, "", { mode: 0o644 });
	chmodSync(`${path}-journal`, 0o644);
	assert.throws(() => openForms(path, secret), { status: 500 });
	chmodSync(`${path}-journal`, 0o600);
	linkSync(path, `${path}-alias`);
	assert.throws(() => openForms(path, secret), { status: 500 });
});
