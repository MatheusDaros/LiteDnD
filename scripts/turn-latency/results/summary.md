# LiteDnD turn-latency benchmark

Live benchmark run: 2026-12-21, using the medium synthetic campaign fixture (80 journal entries, 16 active turns, 20 NPCs). Raw rows are in `results.jsonl`; rerun with:

```sh
GEMINI_API_KEY=... node_modules/.bin/tsx scripts/turn-latency/run.ts all
```

## What the gates actually call

The owner is right: the gates are not flash-lite LLM calls. Production uses the Google GenAI Decisions API (`client.decisions.create`, `api_version: "v1beta"`) with default model `gemini-decision-2` for:

- turn scene/chapter/OOC decisions (`src/lib/geminiClient.ts:155-191`)
- journal-memory need and memory ranking (`src/lib/geminiClient.ts:201-257`)
- dice-check gating (`src/lib/geminiClient.ts:369-393`)
- dialogue interruption and scene volatility (`src/lib/geminiClient.ts:1162-1203`)

The flash-lite call visible in the turn path is dice planning, not gating: `planDiceCheck` is hardcoded to `gemini-3.5-flash-lite` at `src/lib/geminiClient.ts:401-426`. Ledger extraction still uses the configured mechanics model, defaulting to Helium (`src/lib/types.ts:19-31`).

## Method and caveats

- Narration quality probes: 3 continuity scenarios × 2 repetitions per model/thinking level, with required memories supplied directly so the test isolates narration behavior.
- Extraction probes: 3 ledger scenarios × 2 repetitions for the full matrix; flash-lite MINIMAL and Helium LOW were extended to 6 repetitions because they are the plausible latency/quality candidates.
- Pipeline probes force the positive path: dice plan and memory ranking are measured even when a gate samples below threshold, so this is the expensive path rather than the average path.
- Matrix jobs ran with bounded concurrency, and Gemini latency varied sharply between repetitions. Treat exact milliseconds as comparative, not contractual. The pre-narration fan-out comparison is more reliable because its stages are stable and measured inside each run.
- The quality validators are targeted continuity/state checks, not a literary-quality judgment. “No issues” means no detected continuity, knowledge-gate, inventory, or structural failure in these probes.

## Decision-gate layouts

| layout | n | mean ms | median ms | classification agreement |
| --- | ---: | ---: | ---: | ---: |
| sequential separate calls | 10 | 385 | 387 | baseline |
| parallel separate calls | 10 | 204 | 190 | same calls |
| one fused Decision 2 call | 10 | 198 | 174 | 10/10 memory and dice classifications agreed |

Fusing the dice-gate and memory-gate questions into one Decisions API call also reduced input usage by about 18.7% (1,709 → 1,389 average input tokens) by not sending the shared context twice. Once the two gates are parallel, though, fusing is only a small additional latency win; the gates are simply not the bottleneck.

## Stage measurements

| stage / config | n | valid or clean | mean ms | median ms | cost/call |
| --- | ---: | ---: | ---: | ---: | ---: |
| Decision 2 memory ranking | 3 | — | 286 | 225 | $0.00063 |
| dice plan · flash-lite MINIMAL | 3 | 100% valid | 2,054 | 2,044 | $0.00158 |
| dice plan · flash-lite LOW | 3 | 100% valid | 1,768 | 1,707 | $0.00149 |
| dice plan · Helium MINIMAL | 3 | 100% valid | 2,980 | 2,944 | $0.00723 |
| dice plan · Helium LOW | 3 | 100% valid | 3,446 | 2,782 | $0.00743 |
| dice plan · Helium MEDIUM | 3 | 100% valid | 7,668 | 7,282 | $0.01683 |
| dice plan · Neon LOW | 3 | 100% valid | 12,706 | 12,033 | $0.02695 |

Dice planning is already on the right model. Flash-lite LOW was the fastest valid planner in this run; Helium roughly doubles planning latency and Neon is not viable for an interactive pre-turn step.

## Narration models

| config | n | any issue | hallucination | recall miss | structural | TTFT mean ms | total mean ms | cost/call |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 6 | 17% | 0% | 17% | 0% | 752 | 2,148 | $0.00285 |
| flash-lite LOW | 6 | 17% | 0% | 17% | 0% | 1,210 | 2,469 | $0.00336 |
| Helium MINIMAL | 6 | 0% | 0% | 0% | 0% | 1,595 | 3,216 | $0.01282 |
| Helium LOW | 6 | 0% | 0% | 0% | 0% | 1,898 | 3,964 | $0.01487 |
| Helium MEDIUM | 6 | 33% | 33% | 0% | 0% | 4,641 | 7,581 | $0.02151 |
| Neon LOW | 6 | 0% | 0% | 0% | 0% | 5,708 | 10,156 | $0.03173 |
| Carbon LOW | 6 | 0% | 0% | 0% | 0% | 3,028 | 12,228 | $0.03612 |

Interpretation:

