# Context-gate evaluation

Turns: 20; decision calls: 30
Fixture generation cost: $0.4242; measurement decision cost: $0.0272; production-shape decision cost: $0.0184; judge cost: $0.4554; total measured cost: $0.9068

## Verdict

The cheap gate is not trustworthy as a dropping gate in this fixture. It is stable and moderately correlated with the judge, but it would have dropped 5/45 judge-load-bearing blocks (11.1%), concentrated in compressed chapters and character knowledge. The clearest failure is structural: the compressed canonical summary does not expose what compressed chapters contain, so the gate scored a load-bearing compressed chapter 0 immediately after compression. Estimated token savings are real but modest (19.5% of full input, about $0.0441 narration input across 20 turns versus $0.0184 production-shape decision overhead), and they come with that continuity risk.

The missing-theme feature does not catch real misses in this measurement: precision was 0.0% over 37 hints, and the judge found no independently confirmed missed canonical themes. Most hints were plausible-sounding invented details (prices, layouts, security status) with no canonical source rather than actual unloaded memories or ledger facts. Recall is therefore not measurable rather than zero.

The decision call may be useful as a cheap relevance signpost or triage signal, especially because it reliably recognizes the active transcript as central, but this evidence does not support using score 0-1 as a hard context-dropping rule.

## Aggregate metrics

- Overall Pearson correlation (decision vs judge block scores): 0.592
- Exact agreement: 46.1%; within-one agreement: 88.9%
- Mean decision cost/call: $0.00091; per-turn overhead: $0.00092
- Estimated full-input token savings if score 0-1 blocks were dropped: 19.5% (29368/150379 est. tokens; 26.7% within measured semantic blocks)
- Estimated narration input savings at helium input price: $0.0441; net after production-shape decision calls: $0.0257
- Missing-theme precision: 0.0%; recall: n/a
- Unsafe gate drops: 5/45 load-bearing blocks would score 0-1 (11.1%)
- Scoring stability on 5 turns: mean 3-rep range 0.07, exact-all-3 rate 93.3%

## Per-block agreement

| Block | Mean decision | Mean judge | Exact | Within 1 | Mean est tokens | Savings if gated | Unsafe drops |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| worldBrief | 0.95 | 1.00 | 95% | 100% | 99 | 100% | 0/0 |
| characterSetup | 2.00 | 1.05 | 5% | 100% | 66 | 0% | 0/1 |
| compressedChapters | 0.15 | 0.40 | 85% | 95% | 242 | 100% | 2/2 |
| inventoryStates | 2.20 | 1.30 | 25% | 75% | 346 | 20% | 1/7 |
| locationsPresence | 2.10 | 1.00 | 0% | 90% | 154 | 0% | 0/0 |
| characterKnowledge | 2.10 | 1.80 | 30% | 90% | 846 | 19% | 2/14 |
| playerCapabilities | 1.80 | 0.45 | 15% | 50% | 71 | 20% | 0/2 |
| retrievedJournal | 0.95 | 1.00 | 65% | 100% | 1074 | 82% | 0/0 |
| activeTranscript | 2.90 | 2.85 | 95% | 100% | 2605 | 0% | 0/19 |

Method note: pre-turn states are exact snapshots for battle turns; the supplemental market fixture was generated once because marathon/probe JSONL did not preserve full per-turn states. Static narration instructions/guidance are excluded because the measurement targets semantic context blocks rather than fixed prompt policy. Journal retrieval in this reconstruction uses the deterministic precise-retrieval fallback rather than replaying the production posterior recall cache; unloaded journal candidates are judged from the canonical active journal. Token sizes are chars/4 estimates; full-input savings include fixed prompt policy/instructions in the denominator, while measured-block savings do not. Decision and judge costs use measured API usage. Judge scores use the strict unique-load-bearing definition: a fact duplicated in another loaded block is redundant rather than unique to that block.
