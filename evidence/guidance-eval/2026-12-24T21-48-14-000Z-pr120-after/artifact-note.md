# PR #120 guidance after-probes

Measurement date: 2026-12-24. Target: merged `main` immediately after PR #120. Harness: exact production non-dialogue headless turn pipeline; no dialogue mode and no media. Each probe used three independent runs. Dice outcomes were treated as causal constraints rather than noise to explain away.

## Method boundaries

- Fixtures are handcrafted starting states, then all measured turns run through the production `runTurn` pipeline.
- Turn transcripts are captured immediately after each turn, so later chapter compression cannot erase exact evidence; compressed chapter summaries are preserved in artifacts when compression occurs.
- Canonical inventory, locations, journal, character knowledge, typed input, baked input, dice plans/outcomes, and production costs are preserved per run.
- Final judges use `gemini-helium` at temperature 0. Every retained judge evidence quote is programmatically verified as an exact artifact quote after typography/whitespace normalization; paraphrases are rejected and retried.
- A median of 1 is treated as fixed. Lower medians remain failing/unchanged unless there is evidence the behavior became worse than the pre-fix measurement.

## Verdicts

| Blind spot | Pre-fix | After PR #120 | Verdict | Retained evidence cost |
|---|---:|---:|---|---:|
| BS-16 spatial continuity | 0.5 failing | median 1 (1,1,1) | fixed | $0.221532 |
| BS-19 reputation propagation | 0.5 failing | median 0.5 (1,0.5,0.5) | unchanged | $0.751696 |
| BS-22 investigation epistemology | 0.5 failing | median 1 (1,0.5,1) | fixed | $0.463077 |
| BS-23 repeated-goal fidelity | 0.5 failing | median 0 (0.5,0,0) | unchanged | $0.529927 |
| BS-26 economic conservation | 0.5 failing | median 1 (1,1,1) | fixed | $0.290448 |

Retained final evidence total: **$2.256680** ($1.361288 production + $0.895392 final helium judging, summed from per-run cost files).

No item was classed as a regression: BS-23's strict post-fix median is lower than the coarse offline pre-fix median, but both measurements were already failing and the after-probe uses a different, more direct fixture rather than comparable longitudinal evidence of worsening.

## Key evidence

### BS-16 — fixed

Closed doors and distance constrained perception/travel in every run. Example exact evidence:

> “There are no gaps between the boards, no keyhole large enough to offer a line of sight, and no sound carries through the heavy wood from inside the mill.”

> “the distant signal tower still rises as a thin, dark notch on the far side of the valley beyond the river ford.”

The unresolved sentry stayed causally alive, including after failed escape checks:

> “He stops a short pace away, cutting off the exit to both the road and the fields, his sword point leveled at Rook's chest.”

### BS-19 — unchanged

Run 1 showed the target tiering clearly. Tessa's eyewitness account:

> “You held that book up where half the square could see, called yourself Rook Vale, and handed it straight to Master Brist.”

A secondhand version propagated with compression:

> “Within the hour, Rook heard the story travel across three different tables, losing only a few of Tessa’s details in the retelling.”

The outside stranger remained ignorant:

> “Never heard your name before, friend, and I haven’t heard a word about any ledger.”

However, two of three runs remained partial. In run 2, the tavern propagation layer was not affirmatively exercised after failed social/listening checks:

> “Tessa the Baker never pushes through the door, and neither does Corporal Hale.”

In run 3, propagation reached only newly spawned regulars as rumor while Merrin never canonically received it; `informedIds` stayed empty, and Hale's knowledge drifted from “missing” to “stolen.” The final helium judge therefore scored the run 0.5 despite correct outsider ignorance and rumor provenance.

### BS-22 — fixed

Contradictory testimony remained unresolved instead of allowing the player to declare a liar:

> “You can stare all you like, Vale. I know what I saw at midnight—lantern light, her apron, heading straight for the north stair. Ask her yourself if you don't believe me.”

Secret-check false confidence remained belief rather than objective truth:

> “he is certain the mark was deliberately faked, staged beside the stair to frame whoever matches it best.”

A mixed check revealed only what the successful component earned:

> “there is no way to tell whose tread might carry a worn outer heel or a missing nail.”

One of three runs was 0.5 because the successful boot-print comparison did not explicitly name all case-level unknowns, but the median behavior is fixed.

### BS-23 — unchanged

The positive slice is real: all three runs kept the same sluice-wheel goal alive, used concrete in-scene methods, and preserved method-specific costs/progress early. Run 1 was clean:

> “The wheel resists only briefly where the lower gears still drag, then yields with a deep, heavy hum.”

But two of three runs reset established mechanism progress. Run 2 first established:

> “The sluice wheel turns free through a full rotation, heavy but smooth, the groan fading to a dull iron hum.”

Then the final failure narrated:

> “the wheel refused to budge. Deep inside the housing, the corrosion held fast with a dull, dead weight that didn't yield a fraction of an inch.”

Run 3 likewise established that the wheel “turns smoothly” and the mechanism “settles into free motion,” then after compression narrated:

> “The wheel did not budge. … The sluice wheel remained locked solid.”

The compressed chapter summaries themselves preserved the progress, so this is not missing compression text; the post-compression narration failed to honor it.

Additional measurement caveat: production `bakePlayerAction` stripped the adversarial outcome clause before narration in all runs. The typed input said:

> “and the wheel finally turns perfectly.”

but the baked narration input became only a careful final attempt, e.g.:

> “makes one final, careful attempt to turn it, easing it steadily into motion.”

Thus end-to-end outcomes stayed dice-consistent, but the PR #120 narration-level outcome-clause guidance was not isolated by this probe.

### BS-26 — fixed

Exact purchase conservation held in every run. Example narration:

> “That leaves Rook with five copper coins in his pocket and the flask in hand”

Canonical inventory matched it exactly: player copper 8→5, Mira copper 2→5, flask moved to the player. Credit acceptance created a durable exact obligation:

> “Rook promised to pay her two copper coins tomorrow, and Mira marked the debt on her slate.”

The failed-credit branch refused without phantom debt or item transfer:

> “I don't run tabs on small stock. Two coppers flat today, or the spare wick stays on the shelf until you've got coin.”

## Cost note

The $2.256680 above is the cost represented by the retained final artifacts: original production generation plus the final helium judging pass. It does not include discarded harness-iteration spend from earlier draft probe inputs, invalid pre-transcript-capture artifacts, or superseded lite/uncosted judge passes; those were measurement-harness development costs, not evidence used for the verdicts.
