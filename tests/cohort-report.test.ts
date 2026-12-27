import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const report = fileURLToPath(
	new URL("../scripts/cohort-report.mjs", import.meta.url),
);
const template = fileURLToPath(
	new URL("../phase3/metrics.csv", import.meta.url),
);
const asOf = "2026-12-20";

function runReport(file: string, date = asOf) {
	const result = spawnSync(process.execPath, [report, file, "--as-of", date], {
		encoding: "utf8",
	});
	if (result.error) throw result.error;
	return result;
}

function header() {
	return readFileSync(template, "utf8").trimEnd();
}

// All participant records in these tests are synthetic and are removed after each invocation.
function runFixture(records: Record<string, string>[], date = asOf) {
	const columns = header().split(",");
	const rows = records.map((record) => {
		for (const key of Object.keys(record)) {
			assert.ok(columns.includes(key), `Fixture contains unknown field ${key}`);
		}
		return columns
			.map((column) => `"${(record[column] ?? "").replaceAll('"', '""')}"`)
			.join(",");
	});
	const dir = mkdtempSync(join(tmpdir(), "firstcut-synthetic-report-"));
	try {
		const file = join(dir, "fixture.csv");
		writeFileSync(file, [header(), ...rows, ""].join("\r\n"));
		return runReport(file, date);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("the tracked demand-test template contains no participant records", () => {
	assert.equal(header().split(/\r?\n/).length, 1);
	const result = runReport(template);
	assert.equal(result.status, 0, result.stderr);
	assert.match(
		result.stdout,
		/no (participants|data|records|consent|observations)|no .* yet/i,
	);
	assert.doesNotMatch(result.stdout, /NaN|Infinity|\b0%/);
});

test("the reporting date must exist on the calendar", () => {
	const result = runReport(template, "2026-02-30");
	assert.notEqual(result.status, 0);
	assert.ok(result.stderr.trim());
});

function participant(id: string, fields: Record<string, string> = {}) {
	return {
		participant_id: id,
		cohort: "synthetic-wave",
		consented_on: "2026-12-12",
		channel: "synthetic",
		message: "time-saved",
		...fields,
	};
}

test("return rate counts only completed D7 windows and known outcomes in that cohort", () => {
	const result = runFixture([
		participant("P-001", { d7_return: "yes" }),
		participant("P-002", { d7_return: "no" }),
		participant("P-003"),
		participant("P-004", { consented_on: "2026-12-13" }),
		participant("P-005", { cohort: "synthetic-later", d7_return: "no" }),
	]);
	assert.equal(result.status, 0, result.stderr);
	assert.match(
		result.stdout,
		/7-day return: 1\/2 \(50\.0%\); unknown 1; awaiting maturity 1/,
	);
	assert.match(
		result.stdout,
		/7-day return: 0\/1 \(0\.0%\); unknown 0; awaiting maturity 0/,
	);
});

test("paired observed timings retain slower workflows, while blank estimates and payments stay unknown", () => {
	const result = runFixture([
		participant("P-001", {
			analyzed: "yes",
			baseline_seconds: "120",
			firstcut_seconds: "60",
			estimated_minutes_saved: "30",
			offer: "starter-monthly",
			price_response: "interested",
		}),
		participant("P-002", {
			baseline_seconds: "60",
			firstcut_seconds: "180",
		}),
	]);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /Observed time saved: 2 paired; mean -0\.50 min/);
	assert.match(
		result.stdout,
		/First successful analysis: 1\/1 \(100\.0%\); unknown 1/,
	);
	assert.match(result.stdout, /Paid conversion: 0\/0 \(n\/a\); unknown 2/);
	assert.match(result.stdout, /Cash CAC: n\/a/);
});

test("duplicate participants across cohorts cannot inflate totals", () => {
	const result = runFixture([
		participant("P-001"),
		participant("P-001", { cohort: "synthetic-other" }),
	]);
	assert.notEqual(result.status, 0);
	assert.ok(result.stderr.trim());
	assert.equal(result.stdout, "");
});

test("the report refuses invalid consent, premature follow-up and inconsistent evidence", () => {
	const invalid: Record<string, string>[] = [
		{ consented_on: "2026-02-30" },
		{ consented_on: "2026-12-21" },
		{ consented_on: "" },
		{ consented_on: "2026-12-13", d7_return: "no" },
		{ analyzed: "no", saved: "yes" },
		{ candidates_reviewed: "1", candidates_useful: "2" },
		{ acquisition_usd: "-1" },
		{ payment: "no", canceled: "yes" },
		{ price_response: "interested", offer: "" },
	];
	for (const fields of invalid) {
		const result = runFixture([participant("P-001", fields)]);
		assert.notEqual(result.status, 0, JSON.stringify(fields));
		assert.ok(result.stderr.trim());
		assert.equal(result.stdout, "");
	}
});

test("acquisition includes nonbuyers and candidate usefulness weights reviewed moments", () => {
	const payer = participant("P-001", {
		payment: "yes",
		acquisition_usd: "3",
		acquisition_minutes: "4",
		candidates_reviewed: "2",
		candidates_useful: "1",
	});
	const nonbuyer = participant("P-002", {
		payment: "no",
		acquisition_usd: "2",
		acquisition_minutes: "6",
		candidates_reviewed: "8",
		candidates_useful: "0",
	});
	const complete = runFixture([payer, nonbuyer]);
	assert.equal(complete.status, 0, complete.stderr);
	assert.match(complete.stdout, /Cash CAC: 5\.00 USD\/payer/);
	assert.match(complete.stdout, /Time CAC: 10\.00 min\/payer/);
	assert.match(
		complete.stdout,
		/Candidate usefulness: 1\/10 \(10\.0%\); respondents with counts 2/,
	);
	const unknownSpend = runFixture([
		payer,
		{ ...nonbuyer, acquisition_usd: "" },
	]);
	assert.equal(unknownSpend.status, 0, unknownSpend.stderr);
	assert.match(unknownSpend.stdout, /Cash CAC: n\/a/);
	assert.match(unknownSpend.stdout, /Time CAC: 10\.00 min\/payer/);
});
