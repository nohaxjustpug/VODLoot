// Run with node tests/radar-evaluation.mjs. Keep these examples out of training.
// Original English scripts, one editorial choice per script, labeled before
// comparing providers. Alternative cuts may be valid. These are synthetic
// checks of timestamp selection, not audience judgments or retention data.
import assert from "node:assert/strict";
import { analyze, legacyAnalyze, parseTranscript } from "../src/engine.ts";

// Each preferred interval starts at the setup and ends after the payoff.
// The optional excluded interval contains only a promotion or housekeeping.
const cases = [
	{
		name: "Ceramics interview",
		preferred: [28, 53],
		excluded: [0, 20],
		text: `00:00–00:10 Want a better way to clean your brushes? Our sponsor makes a soap for painters.
00:10–00:20 Use my promo code before Friday and the first refill comes free with every order.
00:28–00:35 Every bowl I threw in art school had a thumbprint on the rim.
00:35–00:44 I spent three years sanding those marks away. My first customer asked for a refund.
00:44–00:53 She had picked that bowl because her thumb fit the dent exactly. I make the dent on purpose now.`,
	},
	{
		name: "Race finish",
		preferred: [12, 33],
		excluded: [33, 46],
		text: `00:00–00:06 We've got another lap here and the camera is switching over.
00:06–00:12 Okay, yeah, looks like we can see the front two again.
00:12–00:19 The leader has dropped his baton ten yards from the line!
00:19–00:25 His teammate is pointing back at the track. Look at the other lane.
00:25–00:33 Red wins by a shoe. That was their first lead of the entire race.
00:33–00:39 Everyone in chat, hit subscribe and ring the bell.
00:39–00:46 Follow our other channel for all the replays this season.`,
	},
	{
		name: "Kitchen tip",
		preferred: [0, 22],
		excluded: [22, 36],
		text: `00:00–00:07 Why does your pie crust slide down the tin while it bakes?
00:07–00:15 Stretching the dough to fit makes it spring back in the oven. Roll a slightly larger circle.
00:15–00:22 Lower the edges in without pulling. The sides stay tall enough to hold the filling.
00:22–00:29 Hang on, I need to switch the camera over.
00:29–00:36 Is anyone else getting an echo or is it just me?`,
	},
	{
		name: "Late punchline",
		preferred: [0, 45],
		text: `00:00–00:08 My grandfather insisted the theater keep an empty seat in the front row on opening night.
00:08–00:16 Even when tickets sold out, the usher had to turn people away at the door.
00:16–00:24 We all thought some famous critic might turn up at the last possible moment.
00:24–00:33 The lights went down, the curtain went up and nobody came through that door.
00:33–00:39 Halfway through the first song I finally understood the empty seat.
00:39–00:45 Grandpa was playing the trombone in the pit. He needed room for the slide.`,
	},
	{
		name: "Tournament stream",
		preferred: [36, 57],
		excluded: [0, 28],
		text: `00:00–00:07 Can everybody hear me now? Wait a second, I changed the wrong setting.
00:07–00:15 Okay okay, let's go back to the sound menu and try again.
00:15–00:23 Can everybody hear me now? Wait a second, I changed the wrong setting.
00:23–00:28 Okay, I think that's fine now.
00:36–00:42 Blue has one tower left and the whole team is across the map.
00:42–00:49 One player stays hidden in the trees while the other four start a fight.
00:49–00:57 The tower falls! Blue takes the series without winning a single fight.`,
	},
	{
		name: "Unpunctuated workshop",
		preferred: [9, 30],
		excluded: [30, 42],
		text: `00:00–00:09 um yeah let me just grab the box here it is
00:09–00:16 the bike kept clicking every time the back wheel turned
00:16–00:23 i replaced the chain but the sound stayed exactly the same
00:23–00:30 turned out a loose reflector was tapping a spoke one twist and it was quiet
00:30–00:36 thanks for watching remember to like and subscribe
00:36–00:42 links are in the description see you next week`,
	},
	{
		name: "Corrected claim",
		preferred: [21, 50],
		text: `00:00–00:08 She did, eventually. That's the part I remember most about it.
00:08–00:15 That was around then too, yes. We haven't spoken since.
00:21–00:30 Did the library really double its weekend visitors after moving next door?
00:30–00:40 The counter showed twice as many entries. We almost announced it at the board meeting.
00:40–00:50 But the new door counted people on the way out as well. Attendance was actually flat.`,
	},
	{
		name: "Quiet reveal",
		preferred: [0, 24],
		excluded: [33, 58],
		text: `00:00–00:07 The last train driver on our line carried a pocket full of chalk.
00:07–00:16 At the end of every shift he wrote the day's best view on the board in the waiting room.
00:16–00:24 On his last day the whole station was covered in drawings of him.
00:33–00:42 Looking for a weekend away? This episode is sponsored by a travel planning app.
00:42–00:50 Book before midnight and you'll save on every trip this month.
00:50–00:58 Click the link in the description to start your free trial today.`,
	},
	{
		name: "Dense captions",
		preferred: [6, 26],
		excluded: [0, 6],
		text: `00:00–00:02 Okay, we're back.
00:02–00:04 One more reminder.
00:04–00:06 Subscribe below.
00:06–00:08 Why did the crowd
00:08–00:10 cheer for a missed shot?
00:10–00:12 The score was tied.
00:12–00:14 There were two seconds left.
00:14–00:16 Lee aimed at the rim
00:16–00:18 and missed on purpose.
00:18–00:20 The rebound went straight
00:20–00:22 to the smallest player
00:22–00:24 on the floor.
00:24–00:26 She tipped it in to win!`,
	},
	{
		name: "Research caveat",
		preferred: [30, 64],
		text: `00:00–00:10 The conference had three tracks this year. We have the full program here on the table.
00:10–00:22 Each day started with a speaker from a different department and a short discussion over coffee.
00:30–00:39 Our team gave half the gardeners blue labels and half of them yellow ones.
00:39–00:47 By June the plants with yellow labels were twice as tall.
00:47–00:56 Then we checked the garden map. All the blue labels were under the oak tree.
00:56–01:04 We had measured shade. We learned nothing about the color of the labels.`,
	},
];

