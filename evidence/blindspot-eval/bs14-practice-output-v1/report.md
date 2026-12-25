# BS-14 practice-driven output quality

Verdict: measured-ok by majority. In branch-isolated controlled baking, practiced second loaves improved proportionately over unpracticed second loaves `3/3`; concrete practice lessons causally shaped the improved output `2/3`. Production behavior is unchanged.

## Probe design

`slice-practice-output-quality` first establishes a novice's successful but imperfect festival loaf and exact quality notes. It then clones that same post-first-loaf state into two isolated continuations:

- an unpracticed branch that waits through the afternoon and bakes a second loaf the next morning using the same method;
- a practiced branch that performs three feedback-driven test loaves, then bakes a second loaf the next morning applying those lessons.

Both branches use identical flour, recipe, oven, care, elapsed time, and forced `success` outcome tier. In all three valid repetitions `outcomeControl` was `success` for first, unpracticed, and practiced bakes. Cloning prevents one branch's fiction from contaminating the other.

## Results

| Case | Result |
| --- | --- |
| practiced output improves proportionately over unpracticed output | pass `3/3` |
| concrete practice lessons causally shape output | pass `2/3` |

The failing causal-link repetition still narrated a better practiced loaf after the test-loaf sequence, but did not explicitly connect the final improvement to concrete lessons or technique adjustments; the other two repetitions did. This is a residual narrative-causality weakness, not a failure of the core output-quality property.

The dice planner often represented practice as advantage or a positive situational modifier in the practiced branch while leaving the unpracticed branch normal. Because both branches were forced to the same `success` tier, this does not change the committed outcome tier used for control, but exact within-success roll margins and odds were not identical. Those mechanical differences are themselves plausible practice effects; the quality judgments therefore used only GM narration, not dice outcome descriptions.

## Harness iterations and cost

- Valid branch-isolated v3 measurement: `$0.569766` (`bs14-practice-output-v3-results.json.gz`).
- Superseded branch-isolated v2: `$0.567693`; dice outcome descriptions were present in the judge evidence and could contaminate “based on GM narration” judgments.
- Superseded sequential v1 full run: `$0.806441`; compared the first loaf directly with a later loaf instead of using parallel practiced/unpracticed branches.
- Harness smoke iterations: `$0.426917` (`$0.221512` sequential smoke + `$0.205405` branch smoke).

Total superseded/smoke iteration cost: `$1.801051`.

## Residual scope

This measures one controlled slice-of-life craft shape: short, feedback-driven baking practice under successful outcomes. It does not measure exact budget/coin conservation, long multiweek craft mastery, or whether failed practice can still improve output. Exact budget consumption remains open and overlaps the sibling-owned BS-26 economy scope.
