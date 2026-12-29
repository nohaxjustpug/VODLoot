import type { DatabaseSync } from "node:sqlite";
import type { OwnerAnalytics } from "../src/owner-model.ts";
import type { billingStore } from "./billing.ts";

type Tier = keyof OwnerAnalytics["tiers"];
const labels = {
	trial: "Trial",
	starter: "Starter",
	pro: "Pro",
	tester: "Testers",
	owner: "Owner",
} satisfies Record<Tier, string>;

// Use the same entitlement decision as the account and license issuer. In
// particular, a Pro feature grant does not imply a Pro subscription.
export function ownerAnalytics(
	db: DatabaseSync,
	view: ReturnType<typeof billingStore>["view"],
	now: number,
	mode: string,
): OwnerAnalytics {
	const date = new Date(now);
	const months = Array.from({ length: 6 }, (_, i) => {
		const start = Date.UTC(
			date.getUTCFullYear(),
			date.getUTCMonth() - 5 + i,
			1,
		);
		return {
			month: new Date(start).toISOString().slice(0, 7),
			seconds: 0,
			testerSeconds: 0,
		};
	});
	const byMonth = new Map(months.map((item) => [item.month, item]));
	const current = months[5].month;
	const cohorts = Object.values(labels).map((label) => ({
		label,
		accounts: 0,
		linked: 0,
		projects: 0,
		seconds: 0,
		respondents: 0,
	}));
	const byLabel = new Map(cohorts.map((cohort) => [cohort.label, cohort]));
	const report: OwnerAnalytics = {
		mode,
		accounts: 0,
		tiers: { trial: 0, starter: 0, pro: 0, tester: 0, owner: 0 },
		billing: { pastDue: 0, canceling: 0 },
		linked: 0,
		cohorts,
		months,
		feedback: { total: 0, yes: 0, no: 0, unsure: 0, recent: [] },
	};
	const groups = new Map<string, Tier>();
	const since = now - 90 * 86400000;
	// Each join targets a unique key. Count project rows without reading their
	// contents. Treat desktop project snapshots as inventory, not a running sum.
	const accounts = db.prepare(`
		SELECT u.id, d.user_id IS NOT NULL AS linked, f.next_use,
			(SELECT COUNT(*) FROM projects p WHERE p.user_id=u.id)
				+ COALESCE(s.projects, 0) AS projects
		FROM users u
		LEFT JOIN owner_auth.desktop_devices d ON d.user_id=u.id
		LEFT JOIN desktop_usage s ON s.user_id=u.id AND s.month=?
		LEFT JOIN owner_feedback f ON f.user_id=u.id AND f.at BETWEEN ? AND ?
	`);
	for (const row of accounts.iterate(current, since, now)) {
		const id = String(row.id);
		const access = view(id);
		const tier = access.ownerAccess
			? "owner"
			: access.tester
				? "tester"
				: access.plan;
		const cohort = byLabel.get(labels[tier]);
		if (!cohort) throw new Error("Unexpected account plan.");
		groups.set(id, tier);
		report.accounts++;
		report.tiers[tier]++;
		cohort.accounts++;
		cohort.projects += Number(row.projects);
		if (row.linked) {
			report.linked++;
			cohort.linked++;
		}
		if (access.status === "past_due") report.billing.pastDue++;
		if (access.status === "canceling") report.billing.canceling++;
		const vote = row.next_use;
		if (vote !== null) {
			cohort.respondents++;
			report.feedback.total++;
			if (vote === "yes" || vote === "no" || vote === "unsure")
				report.feedback[vote]++;
		}
	}
	// Historical activity follows today's cohorts. Sum only committed server
	// seconds and deliberately shared desktop snapshots, never queued work.
	const activity = db.prepare(`
		SELECT user_id, month, seconds FROM usage WHERE month BETWEEN ? AND ?
		UNION ALL
		SELECT user_id, month, seconds FROM desktop_usage WHERE month BETWEEN ? AND ?
	`);
	for (const row of activity.iterate(
		months[0].month,
		current,
		months[0].month,
		current,
	)) {
		const tier = groups.get(String(row.user_id));
		const period = byMonth.get(String(row.month));
		if (!tier || !period) continue;
		const seconds = Number(row.seconds);
		period.seconds += seconds;
		if (tier === "tester") period.testerSeconds += seconds;
		if (period.month === current) {
			const cohort = byLabel.get(labels[tier]);
			if (cohort) cohort.seconds += seconds;
		}
	}
	const comments = db.prepare(`
		SELECT f.user_id, f.at, f.worked, f.obstacle, f.change_request
		FROM owner_feedback f JOIN users u ON f.user_id=u.id
		WHERE f.at BETWEEN ? AND ?
			AND (f.worked<>'' OR f.obstacle<>'' OR f.change_request<>'')
		ORDER BY f.at DESC, f.user_id LIMIT 10
	`);
	for (const row of comments.iterate(since, now)) {
		report.feedback.recent.push({
			at: Number(row.at),
			tester: groups.get(String(row.user_id)) === "tester",
			worked: String(row.worked),
			obstacle: String(row.obstacle),
			change: String(row.change_request),
		});
	}
	return report;
}
