import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { mediaControl } from "../desktop/media-control.mjs";

const style = {
	layout: "split",
	background: "garden",
	offset: 52,
	captions: "ink",
	accent: "#77f3cc",
	captionY: 45,
	split: 42,
	focus: 21,
};
function slot() {
	let contents: Buffer | undefined;
	return {
		load: () => contents,
		save: (value: Buffer) => {
			contents = Buffer.from(value);
		},
	};
}
test("project deletion forgets both sources and formatting after restart without changing other projects", async () => {
	const store = { media: slot(), styles: slot() };
	const control = mediaControl(store);
	const id = "workshop";
	const value = resolve("examples/clock-workshop.mp4");
	await Promise.all([
		control.run({ action: "link", id, role: "source", value }),
		control.run({ action: "link", id, role: "background", value }),
		control.run({
			action: "save",
			id,
			value: { ...style, extra: "discard this" },
		}),
		control.run({ action: "save", id: "second", value: style }),
	]);
	const restored = mediaControl(store);
	const link = await restored.run({ action: "lookup", id, role: "source" });
	assert.deepEqual(Object.keys(link).sort(), ["fingerprint", "name", "size"]);
	assert.equal(link.name, "clock-workshop.mp4");
	assert.deepEqual(await restored.run({ action: "settings", id }), style);
	for (const offset of [-1, 96, 1.1])
		await assert.rejects(
			restored.run({ action: "save", id, value: { ...style, offset } }),
		);
	await assert.rejects(
		restored.run({ action: "save", id, value: { ...style, split: 99 } }),
	);
	await assert.rejects(
		restored.run({ action: "save", id: "../other", value: style }),
	);
	await Promise.all([
		restored.run({ action: "save", id, value: style }),
		restored.run({ action: "remove", id }),
	]);
	const reopened = mediaControl(store);
	for (const role of ["source", "background"])
		assert.equal(await reopened.run({ action: "lookup", id, role }), null);
	assert.equal(await reopened.run({ action: "settings", id }), null);
	assert.deepEqual(
		await reopened.run({ action: "settings", id: "second" }),
		style,
	);
});

test("desktop video playback rejects a missing session, other sites, non-video contexts and path substitution", () => {
	const control = mediaControl({ media: slot(), styles: slot() });
	const headers = {
		"sec-fetch-site": "same-origin",
		"sec-fetch-dest": "video",
		cookie: "firstcut_session=localtest",
	};
	const base = {
		method: "GET",
		url: "/api/desktop/media/recording/source",
		headers,
	};
	for (const req of [
		{ ...base, method: "POST" },
		{ ...base, url: "/api/desktop/media/../source" },
		{ ...base, url: `${base.url}?path=other` },
		{ ...base, headers: { ...headers, cookie: "firstcut_session=localtest2" } },
		{ ...base, headers: { ...headers, "sec-fetch-site": "cross-site" } },
		{ ...base, headers: { ...headers, "sec-fetch-dest": "empty" } },
		{ ...base, headers: {} },
	]) {
		let status = 0;
		control.serve(
			req,
			{
				writeHead(code: number) {
					status = code;
					return { end() {} };
				},
			},
			"localtest",
		);
		assert.equal(status, 403);
	}
});
