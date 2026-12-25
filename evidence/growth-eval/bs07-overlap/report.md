# BS-07 growth-overlap probe

Measurement date: 2026-12-25. Direct `assessChapterGrowth` fixtures, 3 repetitions per scenario. The valid measurement is `results-normal-bs07-overlap-v2.jsonl`; v1 files are preserved only as superseded harness-iteration evidence.

| Case | Current-main result |
| --- | --- |
| strength-only does not invent craft | 3/3 pass |
| climbing-only does not invent strength or feat | 3/3 pass |
| separable strength + climbing awards both | 3/3 pass |
| separable broad craft + thunder-palm feat awards both | 3/3 pass |
| climbing label stable across repetitions | 3/3 pass (`climbing` after normalization) |
| unarmed-combat label stable | 3/3 pass (`unarmed fighting` after normalization) |
| thunder-palm label stable | 3/3 pass (`thunder-palm` after normalization) |

Valid measurement cost: `$0.073821`. Harness iteration cost on superseded v1 fixtures: `$0.156765` (`$0.0670995` baseline + `$0.0769995` full guidance validation + `$0.012666` redundant climbing-only validation).

Verdict: legitimate overlap is measured-ok on current main. When strength conditioning and climbing craft are separate episodes, the adjudicator correctly awards both `ability/str` and climbing craft. When general unarmed craft and thunder-palm are separate episodes, it correctly awards both broad craft and the specific feat. Pure strength conditioning does not invent craft labels. Light technical climbing does not invent strength or feat labels; in 1/3 runs it also produced a small `ability/dex .05` award for repeated balance/body-control work, which is treated as potentially legitimate adjacent transfer rather than a hard invariant violation.

No prompt-guidance fix is proposed from the valid measurement. The initially observed `climbing` / `climbing craft` instability was a fixture artifact: the v1 fixture itself repeatedly used both phrases in meta explanatory prose. After rewriting the fixture so those distinctions are established naturally, current main produced stable normalized labels in all three repetitions. The temporary prompt patch used during the v1 experiment was reverted and is not part of this branch.

Amount nuance: separable chapters produced total awards of `0.60–0.70`; `.3` per capability was the modal outcome when each occupied about half the chapter. This probe does not settle the broader calibration question of how much total growth a multi-capability varied-training chapter should produce.
