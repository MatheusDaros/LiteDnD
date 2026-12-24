# Post-compression memory retrieval artifact

BS-27 measurement preserved here. The probe reused the three compressed campaign states in `evidence/compression-eval/2026-12-24T19-16-14-045Z-full`, reconstructed a next-morning post-compression session for each, and played one exact production non-dialogue headless turn asking Maren Vale whether she remembered the blue-lantern promise.

Audience truth was intentionally heterogeneous: Maren had not heard the promise in runs 1–2 and had directly heard/rejected it in run 3. All three final verdicts scored 1/1 for exact promise recall, audience discrimination, and compression grounding; median overall score was 1/1.

Important boundary notes:

- The reconstructed session uses the compact canonical compression artifact, not the original in-memory session object. Visual/voice fields absent from that compact artifact are outside the measurement boundary.
- The recall-evidence cache is cold in the reconstructed process. That makes this closer to a reopened-campaign/worst-case memory measurement than to a continuously warm in-session cache.
- The production dice gate chose a public social check in all three recall turns and all three committed rolls failed. Because the same failure outcome occurred in both audience conditions, the contrast is still memory evidence: non-hearers denied knowledge while the direct hearer recalled the exact promise and deadline despite the failed roll.
- `narration` in each recall artifact is player-visible prose with dialogue metadata stripped. Exact-quote validation normalizes curly/straight typography only; it does not accept paraphrases.
- Final artifact accounting: production cost `$0.1060206`, final judge cost `$0.0096816`, total `$0.1157022` across the three runs.

`judge.original.json` in run 1 preserves a superseded judge result from before the artifact moved to stripped player-visible narration. Final `judge.json` files are the measurement verdicts.
