# LiteDnD turn-latency benchmark

Live benchmark run: 2026-12-21, using the medium synthetic campaign fixture (80 journal entries, 16 active turns, 20 NPCs). Raw rows are ephemeral measurement data under `eval-results/turn-latency/results.jsonl` and are not committed; rerun with:

```sh
GEMINI_API_KEY=... npm run eval:turn-latency -- all
```

## Bottom line

- The owner is right: the gates use the Decisions API with `gemini-decision-2`. They are not flash-lite LLM calls.
- The flash-lite call in the turn path is dice planning, and flash-lite LOW is already the right choice there: 1.76s mean versus 4.60s for Helium LOW and 13.77s for Neon LOW in this probe.
- The biggest measured latency win is narration model choice. Flash-lite MINIMAL produced first visible prose in 1.18s mean versus 4.27s for Helium LOW, completed in 1.96s versus 5.59s, cost 5.2x less, and passed every targeted continuity probe in this run. The catch: its visible prose was about 35% shorter, so this is a strong experiment candidate, not yet proof that literary quality is unchanged.
- Do not use flash-lite for ledger extraction. It is about 2.2x faster and 6x cheaper, but broad extraction probes failed corrections, rumor handling, memory audience, and inventory cases much more often than Helium. The current automatic extraction default is already Helium MINIMAL, not LOW.
- Parallelizing the independent pre-narration dice/memory chains saves about 0.49s on a risky positive-path turn and about 0.17s even on a simple negative-path turn. Fusing the two Decision gate calls adds little once those chains are parallel.
- The hidden `gm_tick` prefix costs roughly 0.7-1.0s before the player sees any prose in the pipeline runs. Reordering or shrinking that output is a significant perceived-latency opportunity, but it needs quality testing because the tick may be helping the model plan the scene.

## What the gates actually call

Production uses the Google GenAI Decisions API (`client.decisions.create`, `api_version: "v1beta"`) with default model `gemini-decision-2` for:

- turn scene/chapter/OOC decisions (`src/lib/geminiClient.ts:155-191`)
- journal-memory need and memory ranking (`src/lib/geminiClient.ts:201-257`)
- dice-check gating (`src/lib/geminiClient.ts:397-421`)
- dialogue interruption and scene volatility (`src/lib/geminiClient.ts:1166-1207`)

The flash-lite call visible in the turn path is dice planning, not gating: `planDiceCheck` is hardcoded to `gemini-3.5-flash-lite` at `src/lib/geminiClient.ts:423-468`. Ledger extraction uses the configured mechanics model, defaulting to Helium (`src/lib/types.ts:19-31`). Its thinking depth matters: the default `mechanicsThinking: "auto"` resolves to MINIMAL inside extraction (`src/lib/geminiClient.ts:1106-1114`), so the standard preset already uses Helium MINIMAL extraction. Narration `auto` instead resolves to LOW.

## Method and caveats

Final production-shaped harness properties:

- Pipeline rows include the real dice plan, deterministic roll, and `diceBindingBlock` in narration.
- Pipeline extraction rows include patch parsing, validation, correction-retry logic when needed, and final ledger application inside the measured interval.
- `first visible` means the first nonblank player-visible prose after `parseGmResponse` strips `gm_tick`, not merely the first raw API token.
- Positive-path rows use the risky memory/action workload; simple rows use an inventory-counting workload whose dice and memory gates correctly return negative.

Measurement sets used in the headline tables:

| measurement | design |
| --- | --- |
| Controlled narration latency | randomized order, concurrency 1, seed 42180; 3 core scenarios x 3 reps, n=9 per config |
| Broad narration quality | randomized order, concurrency 4, seed 42200; 11 scenarios x 1 rep, n=11 per config |
| Broad extraction quality | randomized order, concurrency 4, seed 42300; 8 scenarios x 2 reps, n=16 per config |
| Controlled extraction latency | randomized order, concurrency 1, seed 42301; 8 scenarios x 1 rep, n=8 per config |
| Pipeline | production-shaped, one turn at a time, n=3 per layout per workload |

Caveats:

- Samples are still small and Gemini latency is noisy. Treat differences under ~300ms as noise unless they are direct stage measurements.
- Validators test targeted continuity, memory-audience, inventory, and structural rules. They do not judge literary quality.
- The ephemeral `results.jsonl` measurement log also retains exploratory ordered/concurrent rows for Neon, Carbon, and Helium MEDIUM. Those rows are useful context but are not the headline controlled latency measurements.
- No extraction correction retry occurred in the 18 pipeline samples. A rejection in production can add another extraction call beyond the post-narration times shown here.
- Pipeline turns omit image, portrait, music, transcription, and speech generation. `total` is best read as a proxy for when the composer unlocks, since the UI operation remains active until extraction and ledger commit finish.

