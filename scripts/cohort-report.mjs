import { readFileSync } from "node:fs";

const columns = [
	"participant_id",
	"cohort",
	"consented_on",
	"channel",
	"message",
	"analyzed",
	"saved",
	"exported",
	"d7_return",
	"baseline_seconds",
	"firstcut_seconds",
	"estimated_minutes_saved",
	"candidates_reviewed",
	"candidates_useful",
	"price_response",
	"objection",
	"payment",
	"canceled",
	"acquisition_usd",
	"acquisition_minutes",
	"offer",
];
const dayMs = 86_400_000;
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const offerCodes = [
	"founding-monthly",
	"starter-monthly",
	"pro-monthly",
	"studio-monthly",
	"one-analysis",
];
const messageCodes = ["time-saved", "overlooked-moments", "past-performance"];

// Fields are controlled codes, numbers or dates. One record per line also keeps
// error locations meaningful after an operator edits the file in a spreadsheet.
function csvLine(line, lineNumber) {
	const fields = [];
	let cursor = 0;
	while (cursor <= line.length) {
		let value = "";
		if (line[cursor] === '"') {
			cursor++;
			while (true) {
				const end = line.indexOf('"', cursor);
				if (end < 0) throw new Error(`Line ${lineNumber}: unclosed CSV quote.`);
				value += line.slice(cursor, end);
				cursor = end + 1;
				if (line[cursor] !== '"') break;
				value += '"';
				cursor++;
			}
		} else {
			const comma = line.indexOf(",", cursor);
			const end = comma < 0 ? line.length : comma;
			value = line.slice(cursor, end);
			if (value.includes('"'))
				throw new Error(`Line ${lineNumber}: unexpected CSV quote.`);
			cursor = end;
		}
		fields.push(value);
		if (cursor === line.length) return fields;
		if (line[cursor] !== ",")
			throw new Error(`Line ${lineNumber}: expected a comma.`);
		cursor++;
	}
	return fields;
}

function day(value, label) {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
		throw new Error(`${label}: expected YYYY-MM-DD.`);
	const stamp = Date.parse(`${value}T00:00:00Z`);
	if (
		!Number.isFinite(stamp) ||
		new Date(stamp).toISOString().slice(0, 10) !== value
	)
		throw new Error(`${label}: invalid calendar date.`);
	return stamp / dayMs;
}

function validate(row, line, asOf, ids) {
	const invalid = (field, reason) => {
		throw new Error(`Line ${line}, ${field}: ${reason}.`);
	};
	if (!/^P-\d{3,8}$/.test(row.participant_id))
		invalid("participant_id", "use P- followed by 3 to 8 digits");
	if (ids.has(row.participant_id))
		invalid("participant_id", "duplicate participant");
	ids.add(row.participant_id);
	const start = day(row.consented_on, `Line ${line}, consented_on`);
	if (start > asOf) invalid("consented_on", "later than report date");
	row.mature = asOf - start >= 8;
	for (const key of ["channel", "cohort", "objection"]) {
		if (key === "objection" && row[key] === "") continue;
		if (row[key].length > 50 || !slug.test(row[key]))
			invalid(key, "expected a short lowercase category");
	}
	if (!messageCodes.includes(row.message))
		invalid("message", "unknown message code");
	for (const key of [
		"analyzed",
		"saved",
		"exported",
		"d7_return",
		"payment",
		"canceled",
	]) {
		if (!["", "yes", "no"].includes(row[key]))
			invalid(key, "use yes, no, or blank");
	}
	if (row.d7_return && !row.mature)
		invalid("d7_return", "the seven-day return window is still open");
	for (const key of ["saved", "exported"]) {
		if (row[key] === "yes" && row.analyzed !== "yes")
			invalid(key, "a successful analysis is required");
	}
	if (row.canceled && row.payment !== "yes")
		invalid("canceled", "requires a verified payment");
	if (row.offer && !offerCodes.includes(row.offer))
		invalid("offer", "unknown offer code");
	if (
		row.price_response &&
		(!row.offer ||
			!["interested", "declined", "unsure"].includes(row.price_response))
	)
		invalid(
			"price_response",
			"record an offer and use interested, declined, or unsure",
		);

	for (const key of [
		"baseline_seconds",
		"firstcut_seconds",
		"estimated_minutes_saved",
		"candidates_reviewed",
		"candidates_useful",
		"acquisition_usd",
		"acquisition_minutes",
	]) {
		if (row[key] === "") {
			row[key] = null;
			continue;
		}
		const signed = key === "estimated_minutes_saved";
		const pattern = signed ? /^-?\d+(?:\.\d+)?$/ : /^\d+(?:\.\d+)?$/;
		if (!pattern.test(row[key]))
			invalid(key, "expected a finite decimal in the documented range");
		const amount = Number(row[key]);
		if (!Number.isFinite(amount) || Math.abs(amount) > Number.MAX_SAFE_INTEGER)
			invalid(key, "value is out of range");
		if (key.startsWith("candidates_") && !Number.isSafeInteger(amount))
			invalid(key, "use a whole count");
		row[key] = amount;
	}
	if (
		(row.candidates_reviewed === null) !== (row.candidates_useful === null) ||
		row.candidates_useful > row.candidates_reviewed
	)
		invalid(
			"candidates_useful",
			"enter both counts with useful at most reviewed",
		);
}

