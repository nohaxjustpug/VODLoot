import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import {
	maxRecordingMinutes,
	type PaidTier,
	proMonthlyMinutes,
	proRecordingMinutes,
	starterMonthlyMinutes,
	starterRecordingMinutes,
	trialMonthlyMinutes,
} from "../src/recording-limits.ts";
import type { LocalLicense } from "./licensing.ts";
import { type StripeState, stripeProvider } from "./stripe-test.ts";

export const billingSchema = `
 CREATE TABLE subscriptions(
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK(mode IN ('local','stripe-test')),
    status TEXT NOT NULL CHECK(status IN ('pending','active','canceling','expired','past_due','canceled','refunded')),
    ends_at INTEGER, revision INTEGER NOT NULL, attempt TEXT NOT NULL UNIQUE,
    checkout TEXT UNIQUE, customer TEXT UNIQUE, subscription TEXT UNIQUE,
    PRIMARY KEY(user_id,mode)
 );
 CREATE TABLE billing_events(
    event_id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,processed_at INTEGER NOT NULL
 );
`;
type Mode = "local" | "stripe-test";
type Row = {
	tier: PaidTier;
	user_id: string;
	status: StripeState["status"];
	ends_at: number | null;
	revision: number;
	attempt: string;
	checkout: string | null;
	customer: string | null;
	subscription: string | null;
};
export type Provider = Pick<
	ReturnType<typeof stripeProvider>,
	"checkout" | "event" | "read" | "setCancellation"
> &
	Partial<
		Pick<
			ReturnType<typeof stripeProvider>,
			"chargeCustomer" | "proAvailable" | "expireCheckout"
		>
	>;