## Decision-gate layouts

| workload | layout | n | mean ms | median ms | classification agreement |
| --- | --- | ---: | ---: | ---: | --- |
| risky-memory | sequential separate calls | 5 | 375 | 384 | baseline |
| risky-memory | parallel separate calls | 5 | 201 | 191 | same calls |
| risky-memory | one fused Decision 2 call | 5 | 214 | 189 | 5/5 memory, 5/5 dice |
| simple-action | sequential separate calls | 5 | 396 | 430 | baseline |
| simple-action | parallel separate calls | 5 | 207 | 180 | same calls |
| simple-action | one fused Decision 2 call | 5 | 183 | 166 | 5/5 memory, 5/5 dice |

Decision 2 memory ranking after a positive gate cost 286ms mean / 225ms median over n=3, about `$0.00063` per call. Decision gates themselves are cheap; the layout matters because they sit before narration.

## Dice planning

| model / thinking | n | valid production-shaped plans | mean ms | median ms | cost/call |
| --- | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 3 | 3/3 | 1,947 | 1,950 | $0.00156 |
| flash-lite LOW | 3 | 3/3 | 1,760 | 1,747 | $0.00147 |
| Helium MINIMAL | 3 | 3/3 | 4,353 | 4,496 | $0.00751 |
| Helium LOW | 3 | 3/3 | 4,597 | 4,564 | $0.00762 |
| Helium MEDIUM | 3 | 3/3 | 15,692 | 15,702 | $0.01480 |
| Neon LOW | 3 | 3/3 | 13,770 | 13,891 | $0.02671 |

Flash-lite LOW remains the correct default. MINIMAL was not faster in this sample, and both flash-lite configurations produced structurally complete plans in every rep.

## Narration models

Controlled latency rows (n=9 per config), plus broad targeted-probe quality rows (n=11 per config):

| model / thinking | raw TTFT mean | visible prose mean | total mean / median | cost/call | core clean | broad clean | broad prose chars mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 559ms | 1,183ms | 1,958 / 1,992ms | $0.00289 | 9/9 | 11/11 | 593 |
| flash-lite LOW | 1,650ms | 2,161ms | 2,960 / 3,359ms | $0.00372 | 9/9 | 10/11 | 549 |
| Helium MINIMAL | 2,212ms | 2,896ms | 4,186 / 3,758ms | $0.01264 | 9/9 | 11/11 | 764 |
| Helium LOW | 3,435ms | 4,270ms | 5,585 / 4,867ms | $0.01512 | 9/9 | 10/11 | 914 |

Interpretation:

- Flash-lite MINIMAL was 3.6x faster to first visible prose and 2.9x faster to completion than Helium LOW in the controlled core matrix.
- Flash-lite MINIMAL and Helium MINIMAL each passed all 11 broad probes in this run. Flash-lite LOW missed the exact semantic joke once; Helium LOW leaked an unwitnessed joke once. With one rep per broad scenario, this supports flash-lite MINIMAL as a candidate but does not prove superiority.
- The broad prose-length gap is substantial: flash-lite MINIMAL averaged 593 visible characters versus 914 for Helium LOW. Shorter may be desirable for a fast game, or thinner; the benchmark cannot make that literary judgment.
- Exploratory concurrent rows had Neon LOW at 17.8s mean and Carbon LOW at 13.6s mean for narration, with 2.2-2.3x Helium's cost. They are not latency candidates.
- In controlled rows, the gap between raw first token and visible prose was 511-835ms depending on config. In pipeline rows it was roughly 0.7-1.0s. That is the hidden `gm_tick` cost before the player sees anything.

## Ledger extraction models

Controlled latency rows across all 8 extraction scenarios (n=8 per config), plus broad quality rows (n=16 per config):

| model / thinking | mean ms | median ms | cost/call | broad clean | broad recall misses | broad structural/rejected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 1,206 | 1,157 | $0.00224 | 9/16 | 5 | 3 |
| flash-lite LOW | 1,212 | 1,169 | $0.00219 | 10/16 | 4 | 2 |
| Helium MINIMAL | 4,877* | 2,483 | $0.01294 | 15/16 | 1 | 0 |
| Helium LOW | 2,564 | 2,558 | $0.01366 | 14/16 | 1 | 1 |

\* Helium MINIMAL's controlled mean includes one 22.2s outlier; its median is the useful comparison.

Interpretation:

