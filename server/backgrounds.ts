import { createReadStream, realpathSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream";
import { backgrounds } from "../src/background-library.ts";
import { byteRange } from "./byte-range.ts";

const files = new Map<string, string>();
for (const name of [
	"CREDITS.txt",
	...backgrounds.flatMap(({ id }) => [`${id}.jpg`, `${id}.mp4`]),
])
	files.set(`/backgrounds/${name}`, name);

// Only bundled assets are served here. User videos require the device session
// and a saved project link. Stream ranges so a seek never loads both loops.
export function serveBackground(
	root: string,
	req: IncomingMessage,
	res: ServerResponse,
) {
	const name = files.get(req.url ?? "");
	if (!name || (req.method !== "GET" && req.method !== "HEAD")) {
		res.writeHead(404).end();
		return;
	}
	const file = join(root, name);
	let size: number;
	try {
		if (realpathSync(file) !== file) throw Error("Invalid packaged footage");
		size = statSync(file).size;
	} catch {
		res.writeHead(404).end();
		return;
	}
	const span = byteRange(req.headers.range, size);
	if (!span) {
		res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
		return;
	}
	const [start, end] = span;
	const partial = req.headers.range !== undefined;
	res.writeHead(partial ? 206 : 200, {
		"Content-Type": name.endsWith(".mp4")
			? "video/mp4"
			: name.endsWith(".jpg")
				? "image/jpeg"
				: "text/plain; charset=utf-8",
		"Content-Length": end - start + 1,
		"Accept-Ranges": "bytes",
		"Cache-Control": "private, no-cache",
		"Cross-Origin-Resource-Policy": "same-origin",
		"X-Content-Type-Options": "nosniff",
		...(partial ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
	});
	if (req.method === "HEAD") res.end();
	else
		pipeline(createReadStream(file, { start, end }), res, (error) => {
			if (error) res.destroy();
		});
}
