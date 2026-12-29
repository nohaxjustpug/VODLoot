import type { createAccounts } from "../server/accounts.ts";
import { privateOrigin } from "../server/local-origin.ts";
import { issuerStatus } from "./issuer-recovery.ts";

// This module is only called from an interactive sudo session. No HTTP
// endpoint can create a link. Ending a test remains possible during outages.
export function testerInvitation(
	api: ReturnType<typeof createAccounts>,
	base: string,
	email: string,
) {
	if (
		privateOrigin() !== "https://app.vodloot.com" ||
		!["WINDOWS", "MAC"].every(
			(platform) =>
				process.env[`VODLOOT_${platform}_INSTALLER`] &&
				/^[0-9a-f]{64}$/.test(process.env[`VODLOOT_${platform}_SHA256`] ?? ""),
		)
	)
		throw Error(
			"Hosted enrollment is closed until both releases are verified.",
		);
	const status = issuerStatus(base);
	if (
		!status.ownerBound ||
		!api.hasOwner() ||
		!status.diskReady ||
		!status.recentRestore ||
		api.billing.enabled
	)
		throw Error(
			"Review owner, free storage, billing and the last 24 hours of recovery evidence.",
		);
	const link = new URL("https://app.vodloot.com");
	link.hash = `tester/${api.issueCode("tester", email)}`;
	return link.href;
}
