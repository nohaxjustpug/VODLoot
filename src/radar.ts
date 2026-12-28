import type { Moment, Segment } from "./engine.ts";

// Original synthetic editor preferences. Each pair prefers the cut on the left.
// These are design examples, not viewer behavior or a forecast of popularity.
// "|" separates consecutive transcript cues, including mid-sentence captions.
const preferences = [
	[
		"We thought the alarm meant a fire.|Instead it was the kitchen timer.",
		"We thought the alarm meant a fire.|Now we have a timer.",
	],
	[
		"The missing key turned out to be inside the safe.",
		"The key is inside the safe now.",
	],
	[
		"I tried every road but the river route.|We finally reached the summit.",
		"I tried every road all summer.|We finally reached the summit.",
	],
	[
		"We expected an apology.|What we got instead was a standing ovation.",
		"We expected an apology.|We also expected to hear the result.",
	],
	[
		"The display read zero.|But the meter was wired backwards.",
		"The display read zero.|Now the meter shows zero.",
	],
	[
		"My suitcase held everything except the plane ticket.",
		"My suitcase held all the items that I found.",
	],

	[
		"Why was my tent soaked inside?|The rain fly was dry. The leak turned out to be my water bottle.",
		"Why was my tent soaked inside?|The rain fly was dry. Can you guess why?",
	],
	[
		"How do you win a race without running?|Our team built a sail and crossed the line in nine seconds.",
		"Our team built a sail and crossed the line in nine seconds.",
	],
	[
		"Where did the missing ballots go?|We found them in the shredder bin.",
		"Where did the missing ballots go?|We checked the desks and then",
	],
	[
		"When a wheel jammed, the whole parade stopped.|One drop of soap fixed it.",
		"It jammed, so that happened.|One drop of soap fixed it.",
	],
	[
		"The batteries charged twice as fast after we moved the fan.",
		"And then it charged twice as fast after we moved the fan.",
	],
	[
		"A flock of geese landed on the runway.|Instead of chasing them we played a recording of a dog.",
		"Instead of chasing them we played a recording of a dog.",
	],
	[
		"I thought the bridge would break.|It held. The truck did not.",
		"I thought the bridge would break.",
	],
	[
		"I expected a fish. Instead I pulled up a wedding ring.",
		"I was by the water with a fishing rod for most of the morning.",
	],
	[
		"One wrong digit sent the pizza 42 miles away.",
		"There were some updates about the pizza and the address.",
	],
	[
		"The first dive lasted just 8 seconds.|The second broke the county record!",
		"The first dive lasted just 8 seconds.|The second broke the county record!|Next up, how was practice?",
	],
	[
		"What made our band sound better?|We unplugged my microphone.",
		"What made our band sound better?|We unplugged my microphone.|Anyway, let's move on.",
	],
	[
		"The secret to baking a crisp crust is a hot pan.",
		"The secret to baking a crisp crust is a hot pan.|What are we doing tomorrow?",
	],
	[
		"I missed the final shot, but the rebound went straight in!",
		"I missed the final shot, but",
	],
	[
		"Watch the dog at the finish line.|She won by a nose!",
		"We will have a look at the video after the introductions.",
	],
	[
		"The kitten slept in my shoe.|Now I check before putting them on.",
		"Okay guys, welcome back to the channel.|The kitten slept in my shoe.|Now I check before putting them on.",
	],
	[
		"We rebuilt the roof in one afternoon.",
		"Can you hear me?|We rebuilt the roof in one afternoon.",
	],
	[
		"My neighbor used a ladder to rescue the drone.",
		"My neighbor used a ladder to rescue the drone.|Um yeah okay, so anyway.",
	],
	[
		"The tide took the chairs. We ate dinner standing up.",
		"The tide took the chairs. We ate dinner standing up.|Subscribe for more!",
	],
	[
		"How did a rabbit get into my bag?|I finally found a hole in the lining.",
		"Why pay full price?|Use code RABBIT for 20 percent off!",
	],
	[
		"I baked a pie in a parking lot.",
		"Did you hear about our sponsor?|Get a free trial today!",
	],
	[
		"The second drop broke the glass.",
		"This episode is brought to you by an excellent shop.|The second drop broke the glass.",
	],
	[
		"A towel under the door kept the smoke out.",
		"A towel under the door kept the smoke out.|Check the link in the description.",
	],
	[
		"We sold all 70 pies before lunch.",
		"To recap, we sold all 70 pies before lunch.",
	],
	[
		"I finally beat the puzzle on my last move.",
		"As I said earlier, I finally beat the puzzle on my last move.",
	],
	[
		"The solar oven reached a hundred degrees.",
		"The solar oven reached a hundred degrees and",
	],
	[
		"The referee raised the flag.|But the runner had already crossed the line.",
		"The referee raised the flag.|But the runner had already crossed the line.|Coming up next is the weather report.",
	],
	[
		"What did the winning design cost?|Two dollars. The cardboard was free.",
		"What did the winning design cost?",
	],
	[
		"I made a chair from a fallen tree.|The first person to sit on it was the park ranger.",
		"I made a chair from a fallen tree.|The first person to sit on it was",
	],
	[
		"My parents built a canoe in the garage.|It floated all the way home.",
		"Yeah, well, uh, I mean, okay.|It floated all the way home.",
	],
];

