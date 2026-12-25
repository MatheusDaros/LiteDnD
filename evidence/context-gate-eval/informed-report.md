# Informed context-gate measurement

## Verdict

**Close score-based confident gating as measured; treat cache eviction as economically unproven rather than adopt it.** Giving the gate real compressed state improves over a truly blind manifest-only gate, and the richest informed variant raises correlation further, but unsafe low scores do not collapse: across three independent rich batches the first-call unsafe-drop rate was 7.9%, 13.2%, and 15.8% (mean 12.3%), statistically the same range as the original 13.2%. The corrected cache simulation is more forgiving because a high same-turn score reloads an evicted block before use; in that limited 8-turn sequence, rich two-low-turn eviction produced 0/15 load-bearing misses in all three batches, but avoided only 759-3,097 tokens, so the measured benefit is too small and too narrow to justify the machinery.

Volatility ordering remains the safer cache optimization because it drops nothing. It is small but nonzero: stable-first ordering of the rich gate input raised theoretical byte-prefix cache eligibility from 38 to 5,793 estimated tokens across the 7 adjacent coastal transitions. That is an upper-bound input saving of `$0.001295` across the sequence (about `$0.000162`/turn), not a measured provider cache hit.

## Important baseline correction

The preserved original probe was **not truly blind**. `scripts/context-gate-eval/run.ts` already passed `buildDicePlanningContext` and committed dice into the decision call. A true manifest-only ablation is substantially worse than that original baseline. The original preserved Pearson was 0.657, not 0.59; a fresh same-harness planner-state rerun scored 0.608, illustrating run-to-run variance.

## Ground-truth comparison

Same 20 preserved turns, same judge scores from `context-gate-v1`, 3 independent scoring repetitions per turn inside each batch. “First” is the production-shape single call; “median” is the per-block median of the 3 repetitions.

| Gate input | Pearson first | Unsafe drops first | Pearson median | Unsafe drops median | Decision input tokens/call | Decision cost/turn |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blind manifest + player input | 0.485 | 28.9% | 0.499 | 28.9% | 403 | $0.000311 |
| Planner compressed state rerun | 0.608 | 18.4% | 0.600 | 15.8% | 2,174 | $0.000877 |
| Planner + roster/journal candidates | 0.637 | 15.8% | 0.605 | 18.4% | 4,024 | $0.001441 |
| Rich informed, batch 1 | 0.732 | 7.9% | 0.718 | 10.5% | 4,214 | $0.001493 |
| Rich informed, batch 2 | 0.714 | 13.2% | 0.709 | 13.2% | 4,214 | $0.001523 |
| Rich informed, batch 3 | 0.699 | 15.8% | 0.705 | 13.2% | 4,214 | $0.001533 |
| Preserved original baseline | 0.657 | 13.2% | n/a | n/a | n/a | $0.000924 |

Rich informed means planner compressed state plus compact canonical ledger/character roster, journal candidates, world-pressure candidates, committed dice, and full compressed chapter summaries. Full chapter summaries were necessary because the two clearest compressed-chapter false drops were impossible to diagnose from manifest metadata alone; even with full summaries, compressed chapters still scored unsafe low in later batches.

## Cost economics

The informed gate consumes more tokens than it removes from narration input; it can only be a cost trade because `gemini-3.5-flash-lite` input is cheaper than narration-model input, not because it reduces total tokens.

Across the three rich batches:

- Narration blocks score-0/1 dropped: mean about 1,370 estimated tokens/turn.
- Gross narration-input saving at helium input price: mean about `$0.00206`/turn.
- Production-shape decision overhead: mean about `$0.00152`/turn.
- Net before latency/complexity: mean about `$0.00054`/turn.
- Additional theoretical stable-prefix cache saving for the gate input: at most about `$0.00016`/turn on the adjacent coastal sequence.

That is a marginal single-digit percentage of estimated narration input cost, before latency and before any reduction in the value of dropping already-cached narration tokens. Combined with the persistent unsafe-drop rate, it is not worth hard or confident gating.