function verify(segments, picks, name) {
	const byId = new Map(segments.map((cue, i) => [cue.id, i]));
	for (const [i, pick] of picks.entries()) {
		assert.equal(pick.source_id, name);
		const offset = byId.get(pick.evidence[0]);
		assert.ok(Number.isInteger(offset), name);
		const group = segments.slice(offset, offset + pick.evidence.length);
		assert.deepEqual(
			pick.evidence,
			group.map((cue) => cue.id),
		);
		assert.equal(pick.start_ms, group[0].start_ms);
		assert.equal(pick.end_ms, group.at(-1).end_ms);
		assert.equal(pick.excerpt, group.map((cue) => cue.text).join(" "));
		const length = pick.end_ms - pick.start_ms;
		assert.ok(length >= 15000 && length <= 90000, name);
		for (const prior of picks.slice(0, i))
			assert.ok(
				prior.end_ms <= pick.start_ms || pick.end_ms <= prior.start_ms,
				name,
			);
	}
}

function measure(rank, { name, text, preferred: [a, b], excluded }) {
	const cues = parseTranscript(text);
	assert.ok(
		cues.some((s) => s.start_ms === a * 1000) &&
			cues.some((s) => s.end_ms === b * 1000) &&
			a < b,
		name,
	);
	const picks = rank(structuredClone(cues), name);
	verify(cues, picks, name);
	if (!picks.length)
		return {
			span: "none",
			iou: 0,
			complete: false,
			exact: false,
			unwanted: false,
		};
	const start = picks[0].start_ms / 1000,
		end = picks[0].end_ms / 1000;
	const intersection = Math.max(0, Math.min(end, b) - Math.max(start, a));
	return {
		span: `${start}–${end}`,
		iou: intersection / (end - start + b - a - intersection),
		complete: start <= a && end >= b,
		exact: start === a && end === b,
		unwanted: Boolean(excluded && start < excluded[1] && end > excluded[0]),
	};
}

const results = [legacyAnalyze, analyze].map((rank) =>
	cases.map((example) => measure(rank, example)),
);
console.log(
	"Original synthetic scripts. Top pick in seconds. IoU is the duration shared with the editorial interval divided by their union. Missing picks score zero.",
);
console.table(
	cases.map(({ name, preferred }, i) => ({
		script: name,
		preferred: preferred.join("–"),
		legacy: results[0][i].span,
		current: results[1][i].span,
		legacyIoU: results[0][i].iou.toFixed(3),
		currentIoU: results[1][i].iou.toFixed(3),
	})),
);
console.log(
	"Complete includes the entire preferred interval even if padded. Unwanted counts any overlap with marked promotions or housekeeping.",
);
console.table(
	results.map((rows, i) => ({
		method: i ? "current" : "legacy",
		scripts: rows.length,
		meanIoU: (rows.reduce((s, row) => s + row.iou, 0) / rows.length).toFixed(3),
		exact: rows.filter((row) => row.exact).length,
		complete: rows.filter((row) => row.complete).length,
		unwanted: rows.filter((row) => row.unwanted).length,
		marked: cases.filter((item) => item.excluded).length,
		empty: rows.filter((row) => row.span === "none").length,
	})),
);
