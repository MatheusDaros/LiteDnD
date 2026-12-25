# Player lethality frequency results

> **Superseded archival measurement.** This report used one transcript assessment per battle and only strict-reviewed physically serious trauma targets, so restraint/capture terminal states could be missed and terminal screening was not independent of trauma severity. Use `bs03-player-lethality-v2-final` for the corrected three-vote assessment and independent full-transcript terminal screening of the same cached battles.

Label: bs03-player-lethality-v2
Runs per scenario: 8
Measured model cost: $9.0515

| Measure | Count/rate |
| --- | ---: |
| scenarioRuns | 24 |
| runsPerScenario | 8 |
| playerTargetsWithRelevantTrauma | 15 |
| playerSeriousOrWorseTraumaExposures | 0 |
| enemyCombatantTargetsWithRelevantTrauma | 19 |
| enemyCombatantSeriousOrWorseTraumaExposures | 16 |
| enemyCombatantIncapacitatingOrFatalTargets | 1 |
| playerTerminalStrictReviewCandidates | 0 |
| strictExplicitPlayerTerminalTargets | 0 |
| strictPlausiblePlayerTerminalTargets | 0 |
| runsWithExplicitPlayerTerminal | 0 |
| runsWithPlausiblePlayerTerminal | 0 |
| runLevelExplicitPlayerTerminalIncidence | 0 |
| runLevelInclusivePlayerTerminalUpperBound | 0 |
| runsWithPlayerSeriousOrWorse | 0 |
| runLevelPlayerSeriousOrWorseIncidence | 0.0000 |
| diceTurns | 175 |
| nonSuccessfulDiceTurns | 85 |
| zeroExplicitTerminalOneSided95UpperBound | 0.1173 |
| zeroRunLevelSeriousExposureOneSided95UpperBound | 0.1173 |
| battleGenerationAndControlCostUsd | 8.7783 |
| assessmentCostUsd | 0.2732 |
| strictCostUsd | 0 |
| totalCostUsd | 9.0515 |

| explicitPlayerTerminalAmongSeriousOrWorse | not measurable |
| inclusivePlayerTerminalUpperBoundAmongSeriousOrWorse | not measurable |
| playersContinuingEffectivelyAfterSeriousTrauma | not measurable |

## Scenario breakdown

| Scenario | Runs | Player trauma targets | Player serious-or-worse | Enemy combatant serious-or-worse | Explicit terminal targets | Plausible terminal targets | Runs with explicit terminal | Explicit/serious-or-worse | Cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| medieval-shieldwall-rescue | 8 | 5 | 0 | 10 | 0 | 0 | 0 | not measurable | $3.4415 |
| modern-alley-extraction | 8 | 4 | 0 | 3 | 0 | 0 | 0 | not measurable | $2.8378 |
| vampire-crypt-hunt | 8 | 6 | 0 | 3 | 0 | 0 | 0 | not measurable | $2.7722 |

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
- Enemy-combatant severity is descriptive comparison context from the same transcript assessments. It excludes configured opening allies such as Tam/Vale, but target counts are not independent trials and enemy/player tactical exposure differs by design.
- The adaptive player is competent and survival-minded; dice outcomes are never forced or edited.
- Incidence is observed within the configured turn window. Battles still active at max-turns are censored there, so terminal rates are windowed lower-bound evidence rather than whole-battle lifetime rates. Plausible-but-unconfirmed strict targets are reported separately as an inclusive upper-bound component.
- Serious-or-worse exposure counts are the denominator for conversion rates; a zero denominator means conversion is not measurable, not zero.
- When a rate is zero, the corresponding zero-event upper-bound field is the exact one-sided 95% zero-event upper bound under independent identical battles; scenario and player adaptation make that an approximation rather than a guarantee.

## Harness iteration and validation costs

- Valid reused battle generation/control cost: `$8.7783`; valid clean reassessment cost: `$0.2732` (both already included in measured model cost).
- Superseded first assessment pass: `$0.2839`, discarded because the transcript view included harness objective metadata. It independently produced the same zero-serious/zero-terminal result.
- Smoke validation: `$0.2800` + `$0.2398`.
- Crashed pre-cache partial generation: at least `$0.8603` (partial meter total; not exactly recoverable).
- Total harness iteration/validation cost outside the valid measurement: at least `$1.6640`.

## End states

- ongoing-or-incomplete: 16
- resolved-by-flight-surrender-or-objective: 8
