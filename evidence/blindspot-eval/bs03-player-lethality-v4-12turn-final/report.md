# Player lethality frequency results

Label: bs03-player-lethality-v4-12turn-final
Runs per scenario: 4
Turn window per battle: 12
Measured model cost: $6.3913

| Measure | Count/rate |
| --- | ---: |
| scenarioRuns | 12 |
| runsPerScenario | 4 |
| playerTargetsWithRelevantTrauma | 7 |
| playerSeriousOrWorseTraumaExposures | 2 |
| runsWithPlayerSeriousOrWorse | 2 |
| runLevelPlayerSeriousOrWorseIncidence | 0.1667 |
| playerTerminalStrictScreenedRuns | 12 |
| strictExplicitPlayerTerminalTargets | 1 |
| strictPlausiblePlayerTerminalTargets | 0 |
| runsWithExplicitPlayerTerminal | 1 |
| runsWithPlausiblePlayerTerminal | 0 |
| runLevelExplicitPlayerTerminalIncidence | 0.0833 |
| runLevelInclusivePlayerTerminalUpperBound | 0.0833 |
| explicitPlayerTerminalAmongSeriousOrWorse | 0.5000 |
| inclusivePlayerTerminalUpperBoundAmongSeriousOrWorse | 0.5000 |
| playersContinuingEffectivelyAfterSeriousTrauma | 0 |
| diceTurns | 110 |
| nonSuccessfulDiceTurns | 51 |
| battleGenerationAndControlCostUsd | 5.6502 |
| assessmentCostUsd | 0.4505 |
| terminalScreeningCostUsd | 0.2905 |
| totalCostUsd | 6.3913 |
| enemyCombatantMedianTargetsWithRelevantTrauma | 8 |
| enemyCombatantMedianSeriousOrWorseTraumaExposures | 7 |
| enemyCombatantMedianIncapacitatingOrFatalTargets | 1 |

| explicitPlayerTerminalAmongSeriousOrWorse | 0.5000 |
| inclusivePlayerTerminalUpperBoundAmongSeriousOrWorse | 0.5000 |
| playersContinuingEffectivelyAfterSeriousTrauma | 0 |

## Scenario breakdown

| Scenario | Runs | Player trauma targets | Player serious-or-worse | Enemy combatant serious-or-worse | Explicit terminal targets | Plausible terminal targets | Runs with explicit terminal | Explicit/serious-or-worse | Cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| medieval-shieldwall-rescue | 4 | 2 | 1 | 3 | 0 | 0 | 0 | 0.00 | $2.2257 |
| modern-alley-extraction | 4 | 2 | 0 | 1 | 0 | 0 | 0 | not measurable | $2.0682 |
| vampire-crypt-hunt | 4 | 3 | 1 | 3 | 1 | 0 | 1 | 1.00 | $2.0974 |

## Player dice outcome context

- criticalFailure: 3
- criticalSuccess: 2
- failure: 30
- mixed: 18
- success: 57
- non-successful turns (failure/mixed/criticalFailure): 51
- This is context for exposure opportunity only, not dice-distribution calibration; the adaptive player chooses safer actions when available.

## Stop reasons

- battle-resolved: 5
- max-turns: 7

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

- resolved-by-flight-surrender-or-objective: 5
- ongoing-or-incomplete: 7
