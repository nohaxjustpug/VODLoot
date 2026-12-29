// Aggregates only. No account identifier or private workspace content.
export interface OwnerAnalytics {
	mode: string;
	accounts: number;
	tiers: {
		trial: number;
		starter: number;
		pro: number;
		tester: number;
		owner: number;
	};
	billing: { pastDue: number; canceling: number };
	linked: number;
	cohorts: {
		label: string;
		accounts: number;
		linked: number;
		projects: number;
		seconds: number;
		respondents: number;
	}[];
	months: { month: string; seconds: number; testerSeconds: number }[];
	feedback: {
		total: number;
		yes: number;
		no: number;
		unsure: number;
		recent: {
			at: number;
			tester: boolean;
			worked: string;
			obstacle: string;
			change: string;
		}[];
	};
}