- Flash-lite extraction is consistently fast, but not accurate enough. Broad failures included unsuperseded corrections, malformed rumor journal entries, missing memory audiences, missing travel memories, and an inventory transfer failure.
- The independent controlled extraction reps showed the same pattern even more sharply: flash-lite rows had issues on 50-75% of that small sample versus 0-13% for Helium rows.
- Helium MINIMAL and LOW have essentially the same median extraction latency. MINIMAL was slightly cleaner in this small sample and is already what production's automatic default resolves to; there is no measured reason to override it to LOW. Neither flash-lite configuration is a quality-equivalent latency win.
- Neon and Carbon were clean in the smaller exploratory extraction matrix but cost about $0.03/call and were 2-3x slower than Helium. They are not justified for routine extraction.

## Production-shaped pipeline

Positive path = risky action plus episodic memory recall. Simple path = inventory action with both gates negative. `first visible` and `unlock` are medians; `pre` is mean because it is the direct stage being compared. These rows used Helium LOW extraction before the harness audit identified MINIMAL as the production automatic default; pre-narration and first-visible measurements are unaffected, and the controlled extraction medians differ by only 75ms, so the unlock scale remains representative. New pipeline runs now default to Helium MINIMAL extraction.

| workload / layout | pre-narration mean | first visible median | narration complete median | post-narration median | composer-unlock total median | cost/turn mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| positive / sequential | 2,458ms | 6,155ms | 8,351ms | 2,846ms | 11,005ms | $0.0377 |
| positive / parallel chains | 1,964ms | 5,376ms | 7,086ms | 4,617ms | 11,604ms | $0.0387 |
| positive / fused gate + parallel downstream | 1,876ms | 5,918ms | 7,702ms | 3,329ms | 11,025ms | $0.0370 |
| simple / sequential | 321ms | 5,054ms | 6,213ms | 2,182ms | 8,396ms | $0.0257 |
| simple / parallel chains | 151ms | 4,422ms | 5,651ms | 2,161ms | 6,976ms | $0.0264 |
| simple / fused gate + parallel downstream | 159ms | 3,284ms | 4,392ms | 1,773ms | 6,257ms | $0.0254 |

Interpretation:

- The direct pre-narration result is clear: parallel chains save 494ms on the positive path and 170ms on the simple path.
- Fusing the gates adds only an 88ms further pre-narration improvement on the positive path and no consistent improvement on the simple path. It is not the first optimization to make.
- Do not overread the ordering of total medians: n=3, narration latency varies by seconds, extraction varies independently, and dice outcomes influence the generated fiction. The pre-narration rows are the reliable layout measurement.
- Post-narration ledger extraction is the remaining blocking stage before the composer unlocks. Decisions and extraction already run in parallel (`src/components/turnPipeline.ts:272-284`), so more fan-out there does nothing; a faster accurate extraction path is the bottleneck.

## Recommendations

1. **Keep Decision 2 for all gates.** The owner's mental model is correct, and fused/separate classifications agreed in these probes.
2. **Parallelize the independent pre-narration chains.** Run dice gate -> dice planning and memory gate -> memory ranking as independent chains. Expected direct win: about 0.5s on risky turns and 0.17s even when both gates are negative.
3. **Prefetch memory recall during dice confirmation.** Default confirmation is a 5s countdown (`src/lib/types.ts:33-50`). Memory retrieval depends on the input/session, not the dice result, so the roughly 0.3-0.5s memory gate+rank chain can be hidden entirely while the player confirms.
4. **Keep dice planning on flash-lite LOW.** It is already hardcoded, fastest, cheapest, and produced valid plans in this probe.
5. **Experiment with flash-lite MINIMAL narration, but do not silently declare it quality-equivalent.** It is the only measured change with a multi-second win: about 3.1s faster to first visible prose and 3.6s faster to completion versus Helium LOW. It passed the targeted continuity suite here, but its prose was materially shorter. Run a real-play sample or owner review before making it the default.
6. **If flash-lite narration is rejected on style, test Helium MINIMAL as the compromise.** It was about 1.4s faster than Helium LOW by mean completion and passed the same probes, but still cost nearly as much and produced somewhat shorter prose.
7. **Keep Helium MINIMAL for extraction.** That is already what the production automatic default resolves to. Do not switch extraction to flash-lite unless a future regression run fixes its correction, rumor, memory-audience, and inventory failures; do not override Helium to LOW either, because this run shows no meaningful median latency or quality advantage.
8. **Measure a prose-before-tick or smaller-tick narration format.** Hidden tick output costs about 0.7-1.0s of perceived latency in pipeline runs. This may be a cheap perceived-latency win, but only if quality does not regress when the model no longer plans before writing.
9. **Consider composer UX separately from model latency.** The player can read streamed prose while extraction runs, but the composer remains disabled until the whole operation ends. Allowing typing while disabling send, or queueing the next action optimistically, would reduce perceived lockout without weakening ledger authority.
10. **Do not chase Neon/Carbon for routine turns.** They are slower and much more expensive without a measured continuity advantage in these probes.
