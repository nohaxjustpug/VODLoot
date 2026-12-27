import { stripeProvider } from "../server/stripe-test.ts";
import { starterCents } from "../src/recording-limits.ts";

if (process.env.FIRSTCUT_BILLING !== "stripe-test") {
	console.error(
		"Select stripe-test and supply sandbox credentials privately. No request sent.",
	);
	process.exitCode = 1;
} else {
	try {
		const provider = stripeProvider();
		await provider.verifyOffer();
		console.log(
			`Verified Stripe test price $${(starterCents / 100).toFixed(2)} USD monthly. No checkout created. Webhook delivery still needs verification.`,
		);
	} catch {
		console.error(
			"Could not verify Stripe test mode and the monthly Starter price. Check server credentials, price and network access.",
		);
		process.exitCode = 1;
	}
}