export class BillingError extends Error {
	status: number;
	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

function conflict(): never {
	throw new BillingError(
		409,
		"Subscription changed. Refresh Settings before retrying.",
	);
}
function nextMonth(time: number) {
	const date = new Date(time);
	const day = date.getUTCDate();
	date.setUTCDate(1);
	date.setUTCMonth(date.getUTCMonth() + 1);
	const last = new Date(
		Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
	).getUTCDate();
	date.setUTCDate(Math.min(day, last));
	return date.getTime();
}
const invalid = () =>
	new BillingError(
		400,
		"This action is unavailable for the current test subscription.",
	);
const unavailable = () =>
	new BillingError(
		503,
		"Test billing is unavailable. Refresh the status before retrying.",
	);
export function billingStore(
	db: DatabaseSync,
	transaction: <T>(fn: () => T) => T,
	now: () => number,
	mode: string = process.env.FIRSTCUT_BILLING ?? "off",
	provider?: Provider,
	isOwner: (id: string) => boolean = () => false,
	localAccess?: LocalLicense["current"],
) {
	if (mode !== "off" && mode !== "local" && mode !== "stripe-test")
		throw Error("FIRSTCUT_BILLING must be off, local or stripe-test.");
	const stripe =
		mode === "stripe-test" ? (provider ?? stripeProvider()) : undefined;
	const lookup = db.prepare(
		"SELECT * FROM subscriptions WHERE user_id=? AND mode=?",
	);
	function row(id: string) {
		return lookup.get(id, mode) as Row | undefined;
	}
	const tester = db.prepare("SELECT 1 FROM tester_grants WHERE user_id=?");
	function view(id: string) {
		if (localAccess) {
			const local = localAccess();
			return {
				mode: mode as Mode,
				plan: local?.plan ?? "trial",
				status: "active" as const,
				endsAt: local?.expiresAt ?? null,
				revision: 0,
				tester: local?.source === "tester",
				ownerAccess: false as const,
			};
		}
		if (isOwner(id))
			return {
				mode: mode as Mode,
				plan: "pro" as const,
				ownerAccess: true as const,
				tester: false as const,
				status: "active" as const,
				endsAt: null,
				revision: 0,
			};
		if (tester.get(id))
			return {
				mode: mode as Mode,
				plan: "pro" as const,
				tester: true as const,
				status: "active" as const,
				endsAt: null,
				revision: 0,
			};

		const state = row(id);
		const endsAt = state?.ends_at ?? null;
		const subscribed =
			state?.status === "active" || state?.status === "canceling";
		const valid = subscribed && endsAt !== null && endsAt > now();
		return {
			mode: mode as Mode,
			plan: valid ? state.tier : ("trial" as const),
			...(state?.tier === "pro" ? { tier: state.tier } : {}),
			...(stripe?.proAvailable === false ? { proAvailable: false } : {}),
			status:
				subscribed && !valid
					? stripe
						? "past_due"
						: "expired"
					: (state?.status ?? "trial"),
			endsAt,
			revision: state?.revision ?? 0,
		};
	}
	function recordingMinutes(id: string) {
		const plan = view(id).plan;
		return plan === "pro"
			? proRecordingMinutes
			: plan === "starter"
				? starterRecordingMinutes
				: maxRecordingMinutes;
	}
	function maxSeconds(id: string) {
		const plan = view(id).plan;
		return (
			(plan === "pro"
				? proMonthlyMinutes
				: plan === "starter"
					? starterMonthlyMinutes
					: trialMonthlyMinutes) * 60
		);
	}
	function store(
		owner: string,
		previous: Row | undefined,
		record: Omit<Row, "user_id" | "revision">,
	) {
		if (row(owner)?.revision !== previous?.revision) conflict();
		db.prepare(`INSERT INTO subscriptions(user_id,mode,status,ends_at,revision,attempt,checkout,customer,subscription,tier)
   VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,mode) DO UPDATE SET
   status=excluded.status,ends_at=excluded.ends_at,revision=excluded.revision,attempt=excluded.attempt,
   checkout=excluded.checkout,customer=excluded.customer,subscription=excluded.subscription,tier=excluded.tier`).run(
			owner,
			mode,
			record.status,
			record.ends_at,
			(previous?.revision ?? 0) + 1,
			record.attempt,
			record.checkout,
			record.customer,
			record.subscription,
			record.tier,
		);
		return view(owner);
	}
	function start(owner: string, old: Row | undefined, tier: PaidTier) {
		if (tier === "pro" && stripe?.proAvailable === false)
			throw new BillingError(
				503,
				"Pro checkout is unavailable. Choose Starter or try again later.",
			);
		return store(owner, old, {
			tier,
			attempt: randomUUID(),
			status: stripe ? "pending" : "active",
			ends_at: stripe ? null : nextMonth(now()),
			checkout: null,
			customer: null,
			subscription: null,
		});
	}
	// A webhook can win the race with the Settings request which triggered
	// it. Accept only an identical result for the same checkout attempt.
	function matches(current: Row | undefined, old: Row, state: StripeState) {
		return (
			current?.attempt === old.attempt &&
			current.tier === old.tier &&
			current.checkout === old.checkout &&
			current.status === state.status &&
			current.ends_at === state.endsAt &&
			current.subscription === state.subscription &&
			current.customer === state.customer
		);
	}
	function sync(old: Row, snapshot: StripeState) {
		if (
			(old.customer && snapshot.customer !== old.customer) ||
			(old.subscription && snapshot.subscription !== old.subscription)
		)
			throw unavailable();
		if (matches(row(old.user_id), old, snapshot)) return view(old.user_id);
		return store(old.user_id, old, {
			...old,
			status: snapshot.status,
			ends_at: snapshot.endsAt,
			customer: snapshot.customer,
			subscription: snapshot.subscription,
		});
	}
	async function change(
		owner: string,
		input: Record<string, unknown>,
		origin: string,
		guard: () => void,
	) {
		if (mode === "off") throw new BillingError(404, "Billing disabled.");
		const { action, revision } = input;
		const tier = input.tier === undefined ? "starter" : input.tier;
		if (
			typeof action !== "string" ||
			!Number.isSafeInteger(revision) ||
			(tier !== "starter" && tier !== "pro") ||
			(input.tier !== undefined &&
				action !== "checkout" &&
				action !== "decline") ||
			Object.keys(input).length !== (input.tier === undefined ? 2 : 3)
		)
			throw invalid();
		guard();
		if (isOwner(owner))
			throw new BillingError(
				403,
				"The workspace owner already has free Pro access.",
			);
		if (tester.get(owner))
			throw new BillingError(
				403,
				"Tester access includes Pro without a payment or subscription.",
			);
		let old = row(owner);
		if (action === "checkout" && old?.status === "pending" && old.tier !== tier)
			conflict();
		if ((old?.revision ?? 0) !== revision) conflict();
		const status = view(owner).status;
		if (!stripe) {
			return transaction(() => {
				if (action === "refresh") return view(owner);
				if (["trial", "expired", "refunded", "canceled"].includes(status)) {
					if (action === "decline")
						throw new BillingError(
							402,
							"Test payment declined. Your plan has not changed.",
						);
					if (action === "checkout") return start(owner, old, tier);
				}
				if (!old) throw invalid();
				if (action === "cancel" && status === "active")
					return store(owner, old, { ...old, status: "canceling" });
				if (action === "resume" && status === "canceling")
					return store(owner, old, { ...old, status: "active" });
				if (
					action === "refund" &&
					(status === "active" || status === "canceling")
				)
					return store(owner, old, {
						...old,
						status: "refunded",
						ends_at: now(),
					});
				throw invalid();
			});
		}
		try {
			if (
				action === "checkout" &&
				(!old || old.status === "canceled" || old.status === "expired")
			) {
				transaction(() => start(owner, old, tier));
				old = row(owner);
			}
			if (!old && action === "refresh") return view(owner);
			if (!old) throw invalid();
			const current = old;
			if (
				!current.checkout &&
				current.status === "pending" &&
				(action === "checkout" || action === "refresh")
			) {
				const session = await stripe.checkout(
					owner,
					current.attempt,
					origin,
					current.tier,
				);
				const result = transaction(() =>
					store(owner, current, { ...current, checkout: session.id }),
				);
				guard();
				return action === "checkout" ? { ...result, url: session.url } : result;
			}
			if (action === "expire") {
				if (current.status !== "pending" || !stripe.expireCheckout)
					throw invalid();
				const sessionId = current.checkout;
				// A previous request may have timed out before the session ID
				// reached us. Refresh first to recover the idempotent attempt.
				if (!sessionId)
					throw new BillingError(
						409,
						"Refresh status to find your Stripe checkout before closing it.",
					);
				// Verify account, attempt and session before expiring an open link.
				// An incomplete payment can also be pending but has no Checkout URL.
				const read = () =>
					stripe.read(sessionId, owner, current.attempt, current.tier);
				let state = await read();
				if (state.status === "pending" && state.url && !state.subscription) {
					guard();
					if (row(owner)?.revision !== current.revision) conflict();
					try {
						await stripe.expireCheckout(sessionId, current.attempt);
					} catch {
						// A payment or automatic expiration might have won the race.
					}
					state = await read();
				}
				guard();
				if (state.status === "pending")
					throw new BillingError(
						409,
						"Stripe has not confirmed closure. Refresh status before choosing another plan.",
					);
				return transaction(() => sync(current, state));
			}
			if (!current.checkout) throw invalid();
			if (action === "cancel" || action === "resume") {
				if (
					!current.subscription ||
					!(action === "cancel"
						? ["active", "past_due"].includes(status)
						: status === "canceling")
				)
					throw invalid();
				await stripe.setCancellation(
					current.subscription,
					action === "cancel",
					`${current.attempt}-${revision}-${action}`,
				);
			} else if (
				action !== "refresh" &&
				!(action === "checkout" && current.status === "pending")
			)
				throw invalid();
			const snapshot = await stripe.read(
				current.checkout,
				owner,
				current.attempt,
				current.tier,
			);
			guard();
			const result = transaction(() => sync(current, snapshot));
			return action === "checkout" &&
				snapshot.status === "pending" &&
				snapshot.url
				? { ...result, url: snapshot.url }
				: result;
		} catch (error) {
			if (error instanceof BillingError) throw error;
			throw unavailable();
		}
	}
	async function webhook(req: IncomingMessage) {
		if (!stripe) return 404;
		const signature = req.headers["stripe-signature"];
		if (req.method !== "POST" || typeof signature !== "string") return 400;
		const chunks: Buffer[] = [];
		let total = 0;
		let event: ReturnType<Provider["event"]>;
		try {
			for await (const chunk of req.iterator({ destroyOnReturn: false })) {
				total += chunk.length;
				if (total > 512 * 1024) return 413;
				chunks.push(chunk);
			}
			event = stripe.event(Buffer.concat(chunks), signature);
		} catch {
			return 400;
		}
		const seen = () =>
			db.prepare("SELECT 1 FROM billing_events WHERE event_id=?").get(event.id);
		if (seen()) return 200;
		// Stripe's dispute object identifies a charge rather than a customer.
		const customer =
			event.disputeCharge && stripe.chargeCustomer
				? await stripe.chargeCustomer(event.disputeCharge)
				: event.customer;
		const current = db
			.prepare(
				"SELECT * FROM subscriptions WHERE mode='stripe-test' AND (checkout=? OR customer=?)",
			)
			.get(event.session, customer) as Row | undefined;
		if (!current?.checkout) return 200;
		// Deliveries can be concurrent and out of order. Read the provider's current
		// record and use a revision check before applying it and recording delivery.
		const state = await stripe.read(
			current.checkout,
			current.user_id,
			current.attempt,
			current.tier,
		);
		return transaction(() => {
			if (seen()) return 200;
			const latest = row(current.user_id);
			if (
				latest?.revision !== current.revision &&
				!matches(latest, current, state)
			)
				return 503;
			sync(current, state);
			db.prepare("INSERT INTO billing_events VALUES(?,?,?)").run(
				event.id,
				current.user_id,
				now(),
			);
			return 200;
		});
	}
	return {
		mode,
		enabled: mode !== "off",
		view,
		change,
		maxSeconds,
		recordingMinutes,
		webhook,
	};
}
