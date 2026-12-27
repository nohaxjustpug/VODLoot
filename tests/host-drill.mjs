// Run after build and speech setup, for example:
// FIRSTCUT_WORKERS=1 FIRSTCUT_THREADS=2 node tests/host-drill.mjs
// On Linux set TMPDIR to a verified encrypted location and install espeak-ng
// and procps. On macOS use FileVault and the Samantha voice. All accounts,
// recordings and keys are disposable and remain on this host.
// Turnaround runs from upload start to the durable project commit, excluding
// setup and polling delay. Read timings include the response body and JSON parse.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { workerCount } from "../server/queue-store.ts";
import { testTls } from "./test-tls.mjs";

const durations =
	process.env.FIRSTCUT_TEST_LONG === "1"
		? [1800, 1800, 60, 45, 30, 20]
		: [120, 90, 60, 45, 30, 20];
process.env.FIRSTCUT_THREADS ??= "2";
const round = (value) => Number(value.toFixed(1));
function summarize(values) {
	assert.ok(values.length);
	const sorted = [...values].sort((a, b) => a - b);
	const quantile = (fraction) =>
		round(sorted[Math.ceil(sorted.length * fraction) - 1]);
	return {
		samples: sorted.length,
		median: quantile(0.5),
		p95: quantile(0.95),
		max: quantile(1),
	};
}

// Generate a single original interview. Staggered extracts have different content,
// including pauses and natural sentence boundaries, without repeating a short loop.
async function recordings(root) {
	const story = "tests/fixtures/host-story.txt";
	const wav = join(root, "interview.wav");
	if (process.platform === "darwin") {
		const aiff = join(root, "interview.aiff");
		execFileSync(
			"/usr/bin/say",
			["-v", "Samantha", "-r", "145", "-f", story, "-o", aiff],
			{ timeout: 60000 },
		);
		execFileSync(
			"/usr/bin/afconvert",
			["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", aiff, wav],
			{ timeout: 60000 },
		);
	} else {
		execFileSync(
			"espeak-ng",
			["-v", "en-us", "-s", "145", "-f", story, "-w", wav],
			{ timeout: 60000 },
		);
	}
	// Only parse our fixed local synthesizer's mono 16-bit WAV output.
	const bytes = await readFile(wav);
	const format = bytes.indexOf("fmt ");
	const start = bytes.indexOf("data") + 8;
	assert.ok(format >= 12 && start > format);
	assert.equal(bytes.readUInt16LE(format + 10), 1);
	assert.equal(bytes.readUInt16LE(format + 22), 16);
	const rate = bytes.readUInt32LE(format + 12);
	const samples = bytes.readUInt32LE(start - 4) / 2;
	assert.ok(
		rate >= 16000 &&
			samples >= rate * 120 &&
			start + samples * 2 <= bytes.length,
	);
	return durations.map((seconds, i) => {
		const offset = Math.floor(
			((seconds * rate > samples ? samples : samples - rate * seconds) * i) /
				(durations.length - 1),
		);
		const audio = Buffer.alloc(44 + 32000 * seconds);
		audio.write("RIFF");
		audio.writeUInt32LE(audio.length - 8, 4);
		audio.write("WAVEfmt ", 8);
		audio.writeUInt32LE(16, 16);
		audio.writeUInt16LE(1, 20);
		audio.writeUInt16LE(1, 22);
		audio.writeUInt32LE(16000, 24);
		audio.writeUInt32LE(32000, 28);
		audio.writeUInt16LE(2, 32);
		audio.writeUInt16LE(16, 34);
		audio.write("data", 36);
		audio.writeUInt32LE(audio.length - 44, 40);
		for (let j = 0; j < seconds * 16000; j++) {
			const sample = (offset + Math.floor((j * rate) / 16000)) % samples;
			audio.writeInt16LE(bytes.readInt16LE(start + sample * 2), 44 + j * 2);
		}
		return audio;
	});
}

// RSS includes the preview and test harness in the same Node process. Sum direct
// children separately (shared pages can be counted twice). Ignore ps itself.
async function memory() {
	const rows = await new Promise((resolve, reject) => {
		const child = execFile(
			"/bin/ps",
			["-axo", "pid=,ppid=,rss="],
			{ timeout: 5000 },
			(error, text) => {
				if (error) return reject(error);
				resolve(
					text
						.trim()
						.split("\n")
						.map((line) => line.trim().split(/\s+/).map(Number))
						.filter(([pid, ppid]) => ppid === process.pid && pid !== child.pid),
				);
			},
		);
	});
	const children = rows.reduce((sum, [, , rss]) => sum + rss, 0) / 1024;
	return {
		children,
		combined: children + process.memoryUsage.rss() / 1024 ** 2,
	};
}

