const originals = {
	drop: {
		title: "Tumbili Kings Dominion Front POV // NEW 2022 ROLLER COASTER",
		author: "The Coaster Scoop",
		source:
			"https://commons.wikimedia.org/wiki/File:Tumbili_Kings_Dominion_POV.webm",
		license: "CC BY 3.0",
		terms: "https://creativecommons.org/licenses/by/3.0/",
	},
	garden: {
		title: "Manifold Garden B-roll",
		author: "William Chyr",
		source:
			"https://commons.wikimedia.org/wiki/File:Manifold_Garden_B-roll.webm",
		license: "CC BY-SA 4.0",
		terms: "https://creativecommons.org/licenses/by-sa/4.0/",
	},
} as const;

function credited(clip: (typeof originals)[keyof typeof originals]) {
	const changes =
		"Trimmed, muted, resized and cropped for split screen. Looped as needed.";
	const terms =
		clip.license === "CC BY-SA 4.0"
			? "Original and adaptation"
			: "Background footage";
	return {
		...clip,
		credit: [
			`“${clip.title}” by ${clip.author}.`,
			clip.source,
			changes,
			`${terms} under ${clip.license} • ${clip.terms}`,
		].join("\n"),
	};
}

export const footage = {
	drop: credited(originals.drop),
	garden: credited(originals.garden),
};
