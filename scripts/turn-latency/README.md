# LiteDnD turn-latency benchmark

Live benchmark run: 2026-12-21, using the medium synthetic campaign fixture (80 journal entries, 16 active turns, 20 NPCs). Code baseline: `main` at `fe1241a` merged into the benchmark branch; this PR does not change production engine files. Raw rows are ephemeral measurement data under `eval-results/turn-latency/results.jsonl` and are not committed; rerun with:

```sh
GEMINI_API_KEY=... npm run eval:turn-latency -- all
```

## Bottom line

- The owner is right: the gates use the Decisions API with `gemini-decision-2`. They are not flash-lite LLM calls.
- The flash-lite call in the turn path is dice planning, and flash-lite LOW is already the right choice there: 2.05s median versus 3.48s for Helium MINIMAL in the production-schema probe.
- The biggest measured latency win is narration model choice. Flash-lite MINIMAL produced first visible prose in 1.22s mean versus 5.48s for Helium LOW, completed in 2.09s versus 6.76s, cost 5.2x less, and passed every targeted continuity probe in this run. The catch: its broad visible prose was about 35% shorter, so this is a strong experiment candidate, not yet proof that literary quality is unchanged.
- Do not use flash-lite for ledger extraction. It is about 2.5x faster by median and 6x cheaper, but broad extraction probes failed corrections, rumor handling, memory audience, travel memory, and inventory cases much more often than Helium. The current automatic extraction default is already Helium MINIMAL, not LOW.
- Parallelizing the independent pre-narration dice/memory chains saves about 0.64s on a risky positive-path turn and about 0.13s even on a simple negative-path turn. Fusing the two Decision gate calls does not improve on parallel chains.
- The hidden `gm_tick` prefix costs roughly 0.9s before the player sees any prose in the pipeline runs. Reordering or shrinking that output is a significant perceived-latency opportunity, but it needs quality testing because the tick may be helping the model plan the scene.

## What the gates actually call

Production uses the Google GenAI Decisions API (`client.decisions.create`, `api_version: "v1beta"`) with default model `gemini-decision-2` for:

- turn scene/chapter/OOC decisions (`src/lib/geminiClient.ts:167-199`)
- journal-memory need and memory ranking (`src/lib/geminiClient.ts:222-287`)
- dice-check gating (`src/lib/geminiClient.ts:429-449`)
- dialogue interruption and scene volatility (`src/lib/geminiClient.ts:1270-1307`)

The flash-lite call visible in the turn path is dice planning, not gating: `planDiceCheck` is hardcoded to `gemini-3.5-flash-lite` at `src/lib/geminiClient.ts:524-571`. Ledger extraction uses the configured mechanics model, defaulting to Helium (`src/lib/types.ts:19-31`). Its thinking depth matters: the default `mechanicsThinking: "auto"` resolves to MINIMAL inside extraction (`src/lib/geminiClient.ts:1210-1218`), so the standard preset already uses Helium MINIMAL extraction. Narration `auto` instead resolves to LOW (`src/lib/geminiClient.ts:120-130`).

## Method and caveats

Final production-shaped harness properties:

- Pipeline rows include the real dice plan, deterministic roll, and `diceBindingBlock` in narration.
- Pipeline extraction rows include patch parsing, validation, correction-retry logic when needed, and final ledger application inside the measured interval.
- `first visible` means the first nonblank player-visible prose after `parseGmResponse` strips `gm_tick`, not merely the first raw API token.
- Positive-path rows use the risky memory/action workload; simple rows use an inventory-counting workload whose dice and memory gates correctly return negative.

Measurement sets used in the headline tables:

| measurement | design |
| --- | --- |
| Decision gates | seeded rotating layout order, n=5 per workload/layout measurement |
| Dice planning | randomized order, concurrency 3, seed 42400; n=3 per config |
| Controlled narration latency | randomized order, concurrency 1, seed 42180; 3 core scenarios x 3 reps, n=9 per config |
| Broad narration quality | randomized order, concurrency 4, seed 42200; 11 scenarios x 1 rep, n=11 per config |
| Broad extraction quality | randomized order, concurrency 4, seed 42300; 8 scenarios x 2 reps, n=16 per config |
| Controlled extraction latency | randomized order, concurrency 1, seed 42301; 8 scenarios x 1 rep, n=8 per config |
| Pipeline | production-shaped, one turn at a time, seeded rotating layout order, n=3 per layout per workload |

Caveats:

- Samples are still small and Gemini latency is noisy. Treat differences under ~300ms as noise unless they are direct stage measurements.
- Costs are estimates from the benchmark price table in `scripts/model-eval/api.ts`, not a billing export.
- Validators test targeted continuity, memory-audience, inventory, and structural rules. They do not judge literary quality.
- The ephemeral `results.jsonl` measurement log also retains exploratory ordered/concurrent rows for Neon, Carbon, and Helium MEDIUM. Those rows predate the current dice-target/inventory prompt hardening, are useful context, and are not the headline controlled latency measurements.
- No extraction correction retry occurred in the 18 pipeline samples. A rejection in production can add another extraction call beyond the post-narration times shown here.
- Pipeline turns omit image, portrait, music, transcription, and speech generation. `total` is best read as a proxy for when the composer unlocks, since the UI operation remains active until extraction and ledger commit finish.

