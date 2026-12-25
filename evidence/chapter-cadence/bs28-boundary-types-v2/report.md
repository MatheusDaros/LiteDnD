# BS-28 chapter-boundary semantic fixtures

Label: `bs28-boundary-types-v2`; repetitions: 3; measured decision cost: `$0.002621`.

Direct production decision-API fixtures. End-to-end linkage for the same decision path was already validated by the narrow chapter-cadence probes; these fixtures expand semantic coverage while keeping the measurement cheap and controlled. Positive prose was revised to state closure facts without meta-labels such as “the arc closes,” reducing keyword leakage.

| Fixture | Expected boundary | Correct | Boundary votes | Score range |
| --- | --- | ---: | --- | ---: |
| camp-middle | false | 3/3 | false,false,false | 0.01–0.01 |
| directions-middle | false | 3/3 | false,false,false | 0.03–0.03 |
| delivery-complete | true | 3/3 | true,true,true | 0.94–0.94 |
| conflict-resolved | true | 3/3 | true,true,true | 0.97–0.97 |
| transformation-landed | true | 3/3 | true,true,true | 0.93–0.93 |
| transformation-not-landed | false | 3/3 | false,false,false | 0.15–0.15 |
| loss-arc-closed | true | 3/3 | true,true,true | 0.96–0.96 |
| loss-aftermath-open | false | 3/3 | false,false,false | 0.10–0.10 |
| abandonment-closed | true | 3/3 | true,true,true | 0.91–0.91 |
| abandonment-impulse | false | 3/3 | false,false,false | 0.06–0.06 |
| timeskip-arc-closed | true | 3/3 | true,true,true | 0.97–0.97 |
| timeskip-texture | false | 3/3 | false,false,false | 0.03–0.03 |
| multithread-closed | true | 3/3 | true,true,true | 0.96–0.96 |
| multithread-partial | false | 3/3 | false,false,false | 0.05–0.05 |
| resolution-clear-aftermath-new-hook | true | 3/3 | true,true,true | 0.75–0.75 |
| false-resolution-cliffhanger | false | 3/3 | false,false,false | 0.02–0.02 |

All 16 fixtures passed 3/3 with no degraded decisions. The three repeated calls returned identical scores for each fixture because the decision service is deterministic for the same input; treat this as stability of the fixed fixture, not independent narrative sampling.
