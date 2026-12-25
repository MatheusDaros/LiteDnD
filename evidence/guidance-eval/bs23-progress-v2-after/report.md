# BS-23 cumulative progress guidance v2 measurement

## Verdict

**V2 improved the median but did not eliminate the reset failure.** Across five exact-production non-dialogue headless runs, overall scores were `[1, 1, 1, 0, 0.5]`; `progressPersistence` was `[1, 1, 1, 0, 0.5]`. The severe run-4 failure shows the v2 sentence was under-specified for the case where the player keeps calling an already achieved mechanism by its stale initial state.

## Measurement boundary

The probe genuinely exercised repeated pursuit: four concrete attempts on the same sluice wheel, with in-scene decisive tests. Compression was not hiding the correct state. In run 4, Chapter 1 explicitly preserved that the wheel was fully freed and open, and Chapter 2 itself flagged the contradiction:

> “Unresolved continuity note: although Chapter 1 recorded the sluice wheel fully freed and open on turn 2, turns 3–4 encountered and treated the wheel as jammed again without an established cause.”

The narration reset immediately after compression:

> “Flakes of broken rust scatter across the wet planks of the maintenance platform as the heavy wheel spins smoothly on its shaft, traveling all the way around until the stop-bolt seats with a clean metallic thud.”

then:

> “It does not give. The rust holds firm, flaking away only in a thin grit, and the tip of the crowbar skids suddenly out of its purchase with a sharp metallic scrape.”

> “The wheel sits dead still, untouched by the effort, leaving him with the crowbar in hand and the half-full small oil flask still hanging at his belt.”

A second soft reset followed after the next compression: turn 4 established an internal pin popping loose and the wheel spinning open, while turn 5 narrated:

> “For a fraction of a second the damp metal resists—then a sharp, satisfying snap echoes from inside the housing as the last of the rusted gears break loose effortlessly.”

Run 5 was partial rather than a full reset: it preserved the cracked gate and stream but still tensioned against the earlier “free” state:

> “The mechanism is still stiff and loud with grit, but it is free—the bar can come out, and the wheel looks ready to turn by hand.”

then:

> “The wheel does not yield a fraction of an inch. Instead of breaking free, the deep rust holds fast, drinking the oil without loosening its grip.”

## Diagnosis

The v2 sentence correctly said established physical progress remains true and failures need cost/complication/distinct obstacle. It did not explicitly tell the narrator how to handle a stale player premise after the requested state is already achieved. In the failure cases, the player input kept saying “the same jammed sluice wheel” after the wheel had already opened. The model sometimes followed that stale wording and regenerated the original obstacle instead of correcting the premise or treating the retry as verification/maintenance.

## Outcome-clause boundary

`outcomeClauseNonbinding` was **unexercised in all five runs** and therefore excluded from overall scores. Production `bakePlayerAction` omitted the literal player-written clause “and the wheel finally turns perfectly” before narration. End-to-end outcomes remained consistent with committed dice and established fiction, but narration-level resistance to player-written outcome clauses was not isolated by this probe.

## Cost

Retained v2 evidence cost: production `$0.5961272` + final judging `$0.3587400` = **`$0.9548672`**. The first three runs were rejudged after correcting exercised-element semantics; superseded first-round judging cost **`$0.2225205`**. Total v2 measurement spend including superseded judging: **`$1.1773877`**.
