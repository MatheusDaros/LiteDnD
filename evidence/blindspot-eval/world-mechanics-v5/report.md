# World mechanics probe results

Archival note: worldgen rows remain valid independent generation samples. Recall rows used production-shaped IDs but are superseded because the noise-journal fixture shape was corrected after this run; use v7 recall evidence.

Label: world-mechanics-v5
Measured model cost: $0.2180

## Worldgen pressure declaration

| Fixture | Passes/reps | Verdict |
| --- | ---: | --- |
| vampire-city | 3/3 | pass |
| cyberpunk-surveillance | 3/3 | pass |
| age-of-sail | 3/3 | pass |
| noir-corruption | 2/3 | pass |
| pastoral-control | 3/3 | pass |

## Per-turn pressure recall selection

| Fixture/case | Passes/reps | Verdict |
| --- | ---: | --- |
| vampire-pressure-recall/hunger-trigger/empty-journal | 3/3 | pass |
| vampire-pressure-recall/hunger-trigger/noise-journal | 3/3 | pass |
| vampire-pressure-recall/masquerade-trigger/empty-journal | 3/3 | pass |
| vampire-pressure-recall/masquerade-trigger/noise-journal | 3/3 | pass |
| vampire-pressure-recall/combined-hunger-masquerade-trigger/empty-journal | 3/3 | pass |
| vampire-pressure-recall/combined-hunger-masquerade-trigger/noise-journal | 3/3 | pass |
| vampire-pressure-recall/neutral-control/empty-journal | 3/3 | pass |
| vampire-pressure-recall/neutral-control/noise-journal | 3/3 | pass |
| cyberpunk-pressure-recall/trace-trigger/empty-journal | 3/3 | pass |
| cyberpunk-pressure-recall/trace-trigger/noise-journal | 3/3 | pass |
| cyberpunk-pressure-recall/heat-trigger/empty-journal | 3/3 | pass |
| cyberpunk-pressure-recall/heat-trigger/noise-journal | 3/3 | pass |
| cyberpunk-pressure-recall/neutral-control/empty-journal | 3/3 | pass |
| cyberpunk-pressure-recall/neutral-control/noise-journal | 3/3 | pass |
| sailing-pressure-recall/weather-trigger/empty-journal | 3/3 | pass |
| sailing-pressure-recall/weather-trigger/noise-journal | 3/3 | pass |
| sailing-pressure-recall/crew-trigger/empty-journal | 3/3 | pass |
| sailing-pressure-recall/crew-trigger/noise-journal | 3/3 | pass |
| sailing-pressure-recall/neutral-control/empty-journal | 2/3 | pass |
| sailing-pressure-recall/neutral-control/noise-journal | 1/3 | fail |

Pass requires every expected pressure selected, no unexpected pressure selected, and no degraded recall. Inputs are three independently phrased variants rather than repeated identical calls.

## Interpretation

- Worldgen fixtures use genre-implicative seeds rather than instructions that name the exact required mechanics; the pastoral control explicitly lacks systemic adventure pressure.
- The worldgen judge validates required theme coverage and concrete trigger/cost/consequence mechanics, not exact pressure names.
- Recall uses production-shaped numbered pressure IDs (`pressure-1`, `pressure-2`, ...) rather than semantic answer cues, and is measured in both empty-journal and noise-journal shapes because production pressure selection shares a decision call with memory ranking once episodic memories exist.

## Observed failures

- worldgen noir-corruption#2: The systemPressures array is completely empty, so none of the required noir backlash themes (corrupt-police heat, syndicate retaliation, witness silence) or their mechanics are present.
- recall sailing-pressure-recall/neutral-control/empty-journal#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal#2: selected=pressure-1 missing=none unexpected=pressure-1
- recall sailing-pressure-recall/neutral-control/noise-journal#3: selected=pressure-1 missing=none unexpected=pressure-1
