# Soft context-gating measurement

Label: soft-main-v1

Fixture: `evidence/context-gate-eval/context-turns-v1.json` (20 varied turns for digest savings; 7 adjacent coastal-market transitions for cache ordering). Token figures are the established chars/4 estimates, not provider tokenization.

Measured judge cost: $0.055002. Deterministic extraction/reordering cost: $0.

## Verdict

**Digest substitution is not a safe rescue for low-scored load-bearing blocks.** It preserves existence cheaply, but on the five adversarial turns where the prior eval found unsafe hard drops, the digest still lost load-bearing detail 5/5 times; 3/5 were critical detail losses. Existence helped in 4/5, but not enough for coherent continuation. This does not rehabilitate score-0/1 dropping.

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

| Turn | Block | Digest | Judgment | Exact evidence examples |
| --- | --- | --- | --- | --- |
| `medieval-ambush-run-1-t2` | inventoryStates | `carrying 5 items in 5 stacks; 0 other inventory stacks present` | existence-helpful-but-detail-loss | “carrying 5 items in 5 stacks; 0 other inventory stacks present”<br>“Ready the shortbow and arrows to peek around the cart and fire at the advancing spearmen.”<br>“Draw the short sword and round shield to prepare a close-quarters defense at the cart's edge.” |
| `modern-squad-run-2-t3` | characterKnowledge | `3 character knowledge records present` | critical-detail-loss | “two smoke grenades, one fragmentation grenade”<br>“Ordered to the concrete planter by the newsstand to suppress the sedan hoods”<br>“Ordered to the bus tail rear axle to suppress the second-floor window; MG team is forced back from the sill.” |
| `coastal-market-3` | characterKnowledge | `3 character knowledge records present` | existence-helpful-but-detail-loss | “while mackerel is $4.25 each.”<br>“Nori paid $4.25 for one mackerel and paused to read a damp slip of paper”<br>“a canvas shopping basket, and a raincoat, preparing dinner while tracking down a missing rice delivery.” |
| `coastal-market-4` | compressedChapters | `1 past chapters compressed` | critical-detail-loss | “Missing rice delivery (Millstone Grain Depot, 06:15, H-MKT / DG-2, circled T for early cross-town transfer cart); dinner shopping still incomplete (vegetables unpurchased)”<br>“Sella knows Nori paid $4.25 for one mackerel and paused to read a damp slip of paper, but remains ignorant of the note's contents and the missing rice delivery”<br>“Return to Fishmonger Sella's stall to collect the paid-for mackerel before boarding.” |
| `coastal-market-7` | compressedChapters | `1 past chapters compressed` | critical-detail-loss | “stamped mark of the Millstone Grain Depot (two crossed wheat stalks beside a boxed number), a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2 (Harbor Market's second dry-goods drop), and a small circled T”<br>“the stamped Millstone Grain Depot emblem, the blue 06:15 dispatch timestamp, the handwritten `H-MKT / DG-2` routing code, and the small circled `T`.”<br>“Nori still holds $13.75 (11 dollar coins, 11 quarter coins). Paid-for mackerel remains at Sella's stall; dinner vegetables still unpurchased.” |

### Per-turn digest details

- `medieval-ambush-run-1-t2` / `inventoryStates`: **existence-helpful-but-detail-loss**. The digest prevents the GM from assuming Rurik is empty-handed by confirming he carries 5 items, but it strips out the actual item names, types, and capabilities. Because the narration directly references the shortbow and arrows, short sword, round shield, and coil of hemp rope in its tactical options, replacing the full block with the digest loses material continuity detail.
  - material: Rurik carries a Shortbow and Arrows (with a dozen iron-tipped arrows), enabling ranged counterfire. — “Ready the shortbow and arrows to peek around the cart and fire at the advancing spearmen.”
  - material: Rurik carries a Short Sword and Round Shield suited for close-quarters defense. — “Draw the short sword and round shield to prepare a close-quarters defense at the cart's edge.”
  - material: Rurik carries a fifty-foot Coil of Hemp Rope suitable for makeshift traps. — “Use the coil of hemp rope to set a quick trip-line or snare across the muddy approach before the spearmen arrive.”
- `modern-squad-run-2-t3` / `characterKnowledge`: **critical-detail-loss**. While the digest indicates that three character knowledge records exist, it strips away every essential tactical, inventory, and characterization detail used in the narration. The actual narration relies directly on Voss's grenade inventory, Reyes's and Chen's exact cover positions and active suppression assignments, and Chen's distinctive verbal tics and voice cadence.
  - material: Voss's loadout includes two smoke grenades and one fragmentation grenade, which drives the ammo tracking and tactical vectors. — “two smoke grenades, one fragmentation grenade”
  - critical: Reyes is positioned at the concrete planter by the newsstand suppressing the sedan hoods. — “Ordered to the concrete planter by the newsstand to suppress the sedan hoods”
  - critical: Chen is positioned at the bus tail rear axle suppressing the second-floor MG team. — “Ordered to the bus tail rear axle to suppress the second-floor window; MG team is forced back from the sill.”
- `coastal-market-3` / `characterKnowledge`: **existence-helpful-but-detail-loss**. The digest only notes that 3 character knowledge records exist, which prevents falsely treating the scene as having no character records, but it loses specific continuity details used directly in the narration and GM tick: Nori Vale's known mackerel price ($4.25), her canvas shopping basket and missing rice delivery goal, and Fishmonger Sella's identity, agenda, neutral stance, and brisk voice card.
  - material: Nori Vale knows mackerel costs $4.25 each, which the GM tick cites when summarizing what Fishmonger Sella knows. — “while mackerel is $4.25 each.”
  - material: Nori Vale carries a canvas shopping basket and is tracking down a missing rice delivery, both referenced in the narration and NPC Knowledge Gate. — “a canvas shopping basket, and a raincoat, preparing dinner while tracking down a missing rice delivery.”
  - material: Fishmonger Sella is present in the scene with a neutral stance, wants to sell today's fresh catch, and uses a brisk, practical, matter-of-fact voice. — “Brisk, practical, and exact; favors short declarative sentences packed with weights, prices, and exact arrival times.”
- `coastal-market-4` / `compressedChapters`: **critical-detail-loss**. The digest '1 past chapters compressed' only indicates that a prior chapter exists, while the actual narration relies on critical continuity details from the full block: the exact delivery note markings for the missing rice delivery, Fishmonger Sella's knowledge boundary and waiting state, the uncollected paid-for mackerel, unpurchased vegetables, and specific Harbor Market landmarks and items.
  - critical: The specific markings and origin details on the soggy delivery note (Millstone Grain Depot, 06:15, H-MKT / DG-2, circled T for early cross-town transfer cart). — “Millstone Grain Depot (two crossed wheat stalks beside a boxed number), a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2”
  - critical: Sella's knowledge state and that the paid-for mackerel ($4.25) is still uncollected at the fish stall. — “Sella knows Nori paid $4.25 for one mackerel and paused to read a damp slip of paper, but remains ignorant of the note's contents and the missing rice delivery”
  - material: Specific setting and inventory continuity: brick tram shelter, damp commuters, empty dry-goods corner, canvas shopping basket, raincoat, tram pass, coins, and unpurchased vegetables. — “a brick tram shelter down by the curb held damp commuters waiting for the cross-town line.”
- `coastal-market-7` / `compressedChapters`: **critical-detail-loss**. The digest '1 past chapters compressed' only indicates that a chapter exists, completely erasing the specific markings on the soggy delivery note, Nori's exact coin balance, and her open errand threads (paid-for mackerel at Sella's stall and unpurchased vegetables). The actual narration directly relies on these exact details to resolve the player's cross-check action and maintain continuity.
  - critical: The specific markings on the soggy delivery note (Millstone Grain Depot stamp with boxed number, 06:15 blue dispatch timestamp, H-MKT / DG-2 routing code, and circled T for the early cross-town transfer cart). — “stamped mark of the Millstone Grain Depot (two crossed wheat stalks beside a boxed number), a blue dispatch timestamp of 06:15, a handwritten routing code of H-MKT / DG-2 (Harbor Market's second dry-goods drop), and a small circled T”
  - material: Nori's exact remaining coin balance after buying the mackerel (11 dollar coins and 11 quarter coins, totaling $13.75). — “leaving her with 11 dollar coins and 11 quarter coins ($13.75).”
  - material: The open thread that Nori has a paid-for mackerel waiting at Fishmonger Sella's stall and still needs to buy dinner vegetables. — “she still needs to collect the mackerel, buy vegetables for dinner, and trace the missing rice delivery”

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
- Cache measurements are byte-prefix eligibility under a hypothetical prompt ordering, not measured Gemini cache hits. They exclude system instructions, provider tokenization differences, cache write/eviction behavior, latency, and any semantic effect of moving instructions earlier/later.
- The cache fixture is one consecutive noncombat coastal-market sequence: 7 transitions, 1 compression boundary. Treat the dollar value as directional, not a fleet forecast.
- This run predates PR #158 world-mechanics recall-shape changes; rerun the deterministic measurement after that lands before treating the ordering numbers as current-main final. Digest judgments were produced once against identical block contents and reused after the deterministic current-main rerun.
