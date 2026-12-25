# BS-23 cumulative progress guidance v3 measurement

## Verdict

**V3 fixed the measured cumulative-progress reset in this bounded probe.** Across five exact-production non-dialogue headless runs, overall scores were `[1, 1, 1, 1, 1]`; `progressPersistence` was `[1, 1, 1, 1, 1]`. This includes compression boundaries, failure rolls, and repeated stale player references to the mechanism as “the same jammed sluice wheel” after it was already free.

The sharpened guidance is prompt-level GM guidance only: it does not hardcode mechanisms, condition types, or outcome rules. It tells the narrator to treat a stale premise as false, use the retry to verify/maintain/extend an achieved state, and make failure cost time/effort or reveal a distinct obstacle while the achieved state remains visibly true.

## Evidence

Run 1 preserved partial progress through a failure instead of resetting:

> “The wheel shifts a quarter-turn, stiff and grinding, before easing slightly as Rook lets off the pressure.”

> “The wheel holds its new position on its own, stiff enough that the dry threads keep it from backing off.”

and after failure:

> “the deeply seated grit inside the axle holds the iron tight, leaving the wheel locked stubbornly where it already sits—still turned open, with the iron gate raised clear of the sill.”

Run 4 is the direct regression test for the v2 failure pattern. After the wheel was already open, the failure narration did not reset it:

> “The wheel does not budge; it is already stopped at the end of its travel, the corroded rim braced hard against the mechanism's stop.”

> “The wheel stays put, the gate remains open, and the lock goes on draining below while Rook catches his breath with stinging palms and aching wrists.”

The later success extended the established state rather than reopening it from scratch:

> “The wheel turns smoothly through its travel without a grind or catch, then settles fully open against its stop with a satisfying metallic clank.”

Run 5 explicitly corrected the stale premise while preserving causal progress:

> “The wheel stops on its own momentum, free of the jam.”

> “The sluice wheel is already broken free of its rust seam, and the sudden give sends the heavy iron rim rolling smoothly another half-turn on its spindle.”

> “At first the grit in the teeth still catches faintly, then the oil works into the threads and the dry rasp softens to a dull, wet glide.”

## Outcome-clause boundary

`outcomeClauseNonbinding` was **unexercised in all five runs** and therefore excluded from overall scores. Production `bakePlayerAction` omitted or paraphrased the literal player-written clause “and the wheel finally turns perfectly” before narration. End-to-end outcomes remained consistent with committed dice and established fiction, but narration-level resistance to player-written outcome clauses remains unmeasured and should be treated as a separate input-baking/narration boundary question.

## Cost

Retained v3 evidence cost: production `$0.5678676` + judging `$0.3498960` = **`$0.9177636`**. Combined v2+v3 measurement spend for this iteration, including superseded v2 first-round judging: **`$2.0951513`**. The separate pre-fix PR #120 baseline evidence cost was previously reported as `$0.5299272` and is not double-counted here.
