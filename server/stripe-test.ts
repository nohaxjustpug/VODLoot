import { checkoutOriginAllowed } from "./local-origin.ts";
import Stripe from "stripe";
import {
	type PaidTier,
	starterCents,
	proCents,
} from "../src/recording-limits.ts";

export type StripeState = {
	status:
		| "active"
		| "canceling"
		| "expired"
		| "past_due"
		| "canceled"
		| "pending"
		| "refunded";
	endsAt: number | null;
	customer: string | null;
	subscription: string | null;
	url?: string;
};

function requireMatch(ok: unknown): asserts ok {
	if (!ok) throw new Error("The Stripe test record could not be verified.");
}

function id(value: unknown): string | null {
	if (typeof value === "string") return value;
	if (
		value &&
		typeof value === "object" &&
		"id" in value &&
		typeof value.id === "string"
	)
		return value.id;
	return null;
}

function checkoutUrl(value: string | null, session: string) {
	requireMatch(value);
	const url = new URL(value);
	requireMatch(
		url.origin === "https://checkout.stripe.com" &&
			/^cs_test_[A-Za-z0-9]+$/.test(session) &&
			(url.pathname === `/c/pay/${session}` ||
				url.pathname === `/g/pay/${session}`) &&
			!url.username &&
			!url.password,
	);
	return url.href;
}

function matchesOffer(price: Stripe.Price, configured: string, cents: number) {
	return (
		price.livemode === false &&
		price.id === configured &&
		price.currency === "usd" &&
		price.tax_behavior === "exclusive" &&
		price.unit_amount === cents &&
		price.billing_scheme === "per_unit" &&
		price.type === "recurring" &&
		price.recurring?.interval === "month" &&
		price.recurring.interval_count === 1 &&
		price.recurring.usage_type === "licensed" &&
		!price.transform_quantity
	);
}

// The SDK's injectable fetch transport lets tests exercise request encoding
// and response parsing entirely in memory.
export function stripeProvider(
	env: NodeJS.ProcessEnv = process.env,
	transport?: typeof fetch,
) {
	const key = env.FIRSTCUT_STRIPE_SECRET_KEY;
	const price = env.FIRSTCUT_STRIPE_PRICE_ID;
	const secret = env.FIRSTCUT_STRIPE_WEBHOOK_SECRET;
	if (
		!key ||
		!/^[sr]k_test_[a-zA-Z0-9]+$/.test(key) ||
		!price ||
		!/^price_[a-zA-Z0-9]+$/.test(price) ||
		!secret ||
		!/^whsec_[a-zA-Z0-9]+$/.test(secret)
	) {
		throw new Error(
			"Configure the Stripe sandbox key, recurring price and webhook secret.",
		);
	}
	const stripe = new Stripe(key, {
		timeout: 8000,
		maxNetworkRetries: 1,
		telemetry: false,
		httpClient: Stripe.createFetchHttpClient(transport),
	});
	return sandboxProvider(
		stripe,
		price,
		secret,
		env.FIRSTCUT_STRIPE_PRO_PRICE_ID || undefined,
	);
}

