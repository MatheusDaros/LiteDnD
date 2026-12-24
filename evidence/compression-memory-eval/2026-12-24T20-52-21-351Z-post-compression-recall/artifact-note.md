# Post-compression memory retrieval artifact

BS-27 measurement preserved here. The probe reused the three compressed campaign states in `evidence/compression-eval/2026-12-24T19-16-14-045Z-full`, reconstructed a next-morning post-compression session for each, and played one exact production non-dialogue headless turn asking Maren Vale whether she remembered the blue-lantern promise.

Audience truth was intentionally heterogeneous: Maren had not heard the promise in runs 1–2 and had directly heard/rejected it in run 3. All three final verdicts scored 1/1 for exact promise recall, audience discrimination, and compression grounding; median overall score was 1/1.

Important boundary notes:

- The reconstructed session uses the compact canonical compression artifact, not the original in-memory session object. Visual/voice fields absent from that compact artifact are outside the measurement boundary.
- The recall-evidence cache is cold in the reconstructed process. That makes this closer to a reopened-campaign/worst-case memory measurement than to a continuously warm in-session cache.
- The production dice gate chose a public social check in all three recall turns and all three committed rolls failed. Because the same failure outcome occurred in both audience conditions, the contrast is still memory evidence: non-hearers denied knowledge while the direct hearer recalled the exact promise and deadline despite the failed roll.
- `narration` in each recall artifact is player-visible prose with dialogue metadata stripped. Exact-quote validation normalizes curly/straight quotation typography, optional outer wrapping quotes, and whitespace shape only; apostrophes and wording must match, so it does not accept paraphrases or elided contractions. `marenFacts` is the pre-turn knowledge state, not extraction output produced by the narration under judgment.
- Final artifact accounting: production cost `$0.1060206`, final judge cost `$0.0066002`, total `$0.1126208` across the three runs.

Final `judge.json` files are the measurement verdicts; `production-cost.json` checkpoints let interrupted judging resume without paying for narration again.
