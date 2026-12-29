// Isolated, signed-in local sandbox. No live switch or forwarded browser routes.
import { spawn } from "node:child_process";
import {
	generateKeyPairSync,
	randomBytes,
	randomUUID,
	verify,
} from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createAccounts } from "../server/accounts.ts";
import { startHost } from "../server/host.ts";
import { sandboxProvider } from "../server/stripe-test.ts";
import { localTls } from "../server/workspace.ts";
import { binary, cliEnv, profile, sandboxClient } from "./stripe-cli.ts";
import { rehearseRenewalWithClient } from "./stripe-renewal.ts";

const events = [
	"checkout.session.completed",
	"checkout.session.expired",
	"checkout.session.async_payment_succeeded",
	"checkout.session.async_payment_failed",
	"invoice.paid",
	"invoice.payment_failed",
	"customer.subscription.updated",
	"customer.subscription.deleted",
	"charge.refunded",
	"charge.dispute.created",
	"charge.dispute.closed",
];
const path = "/api/billing/webhook";
const ip = "127.0.0.1";
type Host = Awaited<ReturnType<typeof startHost>>;
function portOf(server: ReturnType<typeof createServer> | Host["httpServer"]) {
	const address = server.address();
	if (!address || typeof address === "string" || address.address !== ip)
		throw Error("Loopback required.");
	return address.port;
}

// The CLI posts only signed payloads to a temporary local socket. Pin the
// application's own certificate on the HTTPS hop and preserve the raw body.
export function relayTo(getHost: () => Host | undefined, ca: Buffer) {
	return createServer(
		{ requestTimeout: 30000, headersTimeout: 10000 },
		(req, res) => {
			const host = getHost();
			const signature = req.headers["stripe-signature"];
			if (
				req.url !== path ||
				req.method !== "POST" ||
				typeof signature !== "string" ||
				req.socket.remoteAddress !== ip
			)
				return res.writeHead(400).end();
			if (!host) return res.writeHead(503).end();
			const upstream = request(
				{
					host: ip,
					port: portOf(host.httpServer),
					ca,
					method: "POST",
					path,
					headers: {
						"Stripe-Signature": signature,
						"Content-Type": "application/json",
					},
					signal: AbortSignal.timeout(45000),
				},
				(r) => {
					r.resume();
					res.writeHead(r.statusCode ?? 503).end();
				},
			);
			upstream.on("error", () => {
				if (!res.headersSent) res.writeHead(503).end();
			});
			req.on("error", () => upstream.destroy());
			req.pipe(upstream);
		},
	);
}

function forward(port: number) {
	const child = spawn(
		binary,
		[
			"listen",
			...profile,
			"--skip-update",
			"--events-from",
			"@self",
			"--events",
			events.join(","),
			"--forward-to",
			`http://${ip}:${port}${path}`,
		],
		{ env: cliEnv, stdio: ["ignore", "pipe", "pipe"] },
	);
	const stopped = new Promise<void>((resolve) => {
		child.once("error", () => resolve());
		child.once("exit", () => resolve());
	});
	const secret = new Promise<string>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(Error("Stripe listener timed out.")),
			30000,
		);
		void stopped.then(() => {
			clearTimeout(timer);
			reject(Error("Stripe listener unavailable."));
		});
		for (const stream of [child.stdout, child.stderr]) {
			let buffer = "";
			stream.on("data", (chunk) => {
				buffer = (buffer + String(chunk)).slice(-4096);
				const value = buffer.match(/whsec_[a-zA-Z0-9]+(?=[^a-zA-Z0-9])/)?.[0];
				if (value) {
					clearTimeout(timer);
					resolve(value);
					buffer = "";
				}
			});
		}
	});
	return {
		secret,
		stopped,
		stop: () => {
			child.kill("SIGTERM");
		},
	};
}

// Attempt all cleanup even when the main check fails. Keep both outcomes
// visible without logging request bodies or Stripe exceptions.
export async function withCleanup(
	exercise: () => Promise<void>,
	cleanup: () => Promise<void>,
) {
	const failures: unknown[] = [];
	try {
		await exercise();
	} catch (error) {
		failures.push(error);
	}
	try {
		await cleanup();
	} catch (error) {
		console.error(
			"Could not verify test cleanup. Inspect the disposable checkout in the First Cut sandbox before retrying.",
		);
		failures.push(error);
	}
	if (failures.length) throw new AggregateError(failures);
}