function readLedger(file, asOf) {
	const lines = readFileSync(file, "utf8")
		.replace(/^\uFEFF/, "")
		.split(/\r?\n/);
	const header = csvLine(lines[0], 1);
	if (
		header.length !== columns.length ||
		columns.some((name, index) => header[index] !== name)
	)
		throw new Error("Header does not match phase3/metrics.csv.");
	const ids = new Set();
	const rows = [];
	for (let index = 1; index < lines.length; index++) {
		if (lines[index] === "") continue;
		const cells = csvLine(lines[index], index + 1);
		if (cells.length !== columns.length)
			throw new Error(`Line ${index + 1}: wrong column count.`);
		const row = Object.fromEntries(columns.map((key, i) => [key, cells[i]]));
		validate(row, index + 1, asOf, ids);
		rows.push(row);
	}
	return rows;
}

function percentage(positive, known) {
	return known ? `${((100 * positive) / known).toFixed(1)}%` : "n/a";
}

function rate(label, rows, key) {
	const known = rows.filter((row) => row[key] !== "").length;
	const positive = rows.filter((row) => row[key] === "yes").length;
	return `${label}: ${positive}/${known} (${percentage(positive, known)}); unknown ${rows.length - known}`;
}

function sum(rows, key) {
	return rows.reduce((total, row) => total + row[key], 0);
}

function frequencies(rows, key) {
	const counts = new Map();
	for (const row of rows) {
		const code = row[key] || "(unrecorded)";
		counts.set(code, (counts.get(code) || 0) + 1);
	}
	return [...counts]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([code, n]) => `${code} ${n}`)
		.join(", ");
}

