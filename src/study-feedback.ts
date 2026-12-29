// Both desktop generations and the hosted account service share a three-comment
// format. Keep price interest out of the owner’s repeat-use chart. Downloads
// retain the individual field values, including an explicit “no” or “unsure”.
export function sharedReview(answers: Record<string, string>) {
	const source = {
		sample: "VODLoot sample",
		own: "Own material",
		both: "Sample and own material",
	}[answers.source];
	const price = { yes: "Yes", no: "No", unsure: "Unsure" }[answers.would_pay];
	const lines = (...entries: (string | undefined)[]) =>
		entries.filter(Boolean).join("\n\n");
	return {
		worked: lines(
			answers.worked,
			answers.captions && `Captions and backgrounds — ${answers.captions}`,
			source && `Material tried — ${source}`,
		),
		obstacle: answers.obstacle,
		change: lines(answers.change, price && `Would pay for VODLoot — ${price}`),
		next_use: answers.next_use,
	};
}