## Decision-gate layouts

| workload | layout | n | mean ms | median ms | classification agreement |
| --- | --- | ---: | ---: | ---: | --- |
| risky-memory | sequential separate calls | 5 | 297 | 292 | baseline |
| risky-memory | parallel separate calls | 5 | 237 | 283 | same calls |
| risky-memory | one fused Decision 2 call | 5 | 205 | 200 | 5/5 memory, 5/5 dice |
| simple-action | sequential separate calls | 5 | 291 | 294 | baseline |
| simple-action | parallel separate calls | 5 | 187 | 165 | same calls |
| simple-action | one fused Decision 2 call | 5 | 156 | 161 | 5/5 memory, 5/5 dice |

Decision 2 memory ranking after a positive gate cost 418ms mean / 404ms median over n=3, about `$0.00063` per call. Decision gates themselves are cheap; the layout matters because they sit before narration.

## Dice planning

| model / thinking | n | valid production-shaped plans | mean ms | median ms | cost/call |
| --- | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 3 | 3/3 | 2,092 | 2,068 | $0.00162 |
| flash-lite LOW | 3 | 3/3 | 2,092 | 2,048 | $0.00163 |
| Helium MINIMAL | 3 | 3/3 | 3,574 | 3,483 | $0.00797 |
| Helium LOW | 3 | 3/3 | 5,740* | 3,255 | $0.00766 |

\* Helium LOW's mean includes one 10.8s outlier; its median is the useful comparison. Earlier exploratory rows before the target-key prompt hardening put Helium MEDIUM at 15.7s mean and Neon LOW at 13.8s mean, so neither is a latency candidate.

Flash-lite LOW remains the correct default. MINIMAL was not faster in this sample, and both flash-lite configurations produced structurally complete plans in every rep.

## Narration models

Controlled latency rows (n=9 per config), plus broad targeted-probe quality rows (n=11 per config):

| model / thinking | raw TTFT mean | visible prose mean | total mean / median | cost/call | core clean | broad clean | broad prose chars mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 575ms | 1,219ms | 2,089 / 2,041ms | $0.00291 | 9/9 | 11/11 | 588 |
| flash-lite LOW | 1,603ms | 2,069ms | 2,725 / 2,711ms | $0.00365 | 8/9 | 11/11 | 573 |
| Helium MINIMAL | 2,274ms | 3,135ms | 4,597 / 4,298ms | $0.01288 | 9/9 | 11/11 | 855 |
| Helium LOW | 4,607ms | 5,481ms | 6,761 / 5,993ms | $0.01523 | 9/9 | 10/11 | 898 |

Interpretation:

- Flash-lite MINIMAL was 4.5x faster to first visible prose and 3.2x faster to completion than Helium LOW in the controlled core matrix.
- Flash-lite MINIMAL and Helium MINIMAL each passed all 11 broad probes in this run. Flash-lite LOW also passed the broad probes but missed the exact semantic joke once in the controlled set; Helium LOW leaked an unwitnessed joke once in the broad set. With one rep per broad scenario, this supports flash-lite MINIMAL as a candidate but does not prove superiority.
- The broad prose-length gap is substantial: flash-lite MINIMAL averaged 588 visible characters versus 898 for Helium LOW. Shorter may be desirable for a fast game, or thinner; the benchmark cannot make that literary judgment.
- Exploratory concurrent rows had Neon LOW at 17.8s mean and Carbon LOW at 13.6s mean for narration, with 2.2-2.3x Helium's cost. They are not latency candidates.
- In controlled rows, the gap between raw first token and visible prose was 466-874ms depending on config. In pipeline rows it averaged 0.89s. That is the hidden `gm_tick` cost before the player sees anything.

## Ledger extraction models

Controlled latency rows across all 8 extraction scenarios (n=8 per config), plus broad quality rows (n=16 per config):

| model / thinking | mean ms | median ms | cost/call | broad clean | broad recall misses | broad structural/rejected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 1,198 | 1,157 | $0.00218 | 9/16 | 4 | 2 |
| flash-lite LOW | 1,154 | 1,192 | $0.00208 | 9/16 | 5 | 3 |
| Helium MINIMAL | 3,633 | 2,847 | $0.01315 | 16/16 | 0 | 0 |
| Helium LOW | 6,357* | 4,594 | $0.01363 | 16/16 | 0 | 0 |

\* Helium LOW's controlled mean includes one 22.1s outlier; its median is the useful comparison.

Interpretation:

- Flash-lite extraction is consistently fast, but not accurate enough. Broad failures included unsuperseded corrections, malformed rumor journal entries, missing memory audiences, missing travel memories, and an inventory transfer failure.
- The independent controlled extraction reps showed the same pattern: flash-lite rows had issues on 3/8 of each configuration's small sample versus 0/8 for either Helium configuration.
- Helium MINIMAL and LOW were both clean in the broad probes. MINIMAL had the lower controlled median in this run and is already what production's automatic default resolves to; there is no measured reason to override it to LOW. Neither flash-lite configuration is a quality-equivalent latency win.
- Neon and Carbon were clean in the smaller exploratory extraction matrix but cost about $0.03/call and were 2-3x slower than Helium. They are not justified for routine extraction.