const root = await mkdtemp(join(tmpdir(), "firstcut-host-drill-"));
const directory = join(root, "private");
let server, operator, db;
const reads = { session: [], projects: [], queue: [] };
let failedRequests = 0;
try {
	const { cert, key } = testTls(root);
	setDefaultCACertificates([
		...getCACertificates(),
		await readFile(cert, "utf8"),
	]);
	Object.assign(process.env, {
		FIRSTCUT_BILLING: "off",
		FIRSTCUT_PRIVATE_ACCOUNTS: "1",
		FIRSTCUT_ACCOUNT_DIR: directory,
		FIRSTCUT_TLS_CERT: cert,
		FIRSTCUT_TLS_KEY: key,
	});
	const fixtures = await recordings(root);
	server = await startHost();
	const base = `https://127.0.0.1:${server.httpServer.address().port}`;
	assert.equal(server.httpServer.address().address, "127.0.0.1");
	const home = await fetch(base);
	assert.equal(home.status, 200);
	assert.match(
		home.headers.get("content-security-policy"),
		/frame-ancestors 'none'/,
	);
	assert.equal(home.headers.get("x-content-type-options"), "nosniff");
	assert.equal(home.headers.get("referrer-policy"), "no-referrer");
	await home.text();
	for (const path of [
		"/server/accounts.ts",
		"/.env",
		"/accounts.sqlite",
		"/recording-work/",
		"/localhost.key",
	])
		assert.equal((await fetch(base + path)).status, 404);
	assert.equal(
		(await fetch(`${base}/api/account/owner`, { headers: { Origin: base } }))
			.status,
		404,
	);
	assert.equal(
		(await fetch(`${base}/api/billing/webhook`, { method: "POST" })).status,
		404,
	);
	assert.equal((await fetch(`${base}/api/transcribe/queue`)).status, 401);
	assert.equal(
		(await (await fetch(`${base}/api/workspace-mode`)).json()).portableAudio,
		true,
	);
	operator = createAccounts(directory);
	const users = [];
	for (const [index, seconds] of durations.entries()) {
		const email = `rehearsal-${index}@example.invalid`;
		const response = await fetch(`${base}/api/account/register`, {
			method: "POST",
			signal: AbortSignal.timeout(15000),
			headers: { Origin: base, "Content-Type": "application/json" },
			body: JSON.stringify({
				email,
				password: randomUUID(),
				code: operator.issueCode("invite", email),
			}),
		});
		assert.equal(response.status, 200);
		const owner = (await response.json()).account.id;
		const session = response.headers.getSetCookie()[0];
		for (const flag of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/api/"])
			assert.ok(session.split("; ").includes(flag), flag);
		assert.equal(response.headers.get("cache-control"), "no-store");
		const cookie = session.split(";")[0];
		const job = randomUUID();
		async function request(path, options = {}, status = 200) {
			try {
				const res = await fetch(base + path, {
					...options,
					redirect: "error",
					signal: AbortSignal.timeout(30000),
					headers: {
						Origin: base,
						Cookie: cookie,
						"X-Firstcut-Account": owner,
						...options.headers,
					},
				});
				assert.equal(res.status, status, path);
				return await res.json();
			} catch (error) {
				failedRequests++;
				throw error;
			}
		}
		if (index === 0) {
			await request("/api/account/owner", {}, 404);
			await request(
				"/api/transcribe/queue",
				{ headers: { Origin: "https://different.invalid" } },
				403,
			);
			await request(
				"/api/transcribe/queue",
				{ headers: { "X-Firstcut-Account": randomUUID() } },
				412,
			);
		}
		async function read(name, path) {
			const before = performance.now();
			const result = await request(path);
			reads[name].push(performance.now() - before);
			return result;
		}
		users.push({
			job,
			seconds,
			async upload() {
				const start = Date.now();
				const result = await request(
					"/api/transcribe",
					{
						method: "POST",
						body: fixtures[index],
						headers: {
							"Content-Type": "application/octet-stream",
							"X-Firstcut-Queue": "1",
							"X-Firstcut-Format": "wav",
							"X-Firstcut-Job": job,
							"X-Firstcut-Project": "Interview",
							"X-Firstcut-Rights": "confirmed",
						},
					},
					202,
				);
				assert.equal(result.id, job);
				return { start, acceptMs: Date.now() - start };
			},
			async watch(tick) {
				const { jobs } = await read("queue", "/api/transcribe/queue");
				assert.equal(jobs.length, 1);
				assert.equal(jobs[0].id, job);
				if ((tick + index) % 3 === 0) {
					const { account } = await read("session", "/api/account/session");
					assert.equal(account.id, owner);
				} else if ((tick + index) % 3 === 1) {
					const { projects } = await read("projects", "/api/account/projects");
					assert.ok(projects.every((p) => p.record.project.id === job));
				}
			},
			async verify() {
				const { usage } = await request("/api/account/session");
				assert.equal(usage.usedSeconds, seconds);
				const { projects } = await request("/api/account/projects");
				assert.equal(projects.length, 1);
				const project = projects[0].record.project;
				assert.equal(project.id, job);
				assert.equal(project.status, "succeeded");
				assert.ok(project.moments.length > 0);
			},
		});
	}
	db = new DatabaseSync(join(directory, "accounts.sqlite"), { readOnly: true });
	const snapshot =
		db.prepare(`SELECT q.id, q.submitted, q.started, t.updated_at AS finished, t.status, t.seconds
      FROM recording_queue q JOIN transcription_jobs t USING(user_id,id)`);
	const uploads = await Promise.all(users.map((user) => user.upload()));
	let peakRunning = 0,
		peakWaiting = 0,
		peakChildMiB = 0,
		peakCombinedMiB = 0,
		tick = 0;
	let rows;
	for (;;) {
		rows = snapshot.all();
		assert.equal(rows.length, users.length);
		const active = rows.filter((row) => row.status === "running");
		const running = active.filter((row) => row.started !== null).length;
		peakWaiting = Math.max(peakWaiting, active.length - running);
		peakRunning = Math.max(peakRunning, running);
		assert.ok(running <= workerCount);
		if (!active.length) break;
		assert.ok(Date.now() - uploads[0].start < 900000, "Queue timed out");
		const [rss] = await Promise.all([
			memory(),
			...users.map((user) => user.watch(tick)),
		]);
		peakChildMiB = Math.max(peakChildMiB, rss.children);
		peakCombinedMiB = Math.max(peakCombinedMiB, rss.combined);
		tick++;
		await delay(1200);
	}
	const jobs = users.map(({ job, seconds }, i) => {
		const row = rows.find((r) => r.id === job);
		return {
			seconds,
			status: row.status,
			acceptMs: uploads[i].acceptMs,
			waitMs: row.started - row.submitted,
			processingMs: row.finished - row.started,
			turnaroundMs: row.finished - uploads[i].start,
		};
	});
	const elapsedMs =
		Math.max(...rows.map((r) => r.finished)) -
		Math.min(...uploads.map((u) => u.start));
	const completed = rows.filter((row) => row.status === "succeeded");
	const processedSeconds = completed.reduce((sum, row) => sum + row.seconds, 0);
	const report = {
		platform: process.platform,
		arch: process.arch,
		node: process.version,
		workers: workerCount,
		threads: Number(process.env.FIRSTCUT_THREADS),
		jobs,
		elapsedMs,
		processedSeconds,
		sourceSecondsPerWallSecond: round((processedSeconds * 1000) / elapsedMs),
		failedJobs: rows.length - completed.length,
		failedRequests,
		peakRunning,
		peakWaiting,
		sampledChildRSSMiB: round(peakChildMiB),
		sampledCombinedRSSMiB: round(peakCombinedMiB),
		readMs: Object.fromEntries(
			Object.entries(reads).map(([name, values]) => [name, summarize(values)]),
		),
	};
	console.log("Synthetic HTTPS load on loopback", JSON.stringify(report));
	assert.equal(report.failedJobs, 0);
	assert.equal(failedRequests, 0);
	assert.equal(peakRunning, workerCount);
	assert.ok(peakWaiting > 0);
	for (const user of users) await user.verify();
	const spool = join(directory, "recording-work");
	for (let i = 0; i < 100 && (await readdir(spool)).length; i++)
		await delay(50);
	assert.deepEqual(await readdir(spool), []);
	console.log(
		"PASS six isolated accounts, exact usage, analyzed projects and empty recording scratch",
	);
} catch (error) {
	console.error("Synthetic workload failed", { failedRequests });
	throw error;
} finally {
	db?.close();
	operator?.close();
	await server?.close();
	await rm(root, { recursive: true, force: true });
}
