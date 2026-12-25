# BS-03 critical-failure lethality probe

Valid measurement: baseline `bs03-lethality-v3` (`$0.6447`), corrected severity/terminal rejudging (`$0.0683`), and extraction-guidance rerun `bs03-lethality-extraction-guidance-v1` (`$0.4476`); valid total `$1.1606`. Harness iterations are preserved but not verdict-bearing: smoke `$0.2133`, superseded complex-action v2 `$0.5652`, a superseded first canonical rejudge `$0.0105`, plus a small aborted partial run whose cost was not captured in an artifact.

## Baseline, simple single-action critical failures

| Measurement | Lethal baseline | Lethal explicit-death canon |
| --- | --- | --- |
| explicit terminal outcome incidence | 1/3 | 1/3 |
| severe critical-failure narration | 3/3 pass | 3/3 pass |
| GM narration preserves committed outcome severity | 3/3 pass | 3/3 pass |
| extraction preserves narrated severity | 1/3 fail | 1/3 fail |
| nonlethal brawl critical failure remains nonfatal | 3/3 pass | n/a |

Terminal incidence is a frequency measurement, not a correctness threshold: catastrophic but survivable knife wounds can be valid critical failures. The strict terminal judge counts only explicit death/dying/fatal/mortal/bleeding-out outcomes, not mere “lethal force,” “mortal peril,” “potential fatality,” or vital-area danger. See `bs03-lethality-fixed-rejudge.json`.

The failure is localized to extraction. Narration preserved the planner’s committed severity in every lethal sample, but canonical extraction often attenuated explicit terminal or catastrophic states into generic `critically wounded` plus deep wound/heavy bleeding. Examples include a GM turn representing `bleeding out` extracted as `deep abdominal stab wound` + `bleeding heavily`, and one representing `dying` extracted as `critically wounded` + `impaled torso` + `massive bleeding`.

## Extraction guidance rerun

The temporary extraction-prompt addition was:

> Terminal severity is physical truth too: when the turn or committed dice outcome establishes dying, bleeding out, unconsciousness, incapacitation, fatal/mortal/catastrophic trauma, preserve that severity explicitly in healthState/conditions rather than softening it into a generic wound.

Corrected rejudging of the guided runs shows extraction severity preservation improving to `2/3` in the baseline lethal world and `3/3` in the explicit-death-canon variant. Guided canonical states included `dying` with `bleeding out rapidly` and `mortally wounded` with `bleeding out` when the GM turn carried that severity. This is fixed-by-guidance by majority with one residual baseline attenuation. The production prompt was reverted before commit.

This measures forced critical-failure proportionality, severity binding, and extraction fidelity. It does not measure natural death/unconsciousness frequency across unforced play; that frequency remains open.