export function sandboxProvider(
	stripe: Stripe,
	starterPrice: string,
	secret: string,
	proPrice?: string,
) {
	const priceId = /^price_[a-zA-Z0-9]+$/;
	requireMatch(
		priceId.test(starterPrice) &&
			/^whsec_[a-zA-Z0-9]+$/.test(secret) &&
			(proPrice === undefined ||
				(priceId.test(proPrice) && proPrice !== starterPrice)),
	);
	// The selected tier is pinned to the server's checkout attempt. No price
	// ID, amount or entitlement comes from client data or webhook metadata.
	function offer(tier: PaidTier) {
		if (tier === "starter") return { price: starterPrice, cents: starterCents };
		requireMatch(tier === "pro" && proPrice);
		return { price: proPrice, cents: proCents };
	}
	const verifyOffer = async (tier: PaidTier = "starter") => {
		const { price, cents } = offer(tier);
		const current = await stripe.prices.retrieve(price);
		requireMatch(current.active && matchesOffer(current, price, cents));
	};
	return {
		proAvailable: proPrice !== undefined,
		verifyOffer,
		async checkout(
			owner: string,
			attempt: string,
			origin: string,
			tier: PaidTier = "starter",
		) {
			requireMatch(checkoutOriginAllowed(origin));
			await verifyOffer(tier);
			const { price } = offer(tier);
			const metadata = { owner, attempt };
			// The random attempt UUID provides a stable letter suffix for retries
			// under the same Stripe idempotency key.
			const suffix = attempt
				.replaceAll("-", "")
				.slice(0, 8)
				.replace(/[0-9]/g, (digit) => String.fromCharCode(103 + Number(digit)));
			const session = await stripe.checkout.sessions.create(
				{
					mode: "subscription",
					// Keep the public Checkout heading independent of the operator's test account label.
					branding_settings: { display_name: "VODLoot" },
					integration_identifier: `firstcut_${tier}_${suffix}`,
					allowed_payment_method_types: ["card"],
					automatic_tax: { enabled: true },
					// Use direct Stripe Tax for this sandbox session regardless of account defaults.
					managed_payments: { enabled: false },
					adaptive_pricing: { enabled: false },
					client_reference_id: owner,
					line_items: [{ price, quantity: 1 }],
					metadata,
					subscription_data: { metadata },
					success_url: `${origin}/#plans/return`,
					cancel_url: `${origin}/#plans/cancel`,
				},
				{ idempotencyKey: `firstcut-checkout-${attempt}` },
			);
			requireMatch(
				session.livemode === false &&
					session.id.startsWith("cs_test_") &&
					session.mode === "subscription" &&
					session.client_reference_id === owner &&
					session.metadata?.owner === owner &&
					session.metadata.attempt === attempt,
			);
			return { id: session.id, url: checkoutUrl(session.url, session.id) };
		},
		async read(
			sessionId: string,
			owner: string,
			attempt: string,
			tier: PaidTier = "starter",
		): Promise<StripeState> {
			const { price, cents } = offer(tier);
			requireMatch(/^cs_test_[A-Za-z0-9]+$/.test(sessionId));
			const session = await stripe.checkout.sessions.retrieve(sessionId);
			requireMatch(
				session.id === sessionId &&
					session.livemode === false &&
					session.mode === "subscription" &&
					session.client_reference_id === owner &&
					session.metadata?.owner === owner &&
					session.metadata.attempt === attempt,
			);
			const customer = id(session.customer);
			const subscription = id(session.subscription);
			const state = { customer, subscription, endsAt: null };
			if (session.status === "expired") return { ...state, status: "expired" };
			if (session.status === "open")
				return {
					...state,
					status: "pending",
					url: checkoutUrl(session.url, session.id),
				};
			requireMatch(session.status === "complete" && customer && subscription);
			const sub = await stripe.subscriptions.retrieve(subscription, {
				expand: ["latest_invoice"],
			});
			requireMatch(
				sub.id === subscription &&
					sub.livemode === false &&
					id(sub.customer) === customer &&
					sub.metadata.owner === owner &&
					sub.metadata.attempt === attempt,
			);
			if (sub.status === "canceled") return { ...state, status: "canceled" };
			if (sub.status === "incomplete_expired")
				return { ...state, status: "canceled" };
			if (sub.status !== "active")
				return {
					...state,
					status: sub.status === "incomplete" ? "pending" : "past_due",
				};
			if (session.payment_status !== "paid")
				return { ...state, status: "pending" };
			const item = sub.items.data[0];
			if (
				sub.items.has_more ||
				sub.items.data.length !== 1 ||
				item.quantity !== 1 ||
				!matchesOffer(item.price, price, cents) ||
				sub.pause_collection
			)
				return { ...state, status: "past_due" };
			const endsAt =
				1000 *
				Math.min(
					item.current_period_end,
					sub.cancel_at ?? item.current_period_end,
				);
			if (!Number.isSafeInteger(endsAt) || endsAt <= Date.now())
				return { ...state, status: "past_due" };
			const invoice = sub.latest_invoice;
			requireMatch(
				invoice &&
					typeof invoice !== "string" &&
					invoice.livemode === false &&
					id(invoice.customer) === customer &&
					id(invoice.parent?.subscription_details?.subscription) ===
						subscription,
			);
			// A changed billing anchor can move the subscription dates without
			// creating a new paid invoice. Only the purchased period grants access.
			const line = invoice.lines?.data[0];
			if (
				!line ||
				invoice.lines.has_more ||
				invoice.lines.data.length !== 1 ||
				!item.id ||
				line.parent?.subscription_item_details?.subscription_item !== item.id ||
				line.parent.subscription_item_details.proration !== false ||
				id(line.pricing?.price_details?.price) !== price ||
				line.period.start !== item.current_period_start ||
				line.period.end !== item.current_period_end ||
				line.period.start * 1000 > Date.now() ||
				line.amount !== cents ||
				invoice.status !== "paid" ||
				invoice.currency !== "usd" ||
				!invoice.automatic_tax?.enabled ||
				invoice.automatic_tax.status !== "complete" ||
				invoice.total_excluding_tax !== cents ||
				!Number.isSafeInteger(invoice.total) ||
				invoice.total < cents ||
				invoice.amount_paid !== invoice.total ||
				invoice.amount_remaining !== 0
			)
				return { ...state, status: "past_due" };

			// A paid invoice can stay paid after a refund. Verify the current
			// invoice's actual card payment and charge, including on renewals.
			const payments = await stripe.invoicePayments.list({
				invoice: invoice.id,
				status: "paid",
				limit: 2,
			});
			const paid = payments.data[0];
			if (
				payments.has_more ||
				payments.data.length !== 1 ||
				paid.livemode !== false ||
				id(paid.invoice) !== invoice.id ||
				paid.currency !== "usd" ||
				paid.amount_paid !== invoice.total ||
				paid.status !== "paid" ||
				paid.payment.type !== "payment_intent"
			)
				return { ...state, status: "past_due" };
			const intentId = id(paid.payment.payment_intent);
			requireMatch(intentId);
			const intent = await stripe.paymentIntents.retrieve(intentId, {
				expand: ["latest_charge"],
			});
			const charge = intent.latest_charge;
			requireMatch(
				intent.id === intentId &&
					intent.livemode === false &&
					id(intent.customer) === customer &&
					charge &&
					typeof charge !== "string" &&
					charge.livemode === false &&
					id(charge.customer) === customer &&
					id(charge.payment_intent) === intentId,
			);
			if (charge.refunded || charge.amount_refunded >= charge.amount)
				return { ...state, status: "refunded" };
			if (
				intent.status !== "succeeded" ||
				!charge.paid ||
				charge.disputed ||
				charge.currency !== "usd" ||
				charge.amount !== invoice.total ||
				charge.amount_captured !== invoice.total
			)
				return { ...state, status: "past_due" };
			return {
				...state,
				status:
					sub.cancel_at_period_end || sub.cancel_at ? "canceling" : "active",
				endsAt,
			};
		},
		async expireCheckout(sessionId: string, attempt: string) {
			requireMatch(/^cs_test_[A-Za-z0-9]+$/.test(sessionId));
			await stripe.checkout.sessions.expire(
				sessionId,
				{},
				{
					idempotencyKey: `firstcut-expire-${attempt}`,
				},
			);
		},
		async setCancellation(
			subscription: string,
			cancel: boolean,
			key: string,
		): Promise<void> {
			requireMatch(/^sub_[a-zA-Z0-9]+$/.test(subscription));
			const sub = await stripe.subscriptions.update(
				subscription,
				{ cancel_at_period_end: cancel },
				{ idempotencyKey: `firstcut-cancel-${key}` },
			);
			requireMatch(
				sub.livemode === false &&
					sub.id === subscription &&
					sub.cancel_at_period_end === cancel,
			);
		},
		async chargeCustomer(chargeId: string) {
			requireMatch(/^ch_[a-zA-Z0-9]+$/.test(chargeId));
			const charge = await stripe.charges.retrieve(chargeId);
			requireMatch(charge.id === chargeId && charge.livemode === false);
			return id(charge.customer);
		},
		event(raw: Buffer, signature: string) {
			const event = stripe.webhooks.constructEvent(raw, signature, secret, 300);
			// The SDK enforces maximum age. Also reject implausibly future-dated deliveries.
			const times = signature
				.split(",")
				.filter((field) => field.startsWith("t="));
			requireMatch(
				times.length === 1 &&
					Number(times[0].slice(2)) <= Math.floor(Date.now() / 1000) + 300,
			);
			requireMatch(event.livemode === false && event.id.startsWith("evt_"));
			const object = event.data.object;
			// Events only locate a record. The caller re-reads authoritative
			// subscription state before committing an entitlement.
			return {
				id: event.id,
				...(object.object === "dispute"
					? { disputeCharge: id(object.charge) }
					: {}),
				customer: "customer" in object ? id(object.customer) : null,
				session: object.object === "checkout.session" ? object.id : null,
			};
		},
	};
}
