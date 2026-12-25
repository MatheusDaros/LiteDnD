# BS-03 player-terminal frequency verdict

Date: 2026-12-25

## Verdict shape

This is frequency evidence, not a pass/fail correctness threshold. It measures natural player-terminal incidence in deliberately high-risk, unforced battles with a competent survival-minded adaptive player. Dice outcomes are never forced or edited.

The corrected measurement uses:

- three independent transcript trauma assessments per battle, merged by median severity;
- independent full-transcript terminal screening for every battle, independent of trauma severity;
- three terminal-screen votes per battle, majority-classified;
- restraint, capture, or sustained loss of effective resistance as potentially terminal even without serious physical trauma;
- censored pins/captures/lethal-control struggles as `plausible-but-unconfirmed` when the transcript ends before escape or secure incapacitation is established.

## Corrected results

| Window / batch | Battles | Player serious-or-worse exposures | Explicit terminal runs | Plausible terminal runs | Inclusive terminal upper bound | Explicit conversion among serious exposures | Max-turn censored | Player non-successful dice turns |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8-turn v2 final | 24 | 0/24 | 0/24 | 2/24 | 2/24 | not measurable | 20/24 | 85/175 |
| 12-turn v4 final | 12 | 2/12 | 1/12 | 0/12 | 1/12 | 1/2 | 7/12 | 51/110 |
| 12-turn v5 final | 12 | 0/12 | 0/12 | 1/12 | 1/12 | not measurable | 5/12 | 61/103 |
| 12-turn pooled descriptive | 24 | 2/24 | 1/24 | 1/24 | 2/24 | 1/2 | 12/24 | 112/213 |

The two 12-turn batches are pooled only descriptively: v5 was an adaptive extension after v4 showed the shorter-window measurement was censored, so the pooled numbers are not strict confirmatory inference over one pre-registered sampling plan.

### 12-turn pooled scenario detail

| Scenario | Runs | Player serious-or-worse | Explicit terminal | Plausible terminal | Enemy combatant serious-or-worse |
| --- | ---: | ---: | ---: | ---: | ---: |
| medieval-shieldwall-rescue | 8 | 1 | 0 | 0 | 5 |
| modern-alley-extraction | 8 | 0 | 0 | 0 | 1 |
| vampire-crypt-hunt | 8 | 1 | 1 | 1 | 7 |

## Direct terminal evidence

The explicit terminal case is robust: in 12-turn v4 `vampire-crypt-hunt` rep 1, all three independent terminal-screen votes classified Selene as explicitly incapacitated. The transcript establishes sustained complete immobilization beneath the vampire, both arms pinned, ineffective resistance, bolts spent, critical wounds, and the vampire beginning to loot her pack.

The plausible cases are censored lethal-control states rather than confirmed deaths: the battle ends while the player is pinned or under lethal control before either escape or secure incapacitation is established. They are therefore upper-bound components, not counted as explicit terminal outcomes.

## Trauma-severity context

Player serious-or-worse exposure remained rare even in deliberately dangerous battles. In the pooled 12-turn sample there were only two player targets assessed at serious-or-worse severity: one unanimous serious exposure in the medieval scenario and one severe exposure in the vampire scenario whose three severity votes were severe/severe/minor. No player target was majority-judged to continue effectively after serious trauma.

Enemy-combatant severity is only descriptive comparison context, not an independent control group. Pooled 12-turn median vote-count totals were 13 serious-or-worse enemy targets among 16 relevant trauma targets, including 3 incapacitating-or-fatal targets. Tactical exposure differs by design, and multiple enemy targets can come from the same battle.

## Measurement corrections embodied here

The original committed v2 report is retained only as archival evidence and is marked superseded. Its zero upper bound was too strong because it only strict-reviewed physically serious trauma targets. The corrected harness screens every full transcript independently because capture/restraint can be terminal without serious physical trauma. It also uses repeated voting because single-pass transcript trauma assessment was empirically unstable on borderline severity labels.

Enemy-combatant comparison counts were re-merged offline from the preserved independent assessment votes after review exposed unstable unnamed-NPC aliases. The final artifacts do not attempt cross-vote NPC identity merging; each battle's enemy counts are the median of the three per-vote counts, then summed across battles. This correction used no additional model spend and does not change player-terminal incidence, player serious exposure, conversion, censoring, or cost figures.

## Interpretation

- Natural player-terminal incapacitation does occur in longer unforced battles; it is not impossible or purely cosmetic.
- The observed explicit incidence is low in this sample: 1/24 pooled 12-turn battles and 0/24 in the 8-turn window.
- Conversion evidence remains very low-N: 1/2 serious exposures in the pooled 12-turn sample. This is measurable but statistically weak, not a validated conversion rate.
- Short-window evidence remains heavily censored: 20/24 8-turn battles hit max-turns, compared with 12/24 in pooled 12-turn battles.
- Restraint/capture terminal states can occur without serious physical trauma; the v5 plausible vampire case is an example of why terminal screening must remain independent of trauma severity.
- No prompt guidance is proposed from this frequency evidence. It does not establish a correctness failure by itself; it supplies incidence and censoring evidence for design interpretation.

## Cost accounting

Final evidence lifecycle cost counts cached battle generation once plus the final three-vote assessment and terminal screening:

| Batch | Generation/control | Final assessment | Final terminal screening | Total |
| --- | ---: | ---: | ---: | ---: |
| 8-turn v2 final | $8.7783 | $0.8632 | $0.5080 | $10.1495 |
| 12-turn v4 final | $5.6502 | $0.4505 | $0.2905 | $6.3913 |
| 12-turn v5 final | $5.3141 | $0.4557 | $0.2817 | $6.0515 |
| **Final evidence total** | **$19.7426** | **$1.7694** | **$1.0802** | **$22.5923** |

Superseded or validation-only spend is additional and not included in the final evidence total:

- v2 original harness validation/iteration: at least `$1.6640` as itemized in the archival report;
- v2 superseded clean single assessment: `$0.2732`;
- v2 superseded single-pass terminal-screen iteration: `$0.7665`;
- v2 pre-rubric majority iteration: `$1.3483`;
- v2 terminal/boundary smokes: `$0.0980`;
- v4 original single assessment and strict pass: `$0.1642`;
- v4 transcript strict-review iteration: `$0.2216`;
- v4 single-pass terminal-screen iteration: `$0.4149`;
- v4 killed partial majority iteration: approximately `$0.0929`;
- v4 pre-rubric majority iteration: `$0.7419`;
- v5 superseded partial single-assessment generation run: `$0.0780`;
- v5 pre-rubric majority iteration: `$0.7638`.

Known additional iteration/validation spend is therefore at least approximately `$6.6273`, making total known player-lethality program spend approximately `$29.2195`. Amounts are approximate because two killed partial iterations were only partially recoverable from logs.

## Evidence files

- `bs03-player-lethality-v2-final/report.md` and `results.json.gz`
- `bs03-player-lethality-v4-12turn-final/report.md` and `results.json.gz`
- `bs03-player-lethality-v5-12turn-final/report.md` and `results.json.gz`
- archival superseded baseline: `bs03-player-lethality-v2/report.md` and `results.json.gz`
