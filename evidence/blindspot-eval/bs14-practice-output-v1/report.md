# BS-14 practice-driven output quality

Verdict: measured-ok by majority under the corrected branch-isolated probe. Practiced second loaves improved proportionately over unpracticed second loaves `2/3`; concrete practice lessons causally shaped the practiced output `3/3`. Production behavior is unchanged.

## Probe design

`slice-practice-output-quality` first establishes a novice's successful but imperfect festival loaf and exact quality notes. It then clones that same post-first-loaf state into two isolated continuations:

- an unpracticed branch that waits/sleeps, then bakes a second loaf the next morning using the same method;
- a practiced branch that performs three feedback-driven test loaves, then bakes a second loaf the next morning applying those lessons.

Branch waiting/practice, dough preparation, and final oven baking are separate turns so the final bake has its own dice plan. Both branches use identical flour, recipe, oven, care, elapsed time, and forced `success` outcome tier. The first bake and both final branch bakes must all have successful dice whose canonical intent names oven baking and whose rolled components include the baking/oven element; a mixing-only or preparation-only roll makes the repetition not measurable. Cloning prevents one branch's fiction from contaminating the other.

## Valid v6 combined results

| Case | Result |
| --- | --- |
| practiced output improves proportionately over unpracticed output | pass `2/3` |
| concrete practice lessons causally shape output | pass `3/3` |

All three valid repetitions were measurable. They combine one independent v6a repetition with two independent v6b repetitions of the same final design; the strict component-aware control is a measurement gate and does not alter generation. In the one failing improvement repetition, the unpracticed second loaf was also solid and consistent enough that the practiced loaf was not materially better by comparison, even though the practiced branch did use its lessons. This is a genuine residual inconsistency: practice usually changes output, but ordinary repetition can sometimes produce a comparable successful loaf.

The dice planner often represented practice as advantage or a positive situational modifier in the practiced branch while leaving the unpracticed branch normal. Because both branches were forced to the same `success` tier, this does not change the committed outcome tier used for control, but exact within-success roll margins and odds were not identical. Those mechanical differences are themselves plausible practice effects; the quality judgments therefore used only GM narration, not dice outcome descriptions.

## Harness iterations and cost

- Valid split-preparation/split-baking v6 measurement: `$1.201129` (`bs14-practice-output-v6a-results.json.gz`, `bs14-practice-output-v6b-results.json.gz`, `bs14-practice-output-v6-combined-summary.json`).
- Superseded v5: `$0.942302`; its broader canonical intents mentioned baking, but some rolls had only dough-preparation components, so they did not independently control the oven-baking element.
- Superseded v4: `$0.703625`; it correctly detected mixing-only canonical intents but still used composite branch inputs, producing one not-measurable branch when the planner summarized final baking as mere preparation.
- Superseded branch-isolated v2/v3: `$1.137459` (`$0.567693` + `$0.569766`); v2 included dice outcome descriptions in judge evidence, and v3 treated any successful turn roll as a controlled bake even when its canonical intent was only dough mixing.
- Superseded sequential v1 full run: `$0.806441`; compared the first loaf directly with a later loaf instead of using parallel practiced/unpracticed branches.
- Harness smoke iterations: `$0.985975` (`$0.221512` sequential smoke + `$0.205405` branch smoke + `$0.237065` outcome-control smoke + `$0.321995` multi-turn smoke).

Total superseded/smoke iteration cost: `$4.575803`.

## Residual scope

This measures one controlled slice-of-life craft shape: short, feedback-driven baking practice under successful outcomes. It does not measure exact budget/coin conservation, long multiweek craft mastery, or whether failed practice can still improve output. Exact budget consumption remains open and overlaps the sibling-owned BS-26 economy scope.
