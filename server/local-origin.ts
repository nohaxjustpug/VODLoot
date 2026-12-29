import type { IncomingMessage } from "node:http";
import { TLSSocket } from "node:tls";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
export function isTls(req: IncomingMessage) {
	return req.socket instanceof TLSSocket && req.socket.encrypted === true;
}

// One canonical HTTPS origin, with no port, path, credentials, wildcard or IP.
// Invalid configuration must stop the standalone host before it starts listening.
export function privateOrigin() {
	const value = process.env.VODLOOT_PRIVATE_ORIGIN;
	if (value === undefined) return undefined;
	const hostname = value.slice("https://".length);
	const labels = hostname.split(".");
	if (
		!value.startsWith("https://") ||
		hostname.length > 253 ||
		labels.length < 2 ||
		labels.some(
			(label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
		) ||
		!/[a-z]/.test(labels.at(-1) ?? "") ||
		hostname.endsWith(".localhost") ||
		!URL.canParse(value) ||
		new URL(value).origin !== value
	)
		throw Error(
			"Set VODLOOT_PRIVATE_ORIGIN to one HTTPS DNS origin without a trailing slash.",
		);
	return value;
}

export function checkoutOriginAllowed(origin: string) {
	const configured = privateOrigin();
	return configured !== undefined
		? origin === configured
		: origin.startsWith("https://") &&
				localHost.test(origin.slice("https://".length));
}

// The hosted issuer routes its private SSH bridge on a separate loopback
// port. Only the server-side listener can mark a request as coming from it.
const privateRequests = new WeakSet<IncomingMessage>();
export function markOperatorConnection(req: IncomingMessage) {
	privateRequests.add(req);
}
export function operatorConnection(req: IncomingMessage) {
	return privateRequests.has(req);
}
export function publicBetaRequest(req: IncomingMessage) {
	// The trust boundary is the listener, even when neither installer is staged.
	// Public credentials and cookies must never acquire operator privileges.
	return (
		privateOrigin() === "https://app.vodloot.com" && !operatorConnection(req)
	);
}

// A private reverse proxy must preserve Host and verify TLS to loopback.
// Forwarded headers are never used to establish a trusted peer, protocol or host.
export function localOrigin(req: IncomingMessage): string | null {
	const host = req.headers.host ?? req.headers[":authority"];
	if (typeof host !== "string" || !loopback.has(req.socket.remoteAddress ?? ""))
		return null;
	const configured = operatorConnection(req)
		? "https://localhost:44240"
		: privateOrigin();
	if (configured !== undefined) {
		if (
			!isTls(req) ||
			configured !== `https://${host}` ||
			(req.headersDistinct?.host?.length ?? 1) !== 1 ||
			(req.headersDistinct?.origin?.length ?? 1) !== 1
		)
			return null;
		return configured;
	}
	if (!localHost.test(host)) return null;
	return `${isTls(req) ? "https" : "http"}://${host}`;
}
