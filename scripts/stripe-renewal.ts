// Provider-only rehearsal. Never use an application account or a pre-existing
// customer. Stripe deletes clock-owned customers and cancels their subscriptions
// on clock deletion. https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import Stripe from "stripe";
import {
	starterCents,
	proCents,
	type PaidTier,
} from "../src/recording-limits.ts";

function check(value: unknown): asserts value {
	if (!value) throw Error("Unexpected sandbox state.");
}

export async function rehearseRenewal(
	env: NodeJS.ProcessEnv,
	transport?: typeof fetch,
) {
	const key = env.FIRSTCUT_STRIPE_DRILL_KEY;
	const price = env.FIRSTCUT_STRIPE_PRICE_ID;
	if (
		env.FIRSTCUT_BILLING !== "stripe-test" ||
		!key ||
		!/^rk_test_[a-zA-Z0-9]+$/.test(key) ||
		key === env.FIRSTCUT_STRIPE_SECRET_KEY ||
		!price ||
		!/^price_[a-zA-Z0-9]+$/.test(price)
	)
		throw Error(
			"Select stripe-test, a Starter price and a separate restricted sandbox drill key.",
		);
	const stripe = new Stripe(key, {
		timeout: 12000,
		maxNetworkRetries: 1,
		telemetry: false,
		httpClient: Stripe.createFetchHttpClient(transport),
	});
	return rehearseRenewalWithClient(stripe, price);
}

