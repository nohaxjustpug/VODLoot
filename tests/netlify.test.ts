import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

test("Netlify rebuilds public inputs and skips internal changes only with evidence", (t) => {
	const cwd = mkdtempSync(join(tmpdir(), "vodloot-git-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const git = (...args: string[]) =>
		execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
	git("init", "-q");
	const script = resolve("scripts/skip-marketing-build.sh");
	const check = (
		before: string,
		after: string,
		expected: number,
		label: string,
	) => {
		const result = spawnSync("sh", [script], {
			cwd,
			env: { ...process.env, CACHED_COMMIT_REF: before, COMMIT_REF: after },
		});
		assert.equal(result.status, expected, label);
	};
	const empty = git("write-tree");
	check("", empty, 1, "first deployment");
	check(empty, empty, 1, "explicit rebuild");
	check("missing-ref", empty, 1, "shallow history");
	for (const [file, expected] of [
		["marketing/notes.md", 0],
		["marketing/list.csv", 0],
		["server/private.ts", 0],
		["marketing/pages.ts", 1],
		["marketing/site.css", 1],
		["src/reveal.js", 1],
		["src/plans.ts", 1],
		["public/vodloot.svg", 1],
		["tests/marketing.test.ts", 1],
		["netlify.toml", 1],
	] as const) {
		const before = git("write-tree");
		const path = join(cwd, file);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, "fixture");
		git("add", "-f", "--", file);
		const after = git("write-tree");
		check(before, after, expected, file);
		check(after, before, expected, `delete ${file}`);
	}
	check(empty, git("write-tree"), 1, "mixed app, site and docs");
});
