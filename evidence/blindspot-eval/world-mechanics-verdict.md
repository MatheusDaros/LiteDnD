# World mechanics measurement verdict

Scope: probe-only measurement of the world mechanics architecture merged in #158. No production prompt change is included in this branch.

## Worldgen pressure declaration

Pooled across four independent batches of three generations per fixture (`world-mechanics-v3`, `world-mechanics-v4`, `world-mechanics-v5`, and `world-mechanics-v5-verbose-guidance-preliminary`; the guidance patch did not affect worldgen):

| Fixture | Passes/reps | Verdict |
| --- | ---: | --- |
| vampire-city | 11/12 | measured-ok by majority |
| cyberpunk-surveillance | 12/12 | measured-ok |
| age-of-sail | 12/12 | measured-ok |
| noir-corruption | 11/12 | measured-ok by majority |
| pastoral-control | 12/12 | measured-ok |

Residual generation variance: one vampire generation omitted a dedicated hunger/feeding pressure, and one noir generation returned an empty `systemPressures` array. This is measured-ok by majority, not perfect reliability.

## Per-turn pressure recall

Final production-shaped measurement is `world-mechanics-v7-recall-baseline` versus `world-mechanics-v7-recall-lean-guidance`. Pressure IDs use production-shaped `pressure-N` values; noise journals use production-plausible importance/tags and in-range turn numbers. Each fixture/case/memory shape used three independently phrased inputs, repeated across three batches (9 decisions per row, 180 decisions per batch).

Baseline recall:

- Positive trigger recall: `126/126` correct across hunger, masquerade, combined, trace, heat, weather, and crew triggers.
- Neutral-control recall: `42/54` correct.
- Systematic false positives: cyberpunk neutral noise input #3 selected `pressure-1` in all 3 batches; sailing neutral empty input #2 selected `pressure-1` in all 3 batches; sailing neutral noise inputs #2 and #3 selected `pressure-1` in all 3 batches each.
- Overall: `168/180` correct. Positive-trigger selection is already measured-ok; neutral-control restraint is measured-failing, especially sailing weather.

Lean guidance recall:

- Positive trigger recall: `126/126` correct.
- Neutral-control recall: `54/54` correct.
- Overall: `180/180` correct.
- Verdict: fixed-by-guidance in probe.

## Exact proposed guidance replacement

Replace the current pressure-selection bullet in `relevantJournalMemories` with:

```text
Choose the world-pressure IDs whose trigger matches this turn's immediate action and situation — the mechanic is in play because of what is happening now (feeding time in a vampire world, hacking under surveillance, sailing in heavy weather). Match the trigger to the immediate action, not merely the broad location, scene, or genre: being aboard a ship, in a vampire city, or in a surveillance zone is not enough by itself. Ordinary actions choose none unless a pressure trigger is actively occurring. Choose none whenever no pressure's trigger matches: most turns in most scenes engage no world mechanic, and a pressure that does not apply must stay out of context.
```

This proposed text is not applied to production in this branch. A more verbose variant that enumerated conversation/shopping/writing/resting also passed `180/180`, but the leaner text above is preferred because it is less fixture-specific.

## Evidence and cost

Preserved evidence batch cost, including bundled generation/judging/recall calls whose recall rows were later superseded by corrected fixtures: `$0.8993995` (`v3` `$0.2221384`, `v4` `$0.2195873`, `v5` `$0.2180201`, `v5 verbose guidance` `$0.2166701`, `v7 baseline` `$0.0109968`, `v7 lean guidance` `$0.0119868`).

Additional superseded recall iterations: `$0.0198880` (`v6 baseline` `$0.0036656`, `v6 guidance` `$0.0040556`, `v7 verbose guidance` `$0.0121668`). Known total spend for this probe line: `$0.9192875`.

Archival caveat: `v3`/`v4` recall rows used semantic pressure IDs and are superseded. `v5` recall rows used production-shaped IDs but predate the corrected noise-journal shape. Worldgen rows in all four full batches remain valid generation samples. `v7` is the decision-bearing recall evidence.

Method caveat: recall batches repeat the same three independently phrased inputs, so `9/9` means stable production-shaped decisions across repeated calls and phrasing variants, not nine independently generated semantic fixtures.
