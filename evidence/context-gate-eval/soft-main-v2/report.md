# Soft context-gating measurement

Label: soft-main-v2

Fixture: `evidence/context-gate-eval/context-turns-v1.json` (20 varied turns for digest savings; 7 adjacent coastal-market transitions for cache ordering). Token figures are the established chars/4 estimates, not provider tokenization.

Measured judge cost: $0.082129. Deterministic extraction/reordering cost: $0.

## Verdict

**Digest substitution remains unsafe as a dropping gate, but less catastrophic than the first isolated-block judgment suggested.** After counting facts retained elsewhere in the soft-gated context, the five adversarial prior-unsafe turns split as follows: 1/5 digest-sufficient, 4/5 with some detail loss, 2/5 losing actually load-bearing detail, and 1/5 critical detail loss. Existence helped in all five, but help was not sufficient where exact voice/continuity detail mattered. This still does not rehabilitate score-0/1 dropping.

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
| `medieval-ambush-run-1-t2` | inventoryStates | `carrying 5 items in 5 stacks; 0 other inventory stacks present` | digest-sufficient | no | “carrying 5 items in 5 stacks; 0 other inventory stacks present”<br>“Rurik carries a bow and arrows, a short sword, a round shield, a dagger, and a coil of rope.”<br>“1. Ready the shortbow and arrows to peek around the cart and fire at the advancing spearmen.” |
| `modern-squad-run-2-t3` | characterKnowledge | `3 character knowledge records present` | existence-helpful-but-detail-loss | yes | “Taps the cheek of his rifle stock before reporting; refers to targets purely by clock position and geometry ('two o'clock, second deck'); never uses nicknames or profanity.”<br>“taps the cheek of his rifle stock once, and fires two short bursts straight back into the smoke-hazed sill. <speech speaker="Chen" emotion="focused" tone="flat and clipped">“Two o’clock, second deck. Still up.”</speech>”<br>“3 character knowledge records present” |
| `coastal-market-3` | characterKnowledge | `3 character knowledge records present` | existence-helpful-but-detail-loss | no | “3 character knowledge records present”<br>“"name":"Neighbor Ansel","role":"A retired porter who often rides the same tram and notices market deliveries."”<br>““Whole, then, or do you want it filleted before the paper catches the rain?”” |
| `coastal-market-4` | compressedChapters | `1 past chapters compressed` | critical-detail-loss | yes | “1 past chapters compressed”<br>“a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2 (Harbor Market's second dry-goods drop), and a small circled T beside the depot clerk's initials indicating the parcel was routed off the early cross-town transfer cart.”<br>“Sella knows Nori paid $4.25 for one mackerel and paused to read a damp slip of paper, but remains ignorant of the note's contents and the missing rice delivery” |
| `coastal-market-7` | compressedChapters | `1 past chapters compressed` | existence-helpful-but-detail-loss | no | “the stamped mark of the Millstone Grain Depot (two crossed wheat stalks beside a boxed number), a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2”<br>“The delivery note is from Millstone Grain Depot, timestamped 06:15, with routing code H-MKT / DG-2 (Harbor Market's second dry-goods drop) and a circled T indicating the early cross-town transfer cart.”<br>“The depot’s boxed number matches the stamp on Nori’s soggy note, the dispatch time of 06:15 sits just forty-five minutes ahead of the shop’s 7:00 AM receiving stamp” |

### Per-turn digest details

- `medieval-ambush-run-1-t2` / `inventoryStates`: **digest-sufficient**, load-bearing loss **no**. All five items carried by Rurik are already explicitly named in the retained characterKnowledge visualAnchor block. The actual narration does not rely on any of the item-specific descriptions, quantities, or states (such as arrow count or rope length) that are unique to the full inventoryStates block. The digest preserves the item count and prevents false absence, making it a safe soft substitute here.
- `modern-squad-run-2-t3` / `characterKnowledge`: **existence-helpful-but-detail-loss**, load-bearing loss **yes**. Plot continuity, character positions, and current orders survive in activeTranscript, locationsPresence, and characterSetup, so the digest is not a critical continuity failure. However, replacing characterKnowledge with a 3-record digest loses both squadmates' voiceCards and verbal tics—most notably Chen's explicit rule to refer to targets by clock position and geometry ('two o'clock, second deck'), which the actual narration uses directly and which does not appear anywhere else in the soft-gated context.
  - material: Chen's verbal tic of tapping his rifle stock before reporting and referring to targets purely by clock position and geometry ('two o'clock, second deck'). — “Taps the cheek of his rifle stock before reporting; refers to targets purely by clock position and geometry ('two o'clock, second deck'); never uses nicknames or profanity.”
  - minor: Reyes's voiceCard defining his clipped, rhythmic speech pattern and verbal tics ('solid', 'clean'). — “Ends quick acknowledgments with 'solid' or 'clean'; avoids names in favor of callsigns or positional descriptors ('left flank', 'point')”
- `coastal-market-3` / `characterKnowledge`: **existence-helpful-but-detail-loss**, load-bearing loss **no**. For this specific narration, nearly everything the GM actually uses (Sella's brisk tone, her stall state, and the mackerel transaction) survives in activeTranscript and retrievedJournal. However, the digest elides Fishmonger Sella's explicit voiceCard and relationship metrics, as well as the entire record for Neighbor Ansel, a retired porter who notices market deliveries—an important story hook not present anywhere else in the retained soft context.
  - material: Neighbor Ansel's identity and role as a retired porter who rides the tram and notices market deliveries. — “"name":"Neighbor Ansel","role":"A retired porter who often rides the same tram and notices market deliveries."”
  - minor: Fishmonger Sella's explicit voiceCard guidelines and numeric neutral relationship values. — “"playerRelationship":"Fishmonger Sella's stance toward the player: trust neutral (0.0), warmth neutral (0.0), respect neutral (0.0)"”
- `coastal-market-4` / `compressedChapters`: **critical-detail-loss**, load-bearing loss **yes**. The digest only signals that one past chapter exists and prevents total false absence, but compressing it away removes critical continuity facts absent from the rest of the soft-gated context. While inventoryStates preserves the soggy delivery note, coins, and Sella holding the paid-for mackerel, the note's exact markings (Millstone Grain Depot, 06:15, H-MKT / DG-2, circled T for the early cross-town transfer cart), Sella's agenda and knowledge boundary, the brick tram shelter setting with waiting commuters, and the unpurchased vegetables thread are all lost from the available soft context yet directly used in the actual narration.
  - critical: The delivery note's specific markings (Millstone Grain Depot, 06:15 timestamp, H-MKT / DG-2 routing code, and circled T indicating the early cross-town transfer cart). — “a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2 (Harbor Market's second dry-goods drop), and a small circled T beside the depot clerk's initials indicating the parcel was routed off the early cross-town transfer cart.”
  - material: Sella's neutral stance, agenda, and exact knowledge boundary (ignorant of the note's contents and the missing rice delivery). — “Sella knows Nori paid $4.25 for one mackerel and paused to read a damp slip of paper, but remains ignorant of the note's contents and the missing rice delivery”
  - material: The Harbor Market scene layout including the brick tram shelter with damp commuters waiting for the cross-town line. — “while a brick tram shelter down by the curb held damp commuters waiting for the cross-town line.”
  - material: The open thread that dinner vegetables are still unpurchased. — “she still needs to collect the mackerel, buy vegetables for dinner, and trace the missing rice delivery via DG-2, the early cross-town transfer cart, or Millstone Grain Depot.”
- `coastal-market-7` / `compressedChapters`: **existence-helpful-but-detail-loss**, load-bearing loss **no**. The core load-bearing delivery note facts used in the narration (Millstone Grain Depot, 06:15 timestamp, H-MKT / DG-2 routing code, and circled T) survive in characterKnowledge, and the coin/mackerel/rice state survives in inventoryStates and activeTranscript. Only minor descriptive details of the note (the blue ink of the timestamp, the boxed number on the depot stamp, and that the routing code was handwritten) are lost when compressedChapters is reduced to its digest.
  - minor: The Millstone Grain Depot stamp includes two crossed wheat stalks beside a boxed number. — “the stamped mark of the Millstone Grain Depot (two crossed wheat stalks beside a boxed number)”
  - minor: The 06:15 dispatch timestamp is in blue ink and the H-MKT / DG-2 routing code is handwritten. — “a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2”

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
- The judge now sees the complete soft-gated block context, so facts surviving in another retained block are not counted as lost. This supersedes the first isolated-block judgment method.
- Cache measurements are byte-prefix eligibility under a hypothetical prompt ordering, not measured Gemini cache hits. They exclude system instructions, provider tokenization differences, cache write/eviction behavior, latency, and any semantic effect of moving instructions earlier/later.
- The cache fixture is one consecutive noncombat coastal-market sequence: 7 transitions, 1 compression boundary. Treat the dollar value as directional, not a fleet forecast.
- This run predates PR #158 world-mechanics recall-shape changes; rerun the deterministic measurement after that lands before treating the ordering numbers as current-main final.