const turnPattern =
	/\b(?:instead|until|suddenly|finally|because|turned out|but|except|realized|discovered|found|won|lost|ended up|as a result|fixed|solved|worked|now|actually|in the end)\b/i;
function describe(text: string) {
	const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const filler = tokens.filter((t) =>
		/^(uh+|um+|erm|okay|ok|yeah|well|like|so|hmm+|oh|ah|right|anyway|yep|yup|mean|i|you|know)$/.test(
			t,
		),
	).length;
	// A stream setup check often has the shape of a strong question. Restrict
	// this signal to the opening so quoted dialogue inside a story survives.
	const technicalCheck =
		/^(?:(?:ok(?:ay)?|hey|so|chat|hello)[, ]+)?(?:can (?:you(?: all| guys)?|anyone|anybody|everyone|everybody) (?:hear (?:me|us)|see (?:my|the) screen)|(?:sound|mic(?:rophone)?) check|is (?:my|the|this) (?:mic(?:rophone)?|audio|sound) (?:on|working))\b/i.test(
			text,
		);
	const question = !technicalCheck && /\?/.test(text);
	const lead =
		/^(?:what|why|how|who|when|where|watch|imagine|here['’]s|the (?:secret|biggest|worst|best)|i (?:thought|expected|bet|lost|tried))\b/i.test(
			text,
		);
	return {
		words: tokens.length,
		hook: !technicalCheck && (lead || question),
		question,
		dependent:
			/^(?:he|she|it|that|those|they|this|then|and|so|but|because|instead|which|also|anyway)\b/i.test(
				text,
			),
		complete: /[.!]["”']?$/.test(text) && !/\.\.\.$/.test(text),
		dangling:
			/(?:\b(?:the|because|so|or|and|but|that|was|were|is|to|when|if|a|my)|[,;:…-]|\.\.\.)$/i.test(
				text,
			),
		contrast:
			/\b(?:instead|but|except|turned out|however|rather than|actually|after all|turns out)\b/i.test(
				text,
			),
		turn: turnPattern.test(text),
		detail: /\b(?:\d+|twice|half|double|seconds?|first|last|dollars?)\b/i.test(
			text,
		),
		reaction: /[!]|\b(?:no way|can['’]t believe|unbelievable)\b/i.test(text),
		ad: /\b(?:sponsor(?:ed|ship|s)?|brought to you by|(?:discount|promo|use (?:the|my)|use) code|link in (?:my bio|the description)|special offer|free trial|subscribe|smash (?:that|the) like|like and subscribe)\b/i.test(
			text,
		),
		padding:
			technicalCheck ||
			!tokens.length ||
			(tokens.length >= 3 && filler >= tokens.length * 0.6) ||
			/\b(?:check (?:the )?audio|welcome back|coming up next|move on|next up|be right back|thanks for watching|hold on a second)\b/i.test(
				text,
			),
		recap:
			/\b(?:to recap|quick recap|as (?:we|i) said|as (?:we|i) mentioned|once again)\b/i.test(
				text,
			),
	};
}
type Cue = ReturnType<typeof describe>;
function scan() {
	return {
		words: 0,
		substantive: 0,
		contrast: false,
		ad: false,
		padding: false,
		recap: false,
		turn: false,
		detail: false,
		reaction: false,
		questions: 0,
	};
}
type Totals = ReturnType<typeof scan>;
function append(t: Totals, c: Cue) {
	t.words += c.words;
	if (!c.padding && !c.ad) t.substantive += c.words;
	t.contrast ||= c.contrast;
	t.questions += Number(c.question);
	t.ad ||= c.ad;
	t.padding ||= c.padding;
	t.recap ||= c.recap;
	t.turn ||= c.turn;
	t.detail ||= c.detail;
	t.reaction ||= c.reaction;
}
function vector(first: Cue, last: Cue, t: Totals) {
	return [
		first.hook,
		first.dependent,
		last.complete,
		last.dangling,
		t.turn,
		t.contrast,
		t.detail,
		t.reaction,
		t.ad,
		t.padding,
		t.recap,
		t.questions > Number(first.question),
		Math.min(t.words / 18, 1),
	].map(Number);
}
function encode(sample: string) {
	const cues = sample.split("|").map(describe);
	const t = scan();
	for (const cue of cues) append(t, cue);
	return vector(cues[0], cues[cues.length - 1], t);
}
const dot = (a: number[], b: number[]) =>
	a.reduce((sum, x, i) => sum + x * b[i], 0);

// Pairwise logistic loss with L2 regularization. Fixed iterations, no random
// initialization or per-user learning. Fit once at module load on both runtimes.
function train() {
	const pairs = preferences.map(([preferred, other]) => {
		const b = encode(other);
		return encode(preferred).map((x, i) => x - b[i]);
	});
	const weights = Array<number>(pairs[0].length).fill(0);
	for (let step = 0; step < 100; step++) {
		const delta = weights.map((w) => -0.5 * w);
		for (const pair of pairs) {
			const scale = 1 / (1 + Math.exp(dot(pair, weights)));
			for (let i = 0; i < weights.length; i++) delta[i] += pair[i] * scale;
		}
		for (let i = 0; i < weights.length; i++) weights[i] += delta[i] * 0.1;
	}
	return weights;
}
const weights = train();
export const maxWindow = 64;

export function radar(segments: Segment[], novelty: Map<string, number>) {
	const cues = segments.map((s) => describe(s.text));
	const gap = (i: number) =>
		i <= 0 ||
		i >= segments.length ||
		segments[i].start_ms - segments[i - 1].end_ms >= 1500;
	const boundary = (i: number) => gap(i) || cues[i].padding || cues[i].ad;
	function score(i: number, j: number, t: Totals, originality: number) {
		const quality = dot(vector(cues[i], cues[j], t), weights);
		// A clear break or the next announcement is a useful place to cut.
		// Penalize slicing mid-sentence, copied passages and lengthy trailing drift.
		const start =
			gap(i) || cues[i - 1].ad || cues[i - 1].padding
				? 0.55
				: cues[i - 1].complete || cues[i - 1].question
					? 0
					: -0.5;
		const end = boundary(j + 1) || cues[j + 1].hook ? 0.9 : 0;
		const seconds = (segments[j].end_ms - segments[i].start_ms) / 1000;
		const drift = Math.max(0, seconds - 35) / 45;
		return quality + start + end + 1.4 * originality - drift;
	}
	function window(i: number, minMs: number, maxMs: number) {
		const t = scan();
		let best = -Infinity,
			last = -1,
			originality = 0;
		for (let j = i; j < Math.min(i + maxWindow, cues.length); j++) {
			const s = segments[j];
			if (
				j > i &&
				(s.start_ms < segments[j - 1].end_ms ||
					s.start_ms - segments[j - 1].end_ms > 5000)
			)
				break;
			const duration = s.end_ms - segments[i].start_ms;
			if (duration > maxMs) break;
			append(t, cues[j]);
			originality += novelty.get(s.id) ?? 0;
			if (duration < minMs || t.words < 5 || t.substantive === 0) continue;
			const rank = score(i, j, t, originality / (j - i + 1));
			if (rank > best) {
				best = rank;
				last = j;
			}
		}
		return last;
	}
	function explain(i: number, j: number) {
		const t = scan();
		let originality = 0;
		for (let k = i; k <= j; k++) {
			append(t, cues[k]);
			originality += novelty.get(segments[k].id) ?? 0;
		}
		originality /= j - i + 1;
		const first = cues[i],
			last = cues[j];
		const risk = t.ad || t.padding || t.recap;
		const clean = last.complete && !last.dangling;
		const turn = t.turn || t.contrast;
		// Quote only a whitelisted signal found in the actual excerpt.
		const signal = turn
			? segments
					.slice(i, j + 1)
					.map((s) => s.text.match(turnPattern)?.[0])
					.find(Boolean)
			: undefined;
		const standalone = !first.dependent && !risk;
		const reason = t.ad
			? "Promotional wording may interrupt this passage."
			: t.padding
				? "This passage includes a possible pause or housekeeping."
				: t.recap
					? "The speaker signals a recap."
					: first.question
						? "The opening cue contains a question."
						: first.dependent
							? "The opening may refer back to earlier material."
							: t.detail
								? "A concrete detail gives the listener a point of reference."
								: "The passage follows a continuous stretch of speech.";
		const ending = !clean
			? " Review the ending for a missing answer or unfinished thought."
			: signal
				? ` “${signal}” may mark a shift. Check how the speaker resolves it.`
				: t.reaction
					? " An emphatic line may give the cut a strong beat."
					: " The last cue ends with sentence punctuation.";
		return {
			score: Math.round(
				Math.max(0, Math.min(100, 40 + 7 * score(i, j, t, originality))),
			),
			rubric: {
				standalone: !standalone ? "low" : clean ? "high" : "medium",
				opening: first.hook && !risk ? "high" : standalone ? "medium" : "low",
				payoff: !clean ? "low" : turn || t.reaction ? "high" : "medium",
				novelty:
					originality >= 0.75 ? "high" : originality >= 0.35 ? "medium" : "low",
				clarity:
					risk || last.dangling
						? "low"
						: clean && t.words >= 12
							? "high"
							: "medium",
			},
			reason: reason + ending,
			angle: first.question
				? "Keep the question and the response together. Check the next cue before ending the cut."
				: turn
					? "Keep the original setup. Hold the cut through the change in direction."
					: t.detail
						? "Open on the detail and keep the explanation that gives it meaning."
						: "Use the clearest complete sentence as the lead. Check what follows before trimming.",
			tags: [
				first.question ? "Question" : "Story",
				t.ad
					? "Promotion"
					: t.recap
						? "Recap"
						: turn
							? "Turnaround"
							: t.reaction
								? "Reaction"
								: "Observation",
			],
			limitations: [
				first.dependent
					? "The opening may refer to earlier material. Review the preceding cue."
					: "Review the adjacent cues before cutting.",
				"Experimental English text ranking. Check the recording for delivery and visual context.",
			],
		} satisfies Pick<
			Moment,
			"score" | "rubric" | "reason" | "angle" | "tags" | "limitations"
		>;
	}
	return { window, explain };
}
