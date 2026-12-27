# Subscription testing

Phase 3 evaluates pricing and demand. This is the first implementation of Phase 4, brought forward at the founder's request. **Real payment mode is unavailable.** There are no verified paying customers or recurring revenue observations.

## Try the local checkout

After updating dependencies with `npm ci`, use `./start-private.command` on the prepared Mac. Open [Settings](https://127.0.0.1:44174/#settings) while signed in. Look for **Subscription → Test mode · Local simulation**. Choose **Review Starter**, then **Simulate decline** or **Confirm test payment**. The local checkout does not ask for card details or contact a processor. It creates a simulated access period of one calendar month, capped to the final day of a shorter month. It never bills or renews automatically.

| Test offer | Transcription time per UTC calendar month | Per recording |
| --- | ---: | ---: |
| Trial | 120 minutes | 30 minutes |
| Starter at a proposed $14.99 USD per month | 600 minutes | 30 minutes |

The allowance is a test assumption. Changing plans preserves used minutes. A downgrade can leave an account over the trial allowance until the next UTC month. Existing projects stay accessible. A recorded job reserves its minutes before recognition. Failed or canceled jobs release those minutes. A job already reserved can finish on its original reservation. Project count and storage limits stay the same.

**Cancel subscription** schedules a downgrade. **Resume subscription** reverses that choice before expiry. **Test refund** simulates a full refund and immediately restores trial limits. Each account has its own revision so a late browser action cannot replay a previous change. Local simulation and provider records are separate. Use `FIRSTCUT_BILLING=off` to disable testing and return to trial limits. The demo never enables billing. The standalone host starts with billing off unless explicitly configured.

## Stripe sandbox handoff

The provider adapter is pinned to the official stripe package in package-lock.json. Tests use the SDK with in-memory provider fixtures and signed events. No request has been made to Stripe for an actual checkout. A provider rehearsal needs a founder-authorized sandbox, a server-only test key, a single active licensed monthly USD Price of exactly 1,499 cents, and the matching webhook signing secret. See [Stripe subscription checkout](https://docs.stripe.com/billing/subscriptions/checkout) and [webhook verification](https://docs.stripe.com/webhooks/signature).

1. Use a disposable, isolated account directory. In the server process environment set FIRSTCUT_BILLING to stripe-test and supply FIRSTCUT_STRIPE_SECRET_KEY, FIRSTCUT_STRIPE_PRICE_ID and FIRSTCUT_STRIPE_WEBHOOK_SECRET through private configuration. Do not put secrets into chat, source, client variables, launch arguments or logs. FIRSTCUT rejects live keys, live events and unrecognized billing modes.
2. Use a verified local TLS certificate and an approved Stripe sandbox event forwarder to deliver POST requests to `https://127.0.0.1:44174/api/billing/webhook` for the private preview. Match the signing secret to that forwarder. Use checkout.session.completed, checkout.session.expired, invoice.paid, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted and charge.refunded. Forward the original bytes and Stripe-Signature. Keep the application private.
3. Sign in, select **Review Starter**, and use Stripe's hosted checkout with [test details](https://docs.stripe.com/testing) only. Confirm the return to Settings. Redirects alone grant no access. The server checks the bound account and checkout attempt, current subscription, paid invoice, single card payment and charge. It rejects a mismatched price and withholds paid access on overdue payment, disputes and full refunds. **Refresh status** reconciles pending or changed records. A missed early event may require a manual refresh.
4. Verify repeated events, declined cards, failed renewal, retry, checkout expiry, scheduled cancellation and reversal. Issue a test refund only through the approved Stripe sandbox. A refund and cancellation are separate actions. A full refund removes access, a partial refund currently leaves it unchanged, and neither inherently cancels future billing. End the test subscription in the sandbox and refresh before deleting the test account. After a database restore, recheck provider state before granting access. Backups suspend Stripe entitlements until reconciliation.

The app has no live switch. Provider acceptance, managed billing portal and payment-method updates, automated refund issuance, tax treatment, dispute operations, finalized prices, cancellation and refund terms, support, reconciliation after outages, and production approval remain outstanding. See [cost research](HOST-COSTS.md) and [test results](STATUS.md).