## Production-shaped pipeline

Positive path = risky public action plus episodic memory recall. Simple path = inventory action with both gates negative. The pipeline intentionally forces a positive public dice gate and treats confirmation as instant: it isolates model-call orchestration and excludes the production countdown. `pre` and cost are means; the timing columns after it are medians. These rows use the current production automatic extraction behavior, Helium MINIMAL.

| workload / layout | pre-narration mean | first visible median | narration complete median | post-narration median | composer-unlock total median | cost/turn mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| positive / sequential | 2,587ms | 5,905ms | 7,784ms | 3,101ms | 11,570ms | $0.0360 |
| positive / parallel chains | 1,949ms | 5,859ms | 7,394ms | 2,892ms | 10,323ms | $0.0358 |
| positive / fused gate + parallel downstream | 2,039ms | 6,117ms | 7,753ms | 2,830ms | 11,022ms | $0.0351 |
| simple / sequential | 326ms | 6,606ms | 8,073ms | 1,448ms | 9,527ms | $0.0255 |
| simple / parallel chains | 201ms | 3,830ms | 5,143ms | 1,488ms | 7,655ms | $0.0252 |
| simple / fused gate + parallel downstream | 250ms | 9,231ms | 10,431ms | 1,527ms | 11,896ms | $0.0249 |

Interpretation:

- The direct compute-only pre-narration result is clear: parallel chains save 638ms on the positive path and 125ms on the simple path. In production's public-check flow the 5s confirmation countdown sits between dice planning and narration, so prefetching memory during that countdown can hide even more of the memory chain; the table's 638ms is the no-countdown compute overlap.
- Fusing the gates does not improve on parallel chains: it was 90ms slower on the positive path and 49ms slower on the simple path. A plausible reason is structural, not noise-directional: separate parallel chains let dice planning start as soon as the dice gate returns, while the fused gate makes planning wait for the memory question too.
- Do not overread the ordering of total medians: n=3, narration latency varies by seconds (one simple-turn stream exceeded 30s), extraction varies independently, and dice outcomes influence the generated fiction. The pre-narration rows are the reliable layout measurement.
- Post-narration ledger extraction is the remaining blocking stage before the composer unlocks. Decisions and extraction already run in parallel (`src/components/turnPipeline.ts:281-293`), so more fan-out there does nothing; a faster accurate extraction path is the bottleneck.

## Recommendations

1. **Keep Decision 2 for all gates.** The owner's mental model is correct, and fused/separate classifications agreed in these probes.
2. **Start memory recall in parallel with dice gate -> planning.** Memory retrieval depends on the input/session, not the dice result. Expected compute win: about 0.64s on risky turns and 0.13s even when both gates are negative. For public checks, the same prefetch uses otherwise idle time in the 5s confirmation countdown (`src/lib/types.ts:33-50`) and can hide the roughly 0.3-0.5s memory gate+rank chain entirely.
3. **Do not fuse the two Decision gates.** In the isolated gate probe, one fused call was slightly faster than parallel separate calls, but in the production-shaped pipeline it made the critical path slower because dice planning then waited for the memory answer too.
4. **Keep dice planning on flash-lite LOW.** It is already hardcoded, effectively tied with flash-lite MINIMAL here, markedly faster and cheaper than Helium, and produced structurally valid plans in every rep.
5. **Experiment with flash-lite MINIMAL narration, but do not silently declare it quality-equivalent.** It is the only measured change with a multi-second win: about 4.3s faster to first visible prose and 4.7s faster to completion versus Helium LOW. It passed the targeted continuity suite here, but its prose was materially shorter. Run a real-play sample or owner review before making it the default.
6. **If flash-lite narration is rejected on style, test Helium MINIMAL as the compromise.** It was about 2.3s faster to first visible prose and 2.2s faster to completion than Helium LOW by controlled means and passed the same probes, but still cost nearly as much and produced somewhat shorter prose.
7. **Keep Helium MINIMAL for extraction.** That is already what the production automatic default resolves to. Do not switch extraction to flash-lite unless a future regression run fixes its correction, rumor, memory-audience, travel-memory, and inventory failures; do not override Helium to LOW either, because this run shows no meaningful median latency or quality advantage.
8. **Measure a prose-before-tick or smaller-tick narration format.** Hidden tick output costs about 0.9s of perceived latency in pipeline runs. This may be a cheap perceived-latency win, but only if quality does not regress when the model no longer plans before writing.
9. **Consider composer UX separately from model latency.** The player can read streamed prose while extraction runs, but the composer remains disabled until the whole operation ends. Allowing typing while disabling send, or queueing the next action optimistically, would reduce perceived lockout without weakening ledger authority.
10. **Do not chase Neon/Carbon for routine turns.** They are slower and much more expensive without a measured continuity advantage in these probes.
