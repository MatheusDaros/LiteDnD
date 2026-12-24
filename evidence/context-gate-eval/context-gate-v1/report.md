# Context-gate evaluation

Turns: 20; decision calls: 30
Fixture generation cost: $0.4273; measurement decision cost: $0.0276; production-shape decision cost: $0.0185; judge cost: $0.4507; total measured cost: $0.9055

## Verdict

The cheap gate is not trustworthy as a dropping gate in this fixture. It is stable and moderately correlated with the judge, but it would have dropped 5/38 judge-load-bearing blocks (13.2%). Estimated token savings are 15.3%, about $0.0429 narration input across 20 turns versus $0.0185 production-shape decision overhead.

Missing-theme precision: 0.0%; recall: not measurable.

## Aggregate metrics

- Overall Pearson correlation (decision vs judge block scores): 0.657
- Exact agreement: 48.9%; within-one agreement: 91.1%
- Mean decision cost/call: $0.00092; per-turn overhead: $0.00092
- Estimated full-input token savings if score 0-1 blocks were dropped: 15.3% (28595/187422 est. tokens; 26.6% within measured semantic blocks)
- Estimated narration input savings at helium input price: $0.0429; net after decision calls: $0.0244
- Missing-theme precision: 0.0%; recall: n/a
- Unsafe gate drops: 5/38 load-bearing blocks would score 0-1 (13.2%)
- Scoring stability on 5 turns: mean 3-rep range 0.04, exact-all-3 rate 95.6%

## Per-block agreement

| Block | Mean decision | Mean judge | Exact | Within 1 | Mean est tokens | Savings if gated | Unsafe drops |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| worldBrief | 1.00 | 0.95 | 95% | 100% | 99 | 100% | 0/0 |
| characterSetup | 1.90 | 1.00 | 15% | 95% | 66 | 9% | 0/1 |
| compressedChapters | 0.25 | 0.40 | 90% | 95% | 194 | 100% | 2/2 |
| inventoryStates | 2.20 | 1.20 | 15% | 75% | 285 | 12% | 1/4 |
| locationsPresence | 1.95 | 1.00 | 15% | 90% | 106 | 13% | 0/0 |
| characterKnowledge | 2.15 | 1.55 | 30% | 90% | 859 | 19% | 2/11 |
| playerCapabilities | 1.65 | 0.60 | 15% | 80% | 73 | 35% | 0/1 |
| retrievedJournal | 1.20 | 1.00 | 75% | 95% | 1092 | 81% | 0/0 |
| activeTranscript | 2.90 | 2.80 | 90% | 100% | 2597 | 0% | 0/19 |

Method note: pre-turn states are exact snapshots for battle turns. Static narration instructions/guidance are excluded from measured semantic block contents because they are fixed prompt policy, but retained in the full-input savings denominator. Judge scores use the strict unique-load-bearing definition: a fact duplicated in another loaded block is redundant rather than unique to that block. Journal retrieval in this reconstruction uses the deterministic precise-retrieval fallback rather than replaying the production posterior recall cache; unloaded journal candidates are judged from the canonical active journal. Token sizes are chars/4 estimates; full-input savings include fixed prompt policy/instructions in the denominator, while measured-block savings do not. Decision and judge costs use measured API usage.
