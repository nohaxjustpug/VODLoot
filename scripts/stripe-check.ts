import { stripeProvider } from "../server/stripe-test.ts";
import { starterCents, proCents } from "../src/recording-limits.ts";

if (process.env.FIRSTCUT_BILLING !== "stripe-test") {
	console.error(
		"Select stripe-test and supply sandbox credentials privately. No request sent.",
	);
	process.exitCode = 1;
} else {
	try {
		const provider = stripeProvider();
		await provider.verifyOffer();
		if (provider.proAvailable) await provider.verifyOffer("pro");
		console.log(
			`Verified Stripe test Starter $${(starterCents / 100).toFixed(2)} USD monthly. ${provider.proAvailable ? `Pro $${(proCents / 100).toFixed(2)} USD monthly verified.` : "Pro checkout disabled."} No checkout created. Webhook delivery still needs verification.`,
		);
	} catch {
		console.error(
			"Could not verify Stripe test mode and the configured monthly prices. Check server credentials, price and network access.",
		);
		process.exitCode = 1;
	}
}
