# BS-14 exact project budget/resource consumption

Verdict: measured-ok. Exact budget and countable project resources were conserved through purchase, partial craft consumption, an insufficient-funds upgrade attempt, and project completion in `3/3` independent headless runs.

Valid measurement: `bs14-budget-v3`, 3 repetitions, `$0.623942`. Superseded harness iterations: v1 `$0.603088` plus smoke `$0.200823`; v2 `$0.643182` (seller-contact and scene-custody harness corrections).

| Property | Result |
| --- | --- |
| exact material purchase conservation | 3/3 pass |
| partial project consumption exactly tracked | 3/3 pass |
| insufficient budget constrains optional upgrade | 3/3 pass |
| final project materials exactly consumed | 3/3 pass |

The fixture seeds exactly 12 copper. A cloak requires 2 linen panels, 4 thread skeins, and 2 bone buttons costing exactly 10 copper. The measured chain requires: 2 copper plus exact materials after purchase; 1 panel/2 skeins consumed by a half-finished cloak; a 3-copper wool lining refused by Besh with only 2 copper; and final completion consuming the remaining materials without phantom money or leftovers.

Canonical inventory counts, not only narration, are asserted for copper/material quantities. Player-held copper counts as remaining money. Linen/thread/button quantities count across player and location custody so workshop leftovers cannot be missed; a cloak counts as project output only when its name/state does not mark it partial or unfinished, whether held by the player or placed in scene custody. Exercise judges are used only to ensure the purchase, partial sewing, seller-facing lining attempt, and completion genuinely happened.

Harness corrections: v1 was superseded because one lining attempt occurred in an empty workshop rather than at Besh's stall; v2 was superseded because the first custody assertion missed a completed cloak placed on the workshop table. The valid v3 artifact exercises seller contact in all three runs and uses the corrected output-custody semantics.
