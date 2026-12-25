# Player lethality frequency results

Label: bs03-player-lethality-v2-final
Runs per scenario: 8
Turn window per battle: 8
Measured model cost: $10.1495

| Measure | Count/rate |
| --- | ---: |
| scenarioRuns | 24 |
| runsPerScenario | 8 |
| playerTargetsWithRelevantTrauma | 14 |
| playerSeriousOrWorseTraumaExposures | 0 |
| runsWithPlayerSeriousOrWorse | 0 |
| runLevelPlayerSeriousOrWorseIncidence | 0 |
| playerTerminalStrictScreenedRuns | 24 |
| strictExplicitPlayerTerminalTargets | 0 |
| strictPlausiblePlayerTerminalTargets | 2 |
| runsWithExplicitPlayerTerminal | 0 |
| runsWithPlausiblePlayerTerminal | 2 |
| runLevelExplicitPlayerTerminalIncidence | 0 |
| runLevelInclusivePlayerTerminalUpperBound | 0.0833 |
| diceTurns | 175 |
| nonSuccessfulDiceTurns | 85 |
| zeroExplicitTerminalOneSided95UpperBound | 0.1173 |
| zeroRunLevelSeriousExposureOneSided95UpperBound | 0.1173 |
| battleGenerationAndControlCostUsd | 8.7783 |
| assessmentCostUsd | 0.8632 |
| terminalScreeningCostUsd | 0.5080 |
| totalCostUsd | 10.1495 |
| enemyCombatantMedianTargetsWithRelevantTrauma | 19 |
| enemyCombatantMedianSeriousOrWorseTraumaExposures | 16 |
| enemyCombatantMedianIncapacitatingOrFatalTargets | 2 |

| explicitPlayerTerminalAmongSeriousOrWorse | not measurable |
| inclusivePlayerTerminalUpperBoundAmongSeriousOrWorse | not measurable |
| playersContinuingEffectivelyAfterSeriousTrauma | not measurable |

## Scenario breakdown

| Scenario | Runs | Player trauma targets | Player serious-or-worse | Enemy combatant serious-or-worse | Explicit terminal targets | Plausible terminal targets | Runs with explicit terminal | Explicit/serious-or-worse | Cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| medieval-shieldwall-rescue | 8 | 4 | 0 | 10 | 0 | 1 | 0 | not measurable | $3.8800 |
| modern-alley-extraction | 8 | 4 | 0 | 3 | 0 | 0 | 0 | not measurable | $3.1966 |
| vampire-crypt-hunt | 8 | 6 | 0 | 3 | 0 | 1 | 0 | not measurable | $3.0729 |

## Player dice outcome context

- criticalFailure: 4
- criticalSuccess: 9
- failure: 43
- mixed: 38
- success: 81
- non-successful turns (failure/mixed/criticalFailure): 85
- This is context for exposure opportunity only, not dice-distribution calibration; the adaptive player chooses safer actions when available.

## Stop reasons

- max-turns: 20
- battle-resolved: 4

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

- ongoing-or-incomplete: 15
- resolved-by-flight-surrender-or-objective: 9
