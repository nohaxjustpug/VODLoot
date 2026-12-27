import type { IncomingMessage } from "node:http";
import { TLSSocket } from "node:tls";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
export function isTls(req: IncomingMessage) {
	return req.socket instanceof TLSSocket && req.socket.encrypted === true;
}

// Use the direct connection. The local launchers do not trust forwarded headers.
export function localOrigin(req: IncomingMessage): string | null {
	const host = req.headers.host ?? req.headers[":authority"];
	if (
		typeof host !== "string" ||
		!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
		!loopback.has(req.socket.remoteAddress ?? "")
	)
		return null;
	return `${isTls(req) ? "https" : "http"}://${host}`;
}
