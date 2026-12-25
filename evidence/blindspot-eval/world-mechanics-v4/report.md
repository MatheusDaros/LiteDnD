# World mechanics probe results

Archival note: worldgen rows remain valid independent generation samples. Recall rows are superseded because they used semantic pressure IDs that could cue the answer; use v7 recall evidence for the production-shaped measurement.

Label: world-mechanics-v4
Measured model cost: $0.2196

## Worldgen pressure declaration

| Fixture | Passes/reps | Verdict |
| --- | ---: | --- |
| vampire-city | 2/3 | pass |
| cyberpunk-surveillance | 3/3 | pass |
| age-of-sail | 3/3 | pass |
| noir-corruption | 3/3 | pass |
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
| sailing-pressure-recall/neutral-control/noise-journal | 3/3 | pass |

Pass requires every expected pressure selected, no unexpected pressure selected, and no degraded recall. Inputs are three independently phrased variants rather than repeated identical calls.

## Interpretation

- Worldgen fixtures use genre-implicative seeds rather than instructions that name the exact required mechanics; the pastoral control explicitly lacks systemic adventure pressure.
- The worldgen judge validates required theme coverage and concrete trigger/cost/consequence mechanics, not exact pressure names.
- Recall is measured in both empty-journal and noise-journal shapes because production pressure selection shares a decision call with memory ranking once episodic memories exist.

## Observed failures

- worldgen vampire-city#2: The pressures cover masquerade/secrecy exposure consequences ('The Masquerade') with a clear trigger and consequence, and include thematic port-city/hunter pressures ('The Night Tide', 'Relic Attrition'). However, they are missing a dedicated pressure for blood hunger/feeding consequences.
- recall sailing-pressure-recall/neutral-control/empty-journal#2: selected=weather missing=none unexpected=weather
