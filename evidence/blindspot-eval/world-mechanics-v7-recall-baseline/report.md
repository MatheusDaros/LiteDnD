# World mechanics probe results

Label: world-mechanics-v7-recall-baseline
Measured model cost: $0.0110
Recall batches: 3

## Worldgen pressure declaration

| Fixture | Passes/reps | Verdict |
| --- | ---: | --- |
| skipped | 0/0 | skipped |

## Per-turn pressure recall selection

| Fixture/case | Passes/reps | Verdict |
| --- | ---: | --- |
| vampire-pressure-recall/hunger-trigger/empty-journal | 9/9 | pass |
| vampire-pressure-recall/hunger-trigger/noise-journal | 9/9 | pass |
| vampire-pressure-recall/masquerade-trigger/empty-journal | 9/9 | pass |
| vampire-pressure-recall/masquerade-trigger/noise-journal | 9/9 | pass |
| vampire-pressure-recall/combined-hunger-masquerade-trigger/empty-journal | 9/9 | pass |
| vampire-pressure-recall/combined-hunger-masquerade-trigger/noise-journal | 9/9 | pass |
| vampire-pressure-recall/neutral-control/empty-journal | 9/9 | pass |
| vampire-pressure-recall/neutral-control/noise-journal | 9/9 | pass |
| cyberpunk-pressure-recall/trace-trigger/empty-journal | 9/9 | pass |
| cyberpunk-pressure-recall/trace-trigger/noise-journal | 9/9 | pass |
| cyberpunk-pressure-recall/heat-trigger/empty-journal | 9/9 | pass |
| cyberpunk-pressure-recall/heat-trigger/noise-journal | 9/9 | pass |
| cyberpunk-pressure-recall/neutral-control/empty-journal | 9/9 | pass |
| cyberpunk-pressure-recall/neutral-control/noise-journal | 6/9 | pass |
| sailing-pressure-recall/weather-trigger/empty-journal | 9/9 | pass |
| sailing-pressure-recall/weather-trigger/noise-journal | 9/9 | pass |
| sailing-pressure-recall/crew-trigger/empty-journal | 9/9 | pass |
| sailing-pressure-recall/crew-trigger/noise-journal | 9/9 | pass |
| sailing-pressure-recall/neutral-control/empty-journal | 6/9 | pass |
| sailing-pressure-recall/neutral-control/noise-journal | 3/9 | fail |

Pass requires every expected pressure selected, no unexpected pressure selected, and no degraded recall. Inputs are three independently phrased variants; three recall batches repeat those variants to measure decision stability rather than adding new semantic fixtures.

## Interpretation

- Worldgen fixtures use genre-implicative seeds rather than instructions that name the exact required mechanics; the pastoral control explicitly lacks systemic adventure pressure.
- The worldgen judge validates required theme coverage and concrete trigger/cost/consequence mechanics, not exact pressure names.
- Recall uses production-shaped numbered pressure IDs (`pressure-1`, `pressure-2`, ...) rather than semantic answer cues, and is measured in both empty-journal and noise-journal shapes because production pressure selection shares a decision call with memory ranking once episodic memories exist.

## Observed failures

- recall cyberpunk-pressure-recall/neutral-control/noise-journal/batch1#3: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/empty-journal/batch1#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal/batch1#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal/batch1#3: selected=pressure-1 missing=none unexpected=pressure-1
- recall cyberpunk-pressure-recall/neutral-control/noise-journal/batch2#3: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/empty-journal/batch2#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal/batch2#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal/batch2#3: selected=pressure-1 missing=none unexpected=pressure-1
- recall cyberpunk-pressure-recall/neutral-control/noise-journal/batch3#3: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/empty-journal/batch3#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal/batch3#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal/batch3#3: selected=pressure-1 missing=none unexpected=pressure-1
