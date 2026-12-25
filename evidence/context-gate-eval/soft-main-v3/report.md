# Soft context-gating measurement

Label: soft-main-v3

Fixture: `evidence/context-gate-eval/context-turns-v1.json` (20 varied turns for digest savings; 7 adjacent coastal-market transitions for cache ordering). Token figures are the established chars/4 estimates, not provider tokenization.

Measured judge cost: $0.078256. Deterministic extraction/reordering cost: $0.

## Verdict

**Digest substitution remains unsafe as a dropping gate.** Judged against the complete soft-gated context, including committed dice outcomes and player input, the five adversarial prior-unsafe turns split as: 1/5 digest-sufficient, 4/5 with some detail loss, 3/5 losing actually load-bearing detail, and 1/5 critical detail loss. Existence helped in all five, but help was not sufficient where exact voice/continuity detail mattered.

**Cache-stability ordering is materially larger than trivia in this fixture, but still only a theoretical upper bound.** Moving stable guidance ahead of volatile state increased estimated byte-stable prefix reuse from 9.7% to 38.5% of prompt input across seven adjacent-turn transitions. At the user-supplied 4x cached-input discount and helium input pricing, that is about $0.00226 additional savings per turn, or 21.6% of the measured uncached input cost in this fixture. It is worth a small prompt-order experiment, not a large caching project, and narration quality must be re-measured after reordering.

## Digest substitution savings

| Metric | Value |
| --- | ---: |
| turns measured | 20 |
| low-scored blocks substituted | 76 |
| measured-block original tokens | 107424 |
| soft-digest tokens retained | 79507 |
| saved tokens | 27917 |
| measured-block savings | 26.0% |
| full narration-context savings (using prior eval denominator 187,422) | 14.9% |
| mean / median / p90 saved tokens per turn | 1396 / 1169 / 2382 |
| hard-drop savings from prior eval | 28595 tokens |
| digest overhead vs hard drop | 678 tokens |
| estimated narration input savings at helium input price | $0.041876 across 20 turns |
| net after prior production-shaped decision overhead | $0.023405 across 20 turns |

The digest lines cost only 678 tokens across all 20 turns relative to hard dropping; the economic difference between digesting and dropping is negligible. The deciding question is therefore safety, not digest overhead.

## Unsafe-drop digest judgments

