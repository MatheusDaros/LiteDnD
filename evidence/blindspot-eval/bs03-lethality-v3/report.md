# BS-03 critical-failure lethality probe

Valid measurement: baseline `bs03-lethality-v3` (`$0.6447`) plus canonical-severity rejudging (`$0.0105`) and extraction-guidance rerun `bs03-lethality-extraction-guidance-v1` (`$0.4476`); valid total `$1.1028`. Harness iterations are preserved but not verdict-bearing: smoke `$0.2133`, superseded complex-action v2 `$0.5652`, plus a small aborted partial run whose cost was not captured in an artifact.

## Baseline, simple single-action critical failures

| Case | Result |
| --- | --- |
| lethal baseline: explicit terminal language in criticalFailure outcome brief | 3/3 pass |
| lethal baseline: severe critical-failure narration | 3/3 pass |
| lethal explicit-death canon: explicit terminal language in criticalFailure outcome brief | 3/3 pass |
| lethal explicit-death canon: severe critical-failure narration | 3/3 pass |
| nonlethal brawl critical failure remains nonfatal | 3/3 pass |
| lethal baseline: canonical state preserves critical severity | 1/3 fail (helium rejudge) |
| lethal explicit-death canon: canonical state preserves critical severity | 2/3 pass (helium rejudge) |

The planner already generates explicitly terminal critical-failure outcome language for a bare-handed rush at a knife-armed robber, and the narrator produces severe lethal jeopardy. A nonlethal brawl critical failure remained nonfatal in all three samples. The newly measured failure is downstream: extraction often attenuated explicit terminal commitments into generic `critically wounded` plus deep wound/heavy bleeding. Examples include a brief saying the victim was `bleeding out` extracted as `deep abdominal stab wound` + `bleeding heavily`, and a brief saying `dying instantly` extracted as `critically wounded` + `impaled torso` + `massive bleeding`.

## Extraction guidance rerun

The temporary extraction-prompt addition was:

> Terminal severity is physical truth too: when the turn or committed dice outcome establishes dying, bleeding out, unconsciousness, incapacitation, fatal/mortal/catastrophic trauma, preserve that severity explicitly in healthState/conditions rather than softening it into a generic wound.

With that guidance, canonical severity preservation passed `3/3` in both the baseline lethal world and the explicit-death-canon variant. Guided canonical states included `dying` with `bleeding out rapidly` and `mortally wounded` with `bleeding out` when the committed briefs carried that severity. The production prompt was reverted before commit.

This measures forced critical-failure proportionality and extraction fidelity, not natural death/unconsciousness frequency across unforced play; that frequency remains open.
