import { isBackground } from "../src/background-library.ts";
// Only requests forwarded from the authenticated Electron main frame reach
// this controller. The renderer receives metadata with no filename paths.
import { mediaLinks } from "./media-links.mjs";

const idPattern = /^[A-Za-z0-9_-]{1,80}$/;
const isRole = (role) => role === "source" || role === "background";

function validStyle(value) {
	if (!value || typeof value !== "object") throw Error("Invalid style");
	const {
		layout,
		background,
		captions,
		accent,
		split,
		captionY,
		focus,
		offset,
	} = value;
	const hasRange = (n, min, max) =>
		n === undefined || (Number.isInteger(n) && n >= min && n <= max);
	if (
		!["source", "portrait", "split"].includes(layout) ||
		!isBackground(background) ||
		!["off", "pop", "ink", "clean"].includes(captions) ||
		typeof accent !== "string" ||
		!/^#[0-9a-f]{6}$/i.test(accent) ||
		!hasRange(split, 35, 65) ||
		!hasRange(offset, 0, 95) ||
		!hasRange(captionY, 10, 84) ||
		!hasRange(focus, 0, 100)
	)
		throw Error("Invalid style");
	return {
		layout,
		background,
		captions,
		accent,
		split,
		captionY,
		focus,
		offset,
	};
}

export function mediaControl(store) {
	const links = mediaLinks(store.media);
	function styles() {
		const data = store.styles.load();
		return new Map(data ? JSON.parse(data.toString("utf8")) : []);
	}
	function save(styles) {
		store.styles.save(Buffer.from(JSON.stringify([...styles])));
	}
	async function operation({ action, id, role, value }) {
		if (typeof id !== "string" || !idPattern.test(id))
			throw Error("Invalid project");
		if (action === "settings") return styles().get(id) ?? null;
		if (action === "save") {
			const items = styles();
			items.set(id, validStyle(value));
			save(items);
			return true;
		}
		if (action === "remove" && role === undefined) {
			links.forget(id);
			const items = styles();
			if (items.delete(id)) save(items);
			return true;
		}
		if (!isRole(role)) throw Error("Invalid role");
		if (action === "link") return links.link(id, role, value);
		if (action === "lookup") return links.lookup(id, role);
		if (action === "remove") {
			links.forget(id, role);
			return true;
		}
		throw Error("Unknown media operation");
	}
	let previous = Promise.resolve();
	return {
		// Selection, relink and deletion must be ordered even when hashing a file.
		run(request) {
			const pending = previous.then(() => operation(request));
			previous = pending.then(
				() => {},
				() => {},
			);
			return pending;
		},
		serve(req, res, token) {
			const match =
				/^\/api\/desktop\/media\/([A-Za-z0-9_-]{1,80})\/(source|background)$/.exec(
					req.url,
				);
			if (
				!match ||
				!token ||
				!["HEAD", "GET"].includes(req.method) ||
				req.headers["sec-fetch-site"] !== "same-origin" ||
				req.headers["sec-fetch-dest"] !== "video" ||
				!req.headers.cookie?.split(/;\s*/).includes(`firstcut_session=${token}`)
			) {
				res.writeHead(403).end();
				return;
			}
			void links.stream(match[1], match[2], req, res).catch(() => {
				if (!res.headersSent) res.writeHead(404).end();
				else res.destroy();
			});
		},
	};
}