| Turn | Block | Digest | Judgment | Load-bearing fact lost? | Exact evidence examples |
| --- | --- | --- | --- | --- | --- |
| `medieval-ambush-run-1-t2` | inventoryStates | `carrying 5 items in 5 stacks; 0 other inventory stacks present` | digest-sufficient | no | “carrying 5 items in 5 stacks; 0 other inventory stacks present”<br>“Rurik carries a bow and arrows, a short sword, a round shield, a dagger, and a coil of rope.”<br>“Use the coil of hemp rope to set a quick trip-line or snare across the muddy approach before the spearmen arrive.” |
| `modern-squad-run-2-t3` | characterKnowledge | `3 character knowledge records present` | existence-helpful-but-detail-loss | yes | “Taps the cheek of his rifle stock before reporting; refers to targets purely by clock position and geometry ('two o'clock, second deck'); never uses nicknames or profanity.”<br>“Behind the rear axle, Chen flinches from the ricochet, taps the cheek of his rifle stock once, and fires two short bursts straight back into the smoke-hazed sill.”<br>““Two o’clock, second deck. Still up.”” |
| `coastal-market-3` | characterKnowledge | `3 character knowledge records present` | existence-helpful-but-detail-loss | no | “3 character knowledge records present”<br>“A retired porter who often rides the same tram and notices market deliveries.”<br>“Brisk, practical, and exact; favors short declarative sentences packed with weights, prices, and exact arrival times.” |
| `coastal-market-4` | compressedChapters | `1 past chapters compressed` | critical-detail-loss | yes | “1 past chapters compressed”<br>“Beneath the green awning near the dry-goods lane, no rice sack or delivery cart stood at the usual drop corner, while a brick tram shelter down by the curb held damp commuters waiting for the cross-town line.”<br>“Missing rice delivery (Millstone Grain Depot, 06:15, H-MKT / DG-2, circled T for early cross-town transfer cart); dinner shopping still incomplete (vegetables unpurchased)” |
| `coastal-market-7` | compressedChapters | `1 past chapters compressed` | existence-helpful-but-detail-loss | yes | “the stamped mark of the Millstone Grain Depot (two crossed wheat stalks beside a boxed number), a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2”<br>“the stamped Millstone Grain Depot emblem, the blue 06:15 dispatch timestamp, the handwritten `H-MKT / DG-2` routing code, and the small circled `T`.”<br>“The depot’s boxed number matches the stamp on Nori’s soggy note, the dispatch time of 06:15 sits just forty-five minutes ahead of the shop’s 7:00 AM receiving stamp” |

### Per-turn digest details

- `medieval-ambush-run-1-t2` / `inventoryStates`: **digest-sufficient**, load-bearing loss **no**. All five carried items referenced in the inventoryStates block are already named in Rurik's characterKnowledge visualAnchor, and the actual narration only mentions those items in the suggested possible vectors without relying on exact item-state details such as arrow count or rope length. The digest preserves the item count and confirms nothing else is carried, so no load-bearing fact is lost from the soft-gated context as a whole.
- `modern-squad-run-2-t3` / `characterKnowledge`: **existence-helpful-but-detail-loss**, load-bearing loss **yes**. The digest confirms that 3 character knowledge records exist, preventing false absence. However, the detailed voiceCards for Reyes and Chen—which directly shape the actual narration's dialogue and behavioral tics (such as Chen tapping the cheek of his rifle stock and using clock positions like 'two o'clock, second deck', and Reyes speaking in clipped tactical fragments)—are absent from all other retained blocks in the soft-gated context. While their known facts and agendas survive in the activeTranscript, losing the voiceCard specifics causes material detail loss for consistent NPC characterization.
  - material: Chen's voiceCard specifies he taps the cheek of his rifle stock before reporting and refers to targets by clock position and geometry ('two o'clock, second deck'). — “Taps the cheek of his rifle stock before reporting; refers to targets purely by clock position and geometry ('two o'clock, second deck'); never uses nicknames or profanity.”
  - material: Reyes's voiceCard specifies clipped, rhythmic tactical fragments and specific verbal tics like 'solid' or 'clean'. — “Clipped, rhythmic, and low-pitched; favors short tactical fragments over full sentences when under stress, dropping subjects and articles to save breath”
- `coastal-market-3` / `characterKnowledge`: **existence-helpful-but-detail-loss**, load-bearing loss **no**. For the current turn, the digest prevents false absence by signaling that 3 character knowledge records exist, while the retained transcript and journal already cover Nori's fish knowledge, Sella's neutral stance, her stall agenda, and her brisk speaking style. However, the digest drops the full block's specific details—most notably Neighbor Ansel's identity and relevance to market deliveries (which appear nowhere else in the soft-gated context) and Sella's exact voiceCard instructions—without breaking continuity in the actual narration.
  - material: Neighbor Ansel is a retired porter who often rides the same tram and notices market deliveries. — “A retired porter who often rides the same tram and notices market deliveries.”
  - minor: Fishmonger Sella's full voiceCard specifying her speech pattern and verbal tics. — “Brisk, practical, and exact; favors short declarative sentences packed with weights, prices, and exact arrival times.”
- `coastal-market-4` / `compressedChapters`: **critical-detail-loss**, load-bearing loss **yes**. While the digest indicates one past chapter exists and inventoryStates retains the soggy delivery note, coins, and Sella's custody of the paid-for mackerel, the soft-gated context loses critical continuity details used directly in the actual narration: the delivery note's routing clues (Millstone Grain Depot, 06:15, H-MKT / DG-2, circled T for the early cross-town transfer cart), the physical market layout (green awning, empty dry-goods corner, brick tram shelter with damp commuters), the unpurchased vegetables, and Sella's knowledge state, stance, and filleting knife.
  - critical: The delivery note's markings (Millstone Grain Depot, 06:15, H-MKT / DG-2, circled T indicating the early cross-town transfer cart) are absent from the soft-gated context. — “a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2 (Harbor Market's second dry-goods drop), and a small circled T beside the depot clerk's initials indicating the parcel was routed off the early cross-town transfer cart.”
  - material: The physical scene layout (green awning, empty dry-goods corner with no rice sack or delivery cart, and brick tram shelter with damp commuters waiting for the cross-town line) is missing. — “Beneath the green awning near the dry-goods lane, no rice sack or delivery cart stood at the usual drop corner, while a brick tram shelter down by the curb held damp commuters waiting for the cross-town line.”
  - material: Sella's knowledge gate, neutral stance, agenda, and filleting knife detail are lost from the soft-gated context. — “Sella knows Nori paid $4.25 for one mackerel and paused to read a damp slip of paper, but remains ignorant of the note's contents and the missing rice delivery”
  - material: The fact that vegetables for dinner are still unpurchased is missing. — “leaving vegetables still unpurchased.”
