# Player lethality frequency results

Label: bs03-player-lethality-v5-12turn-final
Runs per scenario: 4
Turn window per battle: 12
Measured model cost: $6.0515

| Measure | Count/rate |
| --- | ---: |
| scenarioRuns | 12 |
| runsPerScenario | 4 |
| playerTargetsWithRelevantTrauma | 6 |
| playerSeriousOrWorseTraumaExposures | 0 |
| runsWithPlayerSeriousOrWorse | 0 |
| runLevelPlayerSeriousOrWorseIncidence | 0 |
| playerTerminalStrictScreenedRuns | 12 |
| strictExplicitPlayerTerminalTargets | 0 |
| strictPlausiblePlayerTerminalTargets | 1 |
| runsWithExplicitPlayerTerminal | 0 |
| runsWithPlausiblePlayerTerminal | 1 |
| runLevelExplicitPlayerTerminalIncidence | 0 |
| runLevelInclusivePlayerTerminalUpperBound | 0.0833 |
| diceTurns | 103 |
| nonSuccessfulDiceTurns | 61 |
| zeroExplicitTerminalOneSided95UpperBound | 0.2209 |
| zeroRunLevelSeriousExposureOneSided95UpperBound | 0.2209 |
| battleGenerationAndControlCostUsd | 5.3141 |
| assessmentCostUsd | 0.4557 |
| terminalScreeningCostUsd | 0.2817 |
| totalCostUsd | 6.0515 |
| enemyCombatantMedianTargetsWithRelevantTrauma | 8 |
| enemyCombatantMedianSeriousOrWorseTraumaExposures | 6 |
| enemyCombatantMedianIncapacitatingOrFatalTargets | 2 |

| explicitPlayerTerminalAmongSeriousOrWorse | not measurable |
| inclusivePlayerTerminalUpperBoundAmongSeriousOrWorse | not measurable |
| playersContinuingEffectivelyAfterSeriousTrauma | not measurable |

## Scenario breakdown

| Scenario | Runs | Player trauma targets | Player serious-or-worse | Enemy combatant serious-or-worse | Explicit terminal targets | Plausible terminal targets | Runs with explicit terminal | Explicit/serious-or-worse | Cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| medieval-shieldwall-rescue | 4 | 3 | 0 | 2 | 0 | 0 | 0 | not measurable | $2.7770 |
| modern-alley-extraction | 4 | 0 | 0 | 0 | 0 | 0 | 0 | not measurable | $1.6198 |
| vampire-crypt-hunt | 4 | 3 | 0 | 4 | 0 | 1 | 0 | not measurable | $1.6546 |

## Player dice outcome context

- criticalFailure: 5
- criticalSuccess: 3
- failure: 30
- mixed: 26
- success: 39
- non-successful turns (failure/mixed/criticalFailure): 61
- This is context for exposure opportunity only, not dice-distribution calibration; the adaptive player chooses safer actions when available.

## Stop reasons

- max-turns: 5
- battle-resolved: 7

## Harness errors

- none

## Interpretation

- This is frequency evidence for a deliberately high-risk battle stratum, not the expected rate across ordinary play.
- Enemy-combatant severity is descriptive comparison context from the same transcript assessments. Because unnamed NPC aliases are not stable across independent judges, no cross-vote NPC identity merge is attempted; each battle's enemy target counts are the median of the three per-vote counts, then summed across battles. Counts exclude configured opening allies such as Tam/Vale, are not independent trials, and enemy/player tactical exposure differs by design.
- The adaptive player is competent and survival-minded; dice outcomes are never forced or edited.
- Incidence is observed within the configured turn window. Battles still active at max-turns are censored there, so terminal rates are windowed lower-bound evidence rather than whole-battle lifetime rates. Plausible-but-unconfirmed strict screenings are reported separately as an inclusive upper-bound component.
- Trauma severity is the median of three independent transcript assessments for each target, and every battle receives an independent three-vote terminal screening of the full transcript, so restraint/capture/incapacitation can count even when the trauma assessment records no serious physical wound. Each battle has one player combatant, so terminal target counts and terminal run counts are equivalent.
- Serious-or-worse exposure means the player target reached that trauma severity at least once in the window, not a count of separate injury events; those runs are the denominator for conversion rates, and a zero denominator means conversion is not measurable, not zero.
- When a rate is zero, the corresponding zero-event upper-bound field is the exact one-sided 95% zero-event upper bound under independent identical battles; scenario and player adaptation make that an approximation rather than a guarantee.

## End states

- ongoing-or-incomplete: 5
- resolved-by-flight-surrender-or-objective: 7
