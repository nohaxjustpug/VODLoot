import assert from "node:assert/strict";
import test from "node:test";
import {
	type Publication,
	postLink,
	rankPosts,
	summarize,
} from "../src/intel-model.ts";

const item: Publication = {
	projectId: "workshop",
	momentId: "clip",
	platform: "TikTok",
	url: "",
	published: "2026-01-01",
	views: 100,
	likes: 5,
	comments: 2,
	shares: 3,
	retention: 50,
	revision: 1,
};

test("Intel calculates engagement over total views and averages only reported retention", () => {
	assert.deepEqual(
		summarize([item, { ...item, views: 300, retention: null }]),
		{
			views: 400,
			likes: 10,
			comments: 4,
			shares: 6,
			engagement: 5,
			retention: 50,
			measured: 1,
		},
	);
	assert.equal(summarize([item, { ...item, retention: 0 }]).retention, 25);
});

test("Intel distinguishes absent measurements, no views and actual zeroes", () => {
	assert.equal(summarize([]).retention, null);
	assert.equal(summarize([{ ...item, views: 0 }]).engagement, null);
	assert.equal(
		summarize([{ ...item, likes: 0, comments: 0, shares: 0 }]).engagement,
		0,
	);
});

test("Intel sorts missing metrics last and leaves the source list in place", () => {
	const posts = [
		{ ...item, retention: null },
		item,
		{ ...item, retention: 0, views: 50 },
	];
	assert.deepEqual(
		rankPosts(posts, "retention").map((row) => row.value),
		[50, 0, null],
	);
	assert.deepEqual(
		rankPosts(posts, "engagement").map((row) => row.value),
		[20, 10, 10],
	);
	assert.equal(posts[0].retention, null);
});

test("Intel only displays links to HTTPS posts without credentials", () => {
	assert.equal(
		postLink("https://example.org/a?b=c"),
		"https://example.org/a?b=c",
	);
	for (const value of [
		"",
		"data:text/plain,x",
		"javascript:alert(1)",
		"https://user:pass@example.org",
		"http://example.org",
		"https:///example.org",
		"https://example.org/\\path",
		"https://example.org/with space",
		`https://example.org/${"a".repeat(2048)}`,
		"/internal",
	]) {
		assert.equal(postLink(value), null);
	}
});