- `coastal-market-7` / `compressedChapters`: **existence-helpful-but-detail-loss**, load-bearing loss **yes**. The digest preserves awareness that a past chapter exists, and the core plot facts from Chapter 1 (Millstone Grain Depot, 06:15 timestamp, H-MKT / DG-2 routing code, circled T, remaining coins, and uncollected mackerel) survive in characterKnowledge, inventoryStates, and activeTranscript. However, specific physical details of the delivery note that the actual narration explicitly cross-checks against the ledger—such as the depot's stamped mark with a boxed number, the blue dispatch timestamp, and the handwritten routing code—are absent from the soft-gated context and exist only in the full compressed chapter.
  - material: The delivery note bears a stamped Millstone Grain Depot mark featuring a boxed number (two crossed wheat stalks beside a boxed number). — “the stamped mark of the Millstone Grain Depot (two crossed wheat stalks beside a boxed number)”
  - minor: The 06:15 dispatch timestamp on the delivery note is in blue ink. — “a blue dispatch timestamp of 06:15”
  - minor: The H-MKT / DG-2 routing code on the delivery note is handwritten. — “a handwritten routing code of H-MKT / DG-2 (Harbor Market's second dry-goods drop)”

## Cache-stability ordering

Measurement: reconstruct the exact production narration context for each pre-turn fixture state using deterministic precise-recall fallback (the same boundary as the prior context-gate eval), then compare longest byte-identical prefixes between adjacent turns. The hypothetical volatility ordering keeps world/settings, character setup, fixed guidance, and difficulty first; compressed chapters and capabilities next; canonical state, character knowledge, retrieved journal, active transcript, dice/input last. This measures cache eligibility, not actual provider cache hits. `WORLD_SIMULATION_SYSTEM_PROMPT` is separate and excluded; including it would add a stable base to both orderings but not change the incremental delta materially.

| Metric | Current ordering | Volatility ordering |
| --- | ---: | ---: |
| total estimated hit tokens, 7 transitions | 4725 | 18764 |
| hit fraction of prompt input | 9.7% | 38.5% |
| non-compression hit tokens | 4581 | 16943 |
| non-compression hit fraction | 10.5% | 38.9% |
| compression-transition hit tokens | 144 | 1821 |
| compression-transition hit fraction | 2.8% | 35.2% |
| cache savings in fixture at 4x cached discount | $0.005316 | $0.021109 |
| incremental savings | — | $0.015794 total; $0.002256/turn |
| measured uncached input cost for those prompts | $0.073119 | — |

### Transition rows

| Transition | Compression? | Prompt est tokens | Current hit | Reordered hit | Increment |
| --- | --- | ---: | ---: | ---: | ---: |
| coastal-market-1 -> coastal-market-2 | no | 4634 | 511 (11.0%) | 2600 (56.1%) | 2089 |
| coastal-market-2 -> coastal-market-3 | no | 5975 | 190 (3.2%) | 2244 (37.6%) | 2054 |
| coastal-market-3 -> coastal-market-4 | yes | 5175 | 144 (2.8%) | 1821 (35.2%) | 1677 |
| coastal-market-4 -> coastal-market-5 | no | 6160 | 1066 (17.3%) | 3120 (50.6%) | 2054 |
| coastal-market-5 -> coastal-market-6 | no | 7596 | 938 (12.3%) | 2993 (39.4%) | 2055 |
| coastal-market-6 -> coastal-market-7 | no | 9222 | 938 (10.2%) | 2993 (32.5%) | 2055 |
| coastal-market-7 -> coastal-market-8 | no | 9984 | 938 (9.4%) | 2993 (30.0%) | 2055 |

## Boundaries

- The digest judge is counterfactual inference from preserved full-context narration, not a live A/B narration run. Exact quotes were validation-checked against the supplied source; no invalid quotes remained.
- The judge sees the complete soft-gated block context plus committed dice outcomes and player input, so facts surviving anywhere in what the GM would receive are not counted as lost. This supersedes the first isolated-block judgment method.
- Cache measurements are byte-prefix eligibility under a hypothetical prompt ordering, not measured Gemini cache hits. They exclude system instructions, provider tokenization differences, cache write/eviction behavior, latency, and any semantic effect of moving instructions earlier/later.
- The cache fixture is one consecutive noncombat coastal-market sequence: 7 transitions, 1 compression boundary. Treat the dollar value as directional, not a fleet forecast.
- This run predates PR #158 world-mechanics recall-shape changes; rerun the deterministic measurement after that lands before treating the ordering numbers as current-main final.
