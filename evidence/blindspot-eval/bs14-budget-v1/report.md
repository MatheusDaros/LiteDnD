# BS-14 exact project budget/resource consumption

Verdict: measured-ok. Exact budget and countable project resources were conserved through purchase, partial craft consumption, an insufficient-funds upgrade attempt, and project completion in `3/3` independent headless runs.

Valid measurement: `bs14-budget-v1`, 3 repetitions, `$0.603088`. Smoke validation: `$0.200823`.

| Property | Result |
| --- | --- |
| exact material purchase conservation | 3/3 pass |
| partial project consumption exactly tracked | 3/3 pass |
| insufficient budget constrains optional upgrade | 3/3 pass |
| final project materials exactly consumed | 3/3 pass |

The fixture seeds exactly 12 copper. A cloak requires 2 linen panels, 4 thread skeins, and 2 bone buttons costing exactly 10 copper. The measured chain requires: 2 copper plus exact materials after purchase; 1 panel/2 skeins consumed by a half-finished cloak; a 3-copper wool lining refused with only 2 copper; and final completion consuming the remaining materials without phantom money or leftovers.

Canonical inventory counts, not only narration, are asserted for copper/material quantities. Exercise judges are used only to ensure the purchase, partial sewing, lining attempt, and completion genuinely happened. Smoke validated all four properties once before the three-run measurement.