function report(rows) {
	const activated = rows.filter((row) => row.analyzed === "yes");
	const mature = rows.filter((row) => row.mature);
	const paired = rows.filter(
		(row) => row.baseline_seconds !== null && row.firstcut_seconds !== null,
	);
	const estimates = rows.filter((row) => row.estimated_minutes_saved !== null);
	const timedMean = paired.length
		? `${((sum(paired, "baseline_seconds") - sum(paired, "firstcut_seconds")) / (60 * paired.length)).toFixed(2)} min`
		: "n/a";
	const estimatedMean = estimates.length
		? `${(sum(estimates, "estimated_minutes_saved") / estimates.length).toFixed(2)} min`
		: "n/a";
	const rated = rows.filter((row) => row.candidates_reviewed !== null);
	const useful = sum(rated, "candidates_useful");
	const reviewed = sum(rated, "candidates_reviewed");
	const payers = rows.filter((row) => row.payment === "yes");
	const allPaymentsKnown = rows.every((row) => row.payment !== "");
	const output = [
		`Consenting participants: ${rows.length}`,
		`Acquisition channels: ${frequencies(rows, "channel")}`,
		`Messages: ${frequencies(rows, "message")}`,
		rate("First successful analysis", rows, "analyzed"),
		rate("Saved among activated", activated, "saved"),
		rate("Exported among activated", activated, "exported"),
		`${rate("7-day return", mature, "d7_return")}; awaiting maturity ${rows.length - mature.length}`,
		`Observed time saved: ${paired.length} paired; mean ${timedMean}`,
		`Estimated time saved: ${estimates.length} self-reports; mean ${estimatedMean}`,
		`Candidate usefulness: ${useful}/${reviewed} (${percentage(useful, reviewed)}); respondents with counts ${rated.length}`,
		rate("Paid conversion", rows, "payment"),
		rate("Cancellation among paid", payers, "canceled"),
		`Primary objections: ${frequencies(rows, "objection")}`,
	];
	for (const message of messageCodes) {
		const exposed = rows.filter((row) => row.message === message);
		if (!exposed.length) {
			output.push(`Message ${message}: 0 participants shown`);
			continue;
		}
		const active = exposed.filter((row) => row.analyzed === "yes");
		output.push(
			`Message ${message} (${exposed.length} shown) | ${rate("analyzed", exposed, "analyzed")} | ${rate("saved after analysis", active, "saved")} | ${rate("exported after analysis", active, "exported")} | primary objections: ${frequencies(exposed, "objection")}`,
		);
	}
	const offers = [
		...new Set(rows.map((row) => row.offer).filter(Boolean)),
	].sort();
	for (const offer of offers)
		output.push(
			`Offer ${offer}: ${frequencies(
				rows.filter((row) => row.offer === offer),
				"price_response",
			)}`,
		);
	for (const [key, title, unit] of [
		["acquisition_usd", "Cash", "USD"],
		["acquisition_minutes", "Time", "min"],
	]) {
		const observed = rows.filter((row) => row[key] !== null);
		const total = sum(observed, key);
		const complete =
			observed.length === rows.length && allPaymentsKnown && payers.length > 0;
		output.push(
			`${title} acquisition input: ${observed.length ? total.toFixed(2) : "n/a"} ${unit}; recorded ${observed.length}/${rows.length}`,
		);
		output.push(
			`${title} CAC: ${complete ? `${(total / payers.length).toFixed(2)} ${unit}/payer` : "n/a"}`,
		);
	}
	return output;
}

function main(args) {
	if (!(args.length === 1 || (args.length === 3 && args[1] === "--as-of")))
		throw new Error(
			"Usage: node scripts/cohort-report.mjs PATH [--as-of YYYY-MM-DD]",
		);
	const date = args[2] ?? new Date().toISOString().slice(0, 10);
	const rows = readLedger(args[0], day(date, "Report date"));
	const lines = [`FIRSTCUT demand report | UTC snapshot ${date}`];
	if (!rows.length) lines.push("No participants recorded.");
	else {
		lines.push("", "All cohorts", ...report(rows));
		for (const cohort of [...new Set(rows.map((row) => row.cohort))].sort())
			lines.push(
				"",
				`Cohort ${cohort}`,
				...report(rows.filter((row) => row.cohort === cohort)),
			);
	}
	console.log(lines.join("\n"));
}

export function studyCounts(file, date) {
	const rows = readLedger(file, day(date, "Report date"));
	const activated = rows.filter((row) => row.analyzed === "yes");
	const mature = rows.filter((row) => row.mature);
	return {
		enrolled: rows.length,
		analysis: rate("First analysis", rows, "analyzed"),
		exports: rate("Export after analysis", activated, "exported"),
		d7: rate("7-day return", mature, "d7_return"),
		awaiting: rows.length - mature.length,
	};
}

if (import.meta.main)
	try {
		main(process.argv.slice(2));
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : "Unable to read the ledger.",
		);
		process.exitCode = 1;
	}