export async function rehearseRenewalWithClient(
	stripe: Stripe,
	price: string,
	tier: PaidTier = "starter",
) {
	const cents = tier === "pro" ? proCents : starterCents;
	check(/^price_[a-zA-Z0-9]+$/.test(price));
	const clocks = stripe.testHelpers.testClocks;
	let outcome: { initial: string; renewal: string; retry: string } | undefined;
	let cleanupFailed = false;
	const name = `VODLoot_renewal_${randomUUID().replaceAll("-", "")}`;
	let ownedClock: string | undefined;
	let stage = `${tier} price verification`;
	try {
		const offer = await stripe.prices.retrieve(price);
		check(
			offer.livemode === false &&
				offer.active &&
				offer.id === price &&
				offer.unit_amount === cents &&
				offer.currency === "usd" &&
				offer.tax_behavior === "exclusive" &&
				offer.type === "recurring" &&
				offer.billing_scheme === "per_unit" &&
				!offer.transform_quantity &&
				offer.recurring?.interval === "month" &&
				offer.recurring.interval_count === 1 &&
				offer.recurring.usage_type === "licensed",
		);
		stage = "sandbox tax setup";
		const tax = await stripe.tax.settings.retrieve();
		check(tax.livemode === false && tax.status === "active");
		stage = "creating a disposable clock";
		const frozen = Math.floor(Date.now() / 1000);
		const clock = await clocks.create({ name, frozen_time: frozen });
		check(
			clock.livemode === false &&
				clock.name === name &&
				/^clock_[a-zA-Z0-9]+$/.test(clock.id),
		);
		ownedClock = clock.id;
		check(clock.status === "ready");
		stage = "creating the synthetic customer";
		const customer = await stripe.customers.create({
			name: "VODLoot renewal fixture",
			test_clock: clock.id,
			address: {
				line1: "123 Test Street",
				city: "San Francisco",
				state: "CA",
				country: "US",
				postal_code: "94105",
			},
		});
		check(customer.livemode === false && customer.test_clock === clock.id);
		stage = "attaching Stripe test payment methods";
		const attach = async (fixture: string) => {
			const method = await stripe.paymentMethods.attach(fixture, {
				customer: customer.id,
			});
			check(
				method.livemode === false &&
					method.customer === customer.id &&
					method.type === "card",
			);
			return method.id;
		};
		const good = await attach("pm_card_visa");
		const bad = await attach("pm_card_chargeCustomerFail");
		check(good !== bad);
		stage = "first payment";
		const initial = await stripe.subscriptions.create({
			customer: customer.id,
			items: [{ price, quantity: 1 }],
			automatic_tax: { enabled: true },
			default_payment_method: good,
			payment_behavior: "error_if_incomplete",
			expand: ["latest_invoice"],
		});
		function invoice(sub: Stripe.Subscription) {
			const bill = sub.latest_invoice;
			check(
				sub.id === initial.id &&
					sub.livemode === false &&
					sub.customer === customer.id &&
					sub.test_clock === clock.id &&
					bill &&
					typeof bill !== "string" &&
					bill.livemode === false &&
					bill.customer === customer.id &&
					bill.test_clock === clock.id &&
					bill.parent?.subscription_details?.subscription === sub.id &&
					bill.currency === "usd" &&
					bill.automatic_tax.enabled &&
					bill.automatic_tax.status === "complete" &&
					bill.total_excluding_tax === cents &&
					bill.total >= cents,
			);
			return bill;
		}
		const first = invoice(initial);
		check(
			initial.status === "active" &&
				first.status === "paid" &&
				first.amount_paid === first.total,
		);
		const item = initial.items.data[0];
		check(item.price.id === price && item.current_period_end > frozen);
		const update = (method: string) =>
			stripe.subscriptions.update(initial.id, {
				default_payment_method: method,
			});
		stage = "setting the renewal decline fixture";
		check((await update(bad)).default_payment_method === bad);
		async function advance(target: number) {
			await clocks.advance(clock.id, { frozen_time: target });
			for (let attempt = 0; attempt < 60; attempt++) {
				const state = await clocks.retrieve(clock.id);
				check(
					state.id === clock.id &&
						state.livemode === false &&
						state.status !== "internal_failure",
				);
				if (state.status === "ready" && state.frozen_time === target) return;
				await delay(1500);
			}
			throw Error("Clock did not advance.");
		}
		stage = "advancing to the renewal invoice";
		await advance(item.current_period_end);
		// The renewal invoice can remain a draft for an hour before collection.
		stage = "advancing through automatic collection";
		await advance(item.current_period_end + 7200);
		stage = "verifying a failed renewal";
		const read = () =>
			stripe.subscriptions.retrieve(initial.id, { expand: ["latest_invoice"] });
		const overdue = await read();
		const failed = invoice(overdue);
		check(
			overdue.status === "past_due" &&
				failed.id !== first.id &&
				failed.billing_reason === "subscription_cycle" &&
				failed.status === "open" &&
				failed.attempt_count > 0 &&
				failed.amount_paid === 0 &&
				failed.amount_remaining === failed.total,
		);
		stage = "retrying the failed invoice";
		check((await update(good)).default_payment_method === good);
		const retry = invoice(await read());
		check(retry.id === failed.id);
		if (retry.status === "open")
			await stripe.invoices.pay(failed.id, { payment_method: good });
		stage = "verifying recovered access";
		const recovered = await read();
		const paid = invoice(recovered);
		check(
			recovered.status === "active" &&
				paid.id === failed.id &&
				paid.status === "paid" &&
				paid.amount_paid === failed.total &&
				paid.amount_remaining === 0 &&
				recovered.items.data[0].current_period_start ===
					item.current_period_end,
		);
		outcome = {
			initial: first.status,
			renewal: overdue.status,
			retry: recovered.status,
		};
	} catch {
		// SDK exceptions may contain provider payloads or credential fragments.
		outcome = undefined;
	} finally {
		if (ownedClock) {
			try {
				const removed = await clocks.del(ownedClock);
				check(removed.id === ownedClock && removed.deleted);
			} catch {
				cleanupFailed = true;
			}
		}
	}
	if (cleanupFailed || (!ownedClock && stage === "creating a disposable clock"))
		throw Error(
			`Sandbox cleanup unconfirmed after ${stage}. Check the test clock named ${name} in Stripe.`,
		);
	if (!outcome) throw Error(`Stripe sandbox drill stopped during ${stage}.`);
	return outcome;
}
if (import.meta.main) {
	try {
		const result = await rehearseRenewal(process.env);
		console.log("PASS sandbox renewal and clock cleanup", result);
	} catch (error) {
		console.error(
			error instanceof Error ? error.message : "Stripe renewal drill failed.",
		);
		process.exitCode = 1;
	}
}