- Helium LOW remains the safest standard default: clean on these probes, materially faster than the frontier models, and the current catalog already positions it as the quality/latency balance.
- Helium MINIMAL is the one plausible free speedup: about 16% faster TTFT and 19% faster total narration here, with no detected failures. The sample is too small to declare it quality-equivalent; run the broader replay suite before switching.
- Do not raise Helium narration thinking to MEDIUM. It was slower and produced both observed unwitnessed-password leaks. That may be sample noise, but there is no latency or quality evidence favoring it.
- Neon and Carbon produced no measured continuity gain while costing 2.1-2.4× more and taking 2.6-3.1× as long as Helium LOW. They belong in an explicit quality preset, not the latency-sensitive default.
- Flash-lite is fast and cheap, but both thinking levels missed the semantic spoon-joke recall once in six trials. That is exactly the kind of continuity degradation LiteDnD is trying to eliminate, so it is not quality-equivalent for the standard preset.

## Ledger extraction models

| config | n | any issue | hallucination | recall miss | structural/rejected | mean ms | median ms | cost/call |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| flash-lite MINIMAL | 18 | 11% | 6% | 6% | 6% | 1,102 | 1,136 | $0.00199 |
| flash-lite LOW | 6 | 33% | 17% | 17% | 17% | 1,299 | 1,237 | $0.00202 |
| Helium MINIMAL | 6 | 0% | 0% | 0% | 0% | 2,360 | 1,916 | $0.01188 |
| Helium LOW | 18 | 6% | 0% | 6% | 6% | 2,750 | 2,453 | $0.01227 |
| Helium MEDIUM | 6 | 0% | 0% | 0% | 0% | 3,631 | 3,850 | $0.01640 |
| Neon LOW | 6 | 0% | 0% | 0% | 0% | 7,757 | 8,281 | $0.03142 |
| Carbon LOW | 6 | 0% | 0% | 0% | 0% | 4,797 | 4,619 | $0.03004 |

Interpretation:

- Flash-lite extraction is approximately half the latency and one sixth the cost of Helium, but it is not yet a quality-equivalent replacement: failures included inventing durable memory for an atmosphere-only turn and a rejected inventory transfer.
- Helium LOW also had one rejected/missing-secret result in the extended sample. Production's correction retry may repair some rejection-driven cases, but that retry adds latency; this benchmark measured the first extraction pass only.
- Helium MINIMAL was clean in the small six-trial sample and slightly faster than LOW at median latency. Like narration MINIMAL, it deserves a broader replay rather than an immediate switch.
- Neon is particularly poor value here: slowest extraction by a wide margin. Carbon is better than Neon but still about twice Helium's median latency.

## End-to-end positive-path pipeline

The current production order is effectively:

1. dice gate → dice plan (`prepareDiceForTurn`)
2. memory gate → memory rank (`runTurn`)
3. streaming narration
4. turn decisions and ledger extraction already in parallel (`Promise.all` at `src/components/turnPipeline.ts:272-284`)

Measured forced-positive pre-narration latency:

| pre-narration layout | n | mean ms | saving vs current |
| --- | ---: | ---: | ---: |
| current sequential chains | 3 | 2,290 | — |
| dice and memory chains in parallel | 3 | 2,010 | 280 ms / 12% |
| fused gate, then parallel downstream work | 3 | 1,949 | 341 ms / 15% |

The saving is real but bounded because dice planning alone is ~1.8s and remains the critical path. In the same pipeline runs, non-outlier full committed-turn times were roughly 9.0-13.6s with Helium LOW; comparing full totals across layouts is not meaningful because one Gemini TTFT outlier was 17.4s. Post-narration time was dominated almost entirely by ledger extraction; the Decision 2 scene/chapter call was only ~100-200ms.

## Recommendations

1. **Keep Decision 2 for all gates.** It is fast, zero-output-token, and already the production default. Do not replace these gates with flash-lite generation.
2. **Keep dice planning on flash-lite LOW.** It is the fastest valid measured planner by a wide margin. The flash-lite call the owner noticed is intentional and isolated to planning.
3. **Parallelize the independent pre-narration chains.** Dice gate→plan and memory gate→rank do not depend on each other. This is a no-quality-change win of about 0.3s on the expensive path.
4. **Fuse the dice and memory gate questions into one Decision 2 call if touching that code anyway.** It agreed with separate calls in this probe and reduces duplicate input tokens, but the incremental latency gain after parallelization is small.
5. **Prefetch memory recall while the player is in the dice-confirmation countdown.** Memory recall depends on the input/session, not on the dice result. This can hide nearly all of the ~0.4-0.5s memory chain instead of merely overlapping it with dice planning, and it is the best perceived-latency win for normal public checks.
6. **Keep Helium LOW as the narration default for now.** Test Helium MINIMAL across the broader replay corpus before considering it; do not use MEDIUM, Neon, or Carbon as the latency-sensitive default.
7. **Keep Helium LOW for extraction until flash-lite extraction passes the full regression suite.** Flash-lite is tempting (~1.1s vs ~2.5s median), but the observed semantic/inventory failures are exactly the expensive kind.
8. **Do not chase more post-narration fan-out.** Turn decisions and extraction already run concurrently. The next post-turn win must come from a faster accurate extraction model, a smaller extraction prompt/schema, or carefully starting extraction once the prose portion is complete rather than waiting for trailing possible vectors.
9. **Dialogue mode has a smaller free win.** `runDialogueExchange` currently performs memory recall and interruption assessment sequentially (`src/components/turnPipeline.ts:365-372`); they are independent and can overlap, but the expected saving is only the ~100-200ms interruption gate because memory recall dominates that path.

No engine files were changed. The only new code is the isolated benchmark harness and its raw results.