## Cache recycling / eviction measurement

Two measurements used the 8-turn adjacent coastal sequence.

### Next-turn eviction signal

A block scored 0-1 on the current turn is dangerous eviction evidence if the same block becomes judge-load-bearing (score 2-3) on the next turn:

| Scores | Low now → load-bearing next |
| --- | ---: |
| Blind | 5/12 (41.7%) |
| Planner compressed | 4/12 (33.3%) |
| Planner + roster/journal candidates | 4/12 (33.3%) |
| Rich informed batch 1 | 2/12 (16.7%) |
| Rich informed batch 2 | 3/12 (25.0%) |
| Rich informed batch 3 | 4/12 (33.3%) |

### Stateful two-low-turn eviction simulation

Policy: a cached block is evicted only after two consecutive low-scoring turns. Because this is a pre-narration decision, a later high score reloads the evicted block before that turn uses it; a reload turn is available, not a cache miss. This is a type-level simulation, not a provider-cache test.

| Scores | Load-bearing block-turns missed while evicted | Avoided tokens over sequence |
| --- | ---: | ---: |
| Preserved original | 2/15 (13.3%) | 5,885 |
| Rich informed batch 1 | 0/15 (0.0%) | 759 |
| Rich informed batch 2 | 0/15 (0.0%) | 829 |
| Rich informed batch 3 | 0/15 (0.0%) | 3,097 |

The rich two-low policy was safe in this small sequence, but the corrected reload accounting also removes most of the supposed savings: 759-3,097 avoided tokens over 8 turns is only about 95-387 tokens/turn before cache/reload overhead. Immediate eviction remained unsafe in one of three rich batches (2/15 misses). Within-batch scoring stability also limits confidence: rich exact-all-3 scoring agreement was 72.8%, mean score range 0.278. The evidence does not justify cache eviction machinery; stable-first ordering is the proportional cache optimization.

## Byte-prefix cache ordering for the gate input

The naturally serialized gate payload begins with the player input, so adjacent-turn cache prefix reuse is essentially zero. Reordering stable state first (world, character setup, player mechanics, compressed chapters, ledger/roster, journal candidates) before volatile scene/transcript/dice/input produced:

| Transition | Current prefix est. tokens | Stable-first prefix est. tokens |
| --- | ---: | ---: |
| coastal-market-1→2 | 6 | 603 |
| coastal-market-2→3 | 6 | 492 |
| coastal-market-3→4 | 6 | 266 |
| coastal-market-4→5 | 4 | 1,072 |
| coastal-market-5→6 | 4 | 1,096 |
| coastal-market-6→7 | 6 | 1,117 |
| coastal-market-7→8 | 6 | 1,147 |
| **Total** | **38** | **5,793** |

At cached input roughly 4× cheaper, the incremental theoretical saving is `$0.001294875` across the 7 transitions. This is byte-prefix eligibility only; it does not prove Gemini implicit-cache hits or account for cache minimums/eviction.

## Fixture limitation

The preserved 20-turn fixture predates structured world mechanics, so `worldPressures` is wired into the new decision input but empty in this ground truth. This measurement validates the current-main input shape mechanically, but does not measure pressure-selection behavior.

## Artifacts and cost

- `blind-main-v1`: `$0.0186821`
- `planner-main-v1`: `$0.0526393`
- `informed-main-v1`: `$0.0864448`
- `rich-informed-main-v1`: `$0.0895793`
- `rich-informed-main-v2`: `$0.0913518`
- `rich-informed-main-v3`: `$0.0919518`
- Superseded first informed batch: `$0.0859528`
- Total informed-gate measurement spend: `$0.5283026`

Directories: `evidence/context-gate-eval/{blind-main-v1,planner-main-v1,informed-main-v1,rich-informed-main-v1,rich-informed-main-v2,rich-informed-main-v3,gate-cache-order-rich}`.
