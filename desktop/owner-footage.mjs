import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";

// Opt-in only. The private cut sheet also contains original file names and
// edit points. Whitelist the four fields that can travel with the owner copy.
export function ownerFootage(dir = resolve(".tools/starter-024")) {
	const folder = join(dir, "footage");
	const selections = JSON.parse(
		readFileSync(join(dir, "choices.json"), "utf8"),
	);
	return { folder, clips: reviewSelections(selections, folder) };
}
export function reviewSelections(selections, folder) {
	const ids = new Set();
	let bytes = 0;
	assert(
		Array.isArray(selections) && selections.length === 20,
		"Expected the complete private pack",
	);
	const clips = selections.map(({ id, title, category, seconds }) => {
		assert(
			typeof id === "string" &&
				/^(?:gta-(?:0[1-9]|1[0-6])|extra-0[1-4])$/.test(id) &&
				!ids.has(id),
			"Check clip identifier",
		);
		ids.add(id);
		assert(
			typeof title === "string" &&
				title.trim() &&
				title.length <= 64 &&
				!/[<>\\/]/.test(title),
		);
		assert.equal(category, id.startsWith("gta-") ? "Mega Ramp" : "Parkour");
		assert(
			Number.isFinite(seconds) && seconds > 0 && seconds < 120,
			"Invalid clip duration",
		);
		for (const ext of ["jpg", "mp4"]) {
			const path = join(folder, `${id}.${ext}`);
			const file = lstatSync(path);
			assert(
				file.isFile() &&
					file.nlink === 1 &&
					realpathSync(path) === path &&
					file.size > 0,
				"Invalid private clip asset",
			);
			bytes += file.size;
		}
		return {
			id,
			title,
			category,
			seconds: Math.round(seconds),
			ownerOnly: true,
		};
	});
	assert(
		bytes <= 176 * 1024 * 1024,
		"Keep the private installer within its size limit",
	);
	return clips;
}