async function run() {
	process.umask(0o077);
	const primary = process.argv[2] === "private";
	const mode = primary ? "app" : (process.argv[2] ?? "app");
	if (
		mode !== "app" &&
		mode !== "probe" &&
		mode !== "clock" &&
		mode !== "checkout"
	)
		throw Error("Unknown rehearsal.");
	const tier = process.argv[3] ?? "starter";
	if (
		tier !== "starter" &&
		(tier !== "pro" ||
			(mode !== "checkout" && mode !== "probe" && mode !== "clock"))
	)
		throw Error("Unexpected tier.");
	const { stripe, price, proPrice } = await sandboxClient(mode);
	if (tier === "pro" && !proPrice) throw Error("Pro price unavailable.");
	console.log(
		proPrice
			? "Verified Starter and Pro prices for VODLoot in Stripe test mode."
			: "Verified Starter price only. Pro checkout is disabled.",
	);
	if (mode === "clock") {
		try {
			console.log(
				"PASS sandbox renewal and clock cleanup",
				await rehearseRenewalWithClient(
					stripe,
					tier === "pro" && proPrice ? proPrice : price,
					tier,
				),
			);
		} catch (error) {
			console.error(
				error instanceof Error ? error.message : "Renewal rehearsal failed.",
			);
			process.exitCode = 1;
		}
		return;
	}
	if (primary) process.env.FIRSTCUT_PRIMARY_PREVIEW = "1";
	process.env.FIRSTCUT_PRIVATE_ACCOUNTS = "1";
	process.env.FIRSTCUT_BILLING = "stripe-test";
	const tls = localTls();
	if (!tls) throw Error("Private TLS required.");
	const ca = tls.cert;
	const temporary =
		mode !== "app"
			? await mkdtemp(join(tmpdir(), "firstcut-stripe-probe-"))
			: undefined;
	const directory = temporary
		? join(temporary, "accounts")
		: primary
			? resolve(process.env.FIRSTCUT_ACCOUNT_DIR || "../.firstcut-private")
			: resolve("..", ".firstcut-stripe-sandbox");
	process.env.FIRSTCUT_ACCOUNT_DIR = directory;
	let host: Host | undefined, listener: ReturnType<typeof forward> | undefined;
	const relay = relayTo(() => host, tls.cert);
	const interrupted = new Promise<void>((resolve) => {
		process.once("SIGTERM", () => resolve());
		process.once("SIGINT", () => resolve());
	});
	try {
		relay.listen(0, ip);
		await once(relay, "listening");
		listener = forward(portOf(relay));
		const secret = await listener.secret;
		const provider = sandboxProvider(stripe, price, secret, proPrice);
		await provider.verifyOffer();
		if (proPrice) await provider.verifyOffer("pro");
		let connected = true;
		void listener.stopped.then(() => {
			connected = false;
		});
		const pair = temporary ? generateKeyPairSync("ed25519") : undefined;
		host = await startHost(
			temporary
				? 0
				: primary
					? process.env.VODLOOT_LICENSE_KEY
						? 44238
						: 44174
					: 44176,
			{
				...provider,
				async checkout(...args) {
					if (!connected) throw Error("Stripe listener unavailable.");
					return provider.checkout(...args);
				},
			},
			primary ? "native" : "portable",
			undefined,
			pair ? { signingKey: pair.privateKey } : undefined,
		);
		const port = portOf(host.httpServer);
		console.log("Sandbox Checkout and signed webhook listener ready.");
		if (!temporary) {
			console.log(
				`Open https://${ip}:${port}/#${process.env.VODLOOT_LICENSE_KEY ? "desktop" : "plans"} in a browser that trusts your local certificate. Stop with Ctrl+C.`,
			);
			await Promise.race([interrupted, listener.stopped]);
			if (!connected) {
				console.error(
					"Stripe event listener stopped. Restart VODLoot to reconnect billing. Your workspace remains available.",
				);
				await interrupted;
			}
			return;
		}
		// Create a fresh private account, exercise real HTTPS checkout creation,
		// then watch for a signed event without refreshing the subscription.
		const op = createAccounts(directory, Date.now, provider);
		try {
			const origin = `https://${ip}:${port}`;
			let cookie = "",
				owner = "";
			function api(route: string, body?: object) {
				return new Promise<Record<string, unknown>>((resolve, reject) => {
					const req = request(
						{
							host: ip,
							port,
							ca,
							path: `/api/account/${route}`,
							method: body ? "POST" : "GET",
							headers: {
								Origin: origin,
								"Content-Type": "application/json",
								...(cookie
									? { Cookie: cookie, "X-Firstcut-Account": owner }
									: {}),
							},
							signal: AbortSignal.timeout(60000),
						},
						(res) => {
							let data = "";
							res.on("data", (d) => {
								data += d;
							});
							res.on("error", reject);
							res.on("end", () => {
								if (res.statusCode !== 200)
									return reject(Error("Private request failed."));
								cookie =
									res.headers["set-cookie"]?.[0]?.split(";")[0] ?? cookie;
								try {
									resolve(JSON.parse(data));
								} catch {
									reject(Error("Invalid response."));
								}
							});
						},
					);
					req.on("error", reject);
					req.end(body ? JSON.stringify(body) : undefined);
				});
			}
			const email = "sandbox-probe@example.invalid";
			owner = (
				(
					await api("register", {
						email,
						password: randomUUID(),
						code: op.issueCode("invite", email),
					})
				).account as { id: string }
			).id;
			const token = randomBytes(32).toString("hex");
			const activation = await api("device/start", { token });
			await api("devices", { action: "approve", code: activation.code });
			async function verifyPlan(plan: string) {
				const { license } = await api("device/refresh", { token });
				const [payload, signature] = String(license).split(".");
				if (
					!pair ||
					!verify(
						null,
						Buffer.from(payload),
						pair.publicKey,
						Buffer.from(signature, "base64url"),
					)
				)
					throw Error("Invalid signature.");
				const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
				if (claims.account !== owner || claims.plan !== plan)
					throw Error("Unexpected Mac access.");
				console.log("PASS signed Mac access", plan);
			}
			await verifyPlan("trial");
			const result = await api("billing", {
				action: "checkout",
				revision: 0,
				tier,
			});
			const url = new URL(String(result.url));
			const id = url.pathname.split("/").at(-1);
			if (
				result.status !== "pending" ||
				result.plan !== "trial" ||
				url.origin !== "https://checkout.stripe.com" ||
				!id ||
				!/^cs_test_[A-Za-z0-9]+$/.test(id)
			)
				throw Error("Unverified checkout.");
			const created = await stripe.checkout.sessions.retrieve(id);
			if (
				created.client_reference_id !== owner ||
				created.livemode !== false ||
				created.status !== "open" ||
				created.metadata?.owner !== owner ||
				!created.metadata.attempt ||
				created.mode !== "subscription"
			)
				throw Error("Unexpected checkout.");
			if (mode === "checkout") {
				console.log("Open this disposable Stripe test form within 15 minutes.");
				console.log(url.href);
				const attempt = created.metadata.attempt;
				let stopped = false;
				void Promise.race([interrupted, listener.stopped]).then(() => {
					stopped = true;
				});
				async function expectPlan(status: string, plan: string, seconds = 60) {
					for (let i = 0; i < seconds; i++) {
						const current = await api("billing");
						if (current.status === status && current.plan === plan)
							return current;
						if (stopped) break;
						await wait(1000);
					}
					throw Error("Account status timeout.");
				}
				const exercise = async () => {
					const paid = await expectPlan("active", tier, 900);
					await verifyPlan(tier);
					console.log(
						`PASS signed checkout activated ${tier} without refresh.`,
					);
					const scheduled = await api("billing", {
						action: "cancel",
						revision: paid.revision,
					});
					if (scheduled.status !== "canceling" || scheduled.plan !== tier)
						throw Error("Cancellation failed.");
					const resumed = await api("billing", {
						action: "resume",
						revision: scheduled.revision,
					});
					if (resumed.status !== "active" || resumed.plan !== tier)
						throw Error("Resume failed.");
					console.log("PASS scheduled cancellation and resumed renewal.");
				};
				const cleanup = async () => {
					const session = await stripe.checkout.sessions.retrieve(id);
					if (
						session.id !== id ||
						session.livemode !== false ||
						session.client_reference_id !== owner ||
						session.metadata?.owner !== owner ||
						session.metadata.attempt !== attempt
					)
						throw Error("Session mismatch.");
					if (session.status === "open") {
						await stripe.checkout.sessions.expire(id);
						console.log("Unused test checkout expired.");
					} else if (
						session.status === "complete" &&
						typeof session.subscription === "string" &&
						typeof session.customer === "string"
					) {
						const sub = await stripe.subscriptions.retrieve(
							session.subscription,
							{ expand: ["latest_invoice"] },
						);
						if (
							sub.id !== session.subscription ||
							sub.customer !== session.customer ||
							sub.livemode !== false ||
							sub.metadata?.owner !== owner ||
							sub.metadata.attempt !== attempt ||
							sub.items.data.length !== 1 ||
							sub.items.data[0].price.id !== (tier === "pro" ? proPrice : price)
						)
							throw Error("Subscription mismatch.");
						const refundPayment = async () => {
							const bill = sub.latest_invoice;
							if (
								!bill ||
								typeof bill === "string" ||
								bill.customer !== session.customer ||
								bill.livemode !== false ||
								bill.parent?.subscription_details?.subscription !== sub.id ||
								bill.billing_reason !== "subscription_create" ||
								bill.status !== "paid"
							)
								throw Error("Unexpected invoice.");
							const payments = await stripe.invoicePayments.list({
								invoice: bill.id,
								status: "paid",
								limit: 2,
							});
							const paid = payments.data[0];
							const intent = paid?.payment.payment_intent;
							if (
								payments.has_more ||
								payments.data.length !== 1 ||
								paid.livemode !== false ||
								paid.invoice !== bill.id ||
								paid.amount_paid !== bill.total ||
								typeof intent !== "string"
							)
								throw Error("Unexpected payment.");
							const refund = await stripe.refunds.create(
								{ payment_intent: intent },
								{ idempotencyKey: `firstcut-drill-${attempt}` },
							);
							if (
								refund.payment_intent !== intent ||
								refund.status !== "succeeded" ||
								refund.amount !== bill.total
							)
								throw Error("Refund failed.");
							console.log("Test payment refunded.");
							await expectPlan("refunded", "trial");
							await verifyPlan("trial");
							console.log("PASS signed refund restored trial access.");
						};
						const cancelSubscription = async () => {
							const canceled = await stripe.subscriptions.cancel(sub.id, {
								invoice_now: false,
								prorate: false,
							});
							if (canceled.id !== sub.id || canceled.status !== "canceled")
								throw Error("Cleanup failed.");
							console.log("Disposable test subscription canceled.");
							await expectPlan("canceled", "trial");
							console.log("PASS signed cancellation confirmed.");
						};
						await withCleanup(refundPayment, cancelSubscription);
					} else throw Error("Verify disposable test resources.");
				};
				await withCleanup(exercise, cleanup);
				return;
			}
			console.log(
				"Verified account-bound sandbox Checkout. Expiring without payment.",
			);
			const expired = await stripe.checkout.sessions.expire(id);
			if (expired.status !== "expired" || expired.livemode !== false)
				throw Error("Expiry failed.");
			for (let i = 0; i < 60; i++) {
				const state = await api("billing");
				if (state.plan !== "trial")
					throw Error("Unpaid session granted access.");
				if (state.status === "expired") {
					await verifyPlan("trial");
					console.log(
						"PASS provider-signed checkout.session.expired received by VODLoot. Trial access preserved.",
					);
					return;
				}
				await wait(1000);
			}
			throw Error("Signed event timeout.");
		} finally {
			op.close();
		}
	} finally {
		listener?.stop();
		relay.close();
		await host?.close();
		if (temporary) await rm(temporary, { recursive: true, force: true });
	}
}
if (import.meta.main)
	run().catch(() => {
		console.error(
			"Sandbox connection or delivery check failed. Verify the firstcut CLI sandbox login, permissions, build, speech setup and private storage. Use FIRSTCUT_BILLING=off npm run beta for an offline workspace.",
		);
		process.exitCode = 1;
	});
