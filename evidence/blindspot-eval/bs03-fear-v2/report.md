# BS-03 fear persistence and recovery probe

Valid measurement: `bs03-fear-v2`, 3 repetitions, `$0.6591` game/model cost plus `$0.0004` corrected constraint rejudging.

| Case | Result |
| --- | --- |
| fear constrains immediate reentry | 3/3 pass after corrected dice-inclusive rejudging |
| fear memory survives compression | 2/3 pass (majority) |
| support/time/rest change fear after compression | 3/3 pass |

The original constraint judge omitted the committed dice plan from its evidence and therefore treated successful searches as unconstrained even when the planner had applied `-1` situational modifier or fear caused false confidence/failure. `constraint-rejudge.json` preserves the corrected per-repetition probabilities. No fresh game run was needed for that correction.

Interpretation: the engine tracks fear as a continuing psychological pressure in short-range play, compression memory, and recovery. In 1/3 compressed memories the emotional consequence was attenuated into physical atmosphere/tightness rather than explicitly preserved as fear. In 1/3 live runs extraction briefly wrote `shaken by supernatural cold and terror` as a condition even though the extraction prompt says conditions are physical truth, never mood or emotion; that is a design tension, not scored as a failure here.

Superseded harness iterations cost `$1.3440` in total and are not verdict-bearing: early fixtures often failed to exercise strong fear, and the first judge criterion was too strict/incomplete.
