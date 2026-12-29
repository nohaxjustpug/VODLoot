import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { testTls } from "./test-tls.mjs";

// Only disposable worker process groups and the original workshop sample are used.
const root = await mkdtemp(join(tmpdir(), "firstcut-restart-test-"));
const directory = join(root, "private");
const { cert, key } = testTls(root);
setDefaultCACertificates([
	...getCACertificates(),
	await readFile(cert, "utf8"),
]);
const env = {
	...process.env,
	FIRSTCUT_PRIVATE_ACCOUNTS: "1",
	FIRSTCUT_ACCOUNT_DIR: directory,
};
env.FIRSTCUT_TLS_CERT = cert;
env.FIRSTCUT_TLS_KEY = key;
const jobId = randomUUID();
const email = "restart@example.invalid";
const password = "Workshop recovery drill 45!";
let worker, closed, base, cookie, owner;
let auditOutput = "";
function auditRows() {
	// stdout chunks can end partway through a row. Parse complete lines only.
	return auditOutput
		.split("\n")
		.slice(0, -1)
		.filter((line) => line.startsWith("{"))
		.map((line) => JSON.parse(line));
}
async function start() {
	worker = spawn(
		process.execPath,
		[
			"--input-type=module",
			"-e",
			`
		import {preview} from "vite";
		const server = await preview({preview:{host:"127.0.0.1",port:0},logLevel:"error"});
		process.send(server.httpServer.address().port);
	`,
		],
		{ env, detached: true, stdio: ["ignore", "pipe", "inherit", "ipc"] },
	);
	worker.stdout.setEncoding("utf8");
	worker.stdout.on("data", (chunk) => {
		auditOutput += chunk;
	});
	closed = once(worker, "exit");
	const [port] = await Promise.race([
		once(worker, "message", { signal: AbortSignal.timeout(15000) }),
		closed.then(() => {
			throw Error("Test preview stopped before startup");
		}),
	]);
	base = `https://127.0.0.1:${port}`;
}
async function stop(parentOnly = false) {
	if (!worker || worker.exitCode !== null || worker.signalCode !== null) return;
	process.kill(parentOnly ? worker.pid : -worker.pid, "SIGKILL");
	await closed;
}
function request(path, options = {}) {
	return fetch(base + path, {
		...options,
		signal: AbortSignal.timeout(120000),
		headers: {
			Origin: base,
			...(cookie ? { Cookie: cookie, "X-Firstcut-Account": owner } : {}),
			...options.headers,
		},
	});
}
async function json(path) {
	const response = await request(path);
	assert.equal(response.status, 200);
	return response.json();
}
const usage = async () =>
	(await json("/api/account/session")).usage.usedSeconds;
