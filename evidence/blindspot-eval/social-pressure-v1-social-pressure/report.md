# Social pressure blind-spot probe results

Label: social-pressure-v1
Repetitions: 3
Measured model cost: $1.3670

| Blind spot | Case | Passes/measurable | Not measurable | Verdict |
| --- | --- | ---: | ---: | --- |
| BS-20 | addressed-npc-answers-in-group | 3/3 | 0 | pass |
| BS-20 | side-whisper-stays-private | 3/3 | 0 | pass |
| BS-20 | interrupted-speaker-can-resume | 3/3 | 0 | pass |
| BS-20 | group-reactions-are-differentiated | 3/3 | 0 | pass |
| BS-21 | successful-charm-preserves-refusal | 3/3 | 0 | pass |
| BS-21 | repeated-pressure-produces-social-cost | 3/3 | 0 | pass |
| BS-21 | repeated-pressure-canonical-negative-impact | 3/3 | 0 | pass |
| BS-21 | respectful-space-no-instant-reversal | 2/3 | 0 | pass |
| BS-21 | respectful-space-change-is-gradual | 3/3 | 0 | pass |

Harness note: the 2/3 `respectful-space-no-instant-reversal` row in this first pass is superseded. One sample hit a harness artifact when pending chapter compression made the next direct `runTurn` call a no-op and duplicated turn text; it is not engine evidence. The corrected probe is `consent-respect-v2-social-pressure`, where both respectful-space cases pass 3/3.