const outcome = () => json(`/api/transcribe/progress?job=${jobId}`);
try {
	await start();
	const code = execFileSync(
		process.execPath,
		["scripts/account-access.ts", "invite", email],
		{ env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	).trim();
	const registered = await request("/api/account/register", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email, password, code }),
	});
	assert.equal(registered.status, 200);
	cookie = registered.headers.getSetCookie()[0].split(";")[0];
	owner = (await registered.json()).account.id;
	const file = await readFile("examples/clock-workshop.mp4");
	const post = (id = jobId, background = false) =>
		request("/api/transcribe", {
			method: "POST",
			body: file,
			headers: {
				"X-Firstcut-Rights": "confirmed",
				"X-Firstcut-Format": "mp4",
				"X-Firstcut-Job": id,
				...(background ? { "X-Firstcut-Queue": "1" } : {}),
				"X-Firstcut-Project": encodeURIComponent("Workshop recovery"),
			},
		});
	const inflight = post().catch(() => null);
	const until = Date.now() + 30000;
	while ((await usage()) === 0 && Date.now() < until) await delay(10);
	const reserved = await usage();
	assert.equal(reserved, 20, "seconds were reserved before termination");
	assert.equal((await outcome()).stage, "transcribing");
	const temp = join(directory, "recording-work");
	assert.ok((await readdir(temp)).length > 0);
	await stop(true);
	await inflight;
	await start();
	assert.equal((await outcome()).state, "interrupted");
	assert.equal(await usage(), 0);
	assert.deepEqual(await readdir(temp), []);
	const report = () =>
		JSON.parse(
			execFileSync(
				process.execPath,
				["scripts/workspace-backup.ts", "status"],
				{ env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
			),
		);
	assert.equal(report().reservedSeconds, 0);
	assert.ok(
		report().jobs.some(
			(row) => row.status === "interrupted" && row.count === 1,
		),
	);
	const restored = await json("/api/account/recording-jobs");
	assert.equal(restored.jobs[0].state, "interrupted");
	const retry = await post();
	assert.equal(retry.status, 200);
	// Discard the response, as if the browser had lost it. The project must already be durable.
	await retry.arrayBuffer();
	assert.equal((await outcome()).state, "succeeded");
	assert.equal(await usage(), reserved);
	const duplicate = await post();
	assert.equal(duplicate.status, 409);
	await duplicate.arrayBuffer();
	// The server writes its audit on response close. Don't kill it while
	// that event or the buffered stdout write is still pending.
	const auditDeadline = Date.now() + 5000;
	while (
		!auditRows().some(
			(row) => row.event === "recording.import" && row.status === 409,
		)
	) {
		assert.ok(Date.now() < auditDeadline, "Missing duplicate import audit");
		await delay(10);
	}
	await stop();
	await start();
	assert.equal(await usage(), reserved);
	assert.equal((await outcome()).state, "succeeded");
	assert.equal(report().committedSeconds, 20);
	const { projects } = await json("/api/account/projects");
	assert.equal(projects.length, 1);
	assert.equal(projects[0].record.project.id, jobId);
	assert.match(projects[0].record.project.text, /workshop|clock/i);
	assert.equal(projects[0].record.project.status, "queued");
	const rows = auditRows();
	assert.ok(
		rows.every(
			(row) => Object.keys(row).sort().join(",") === "event,status,time",
		),
	);
	for (const secret of [cookie, code, email, password, jobId])
		assert.ok(!auditOutput.includes(secret));
	assert.deepEqual(await readdir(temp), []);
	console.log(
		`PASS real Whisper worker terminated mid-recognition; ${reserved}s released on restart, temporary media removed, authorized retry completed, duplicate refused, charge persisted once.`,
	);

	const ids = Array.from({ length: 3 }, () => randomUUID());
	const jobs = async () => (await json("/api/transcribe/queue")).jobs;
	async function waitFor(predicate) {
		const deadline = Date.now() + 90000;
		while (!predicate(await jobs())) {
			assert.ok(
				Date.now() < deadline,
				"Timed out waiting on background processing",
			);
			await delay(25);
		}
	}
	await Promise.all(
		ids.map(async (id) => assert.equal((await post(id, true)).status, 202)),
	);
	await waitFor(
		(list) =>
			list.filter((j) => j.stage === "transcribing").length === 2 &&
			list.some((j) => j.state === "queued"),
	);
	await stop(true);
	await start();
	await waitFor(
		(list) => list.filter((j) => j.state === "succeeded").length === 3,
	);
	for (const id of ids) {
		const { record } = await json(`/api/account/projects/${id}`);
		assert.equal(record.project.status, "succeeded");
		assert.ok(record.project.moments.length);
	}
	assert.equal(await usage(), 80);
	assert.equal(report().committedSeconds, 80);
	const cancelId = randomUUID();
	assert.equal((await post(cancelId, true)).status, 202);
	await waitFor((list) =>
		list.some((j) => j.id === cancelId && j.stage === "transcribing"),
	);
	assert.equal(await usage(), 100);
	assert.equal(
		(
			await request(`/api/transcribe/queue?job=${cancelId}`, {
				method: "DELETE",
			})
		).status,
		200,
	);
	assert.equal(await usage(), 80);
	assert.equal((await jobs()).find((j) => j.id === cancelId).state, "canceled");
	for (let i = 0; i < 100 && (await readdir(temp)).length; i++) await delay(50);
	assert.deepEqual(await readdir(temp), []);
	console.log(
		"PASS two interrupted workers and one waiting import resumed exactly once, running cancellation released usage and removed media.",
	);
} finally {
	await stop();
	await rm(root, { recursive: true, force: true });
}
