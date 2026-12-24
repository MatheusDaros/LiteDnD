# Offline blind-spot judge

`eval:blindspots-offline` scores blind spots that are measurable from the committed marathon archive without running the game. It reads `evidence/growth-marathon/`, asks a judge model for three independent 0/0.5/1 verdicts per property with exact quoted evidence, and writes structured results under `evidence/blindspot-eval/`.

The archive intentionally lacks per-turn GM prose. The judge prompt states that limitation, and `BS-29` is always interpreted as not measurable offline because compressed summaries cannot be compared with the uncompressed fiction they replaced. Retained quote arrays are programmatically verified as contiguous archive quotes; unverified paraphrases are discarded rather than treated as evidence.

```sh
GEMINI_API_KEY=... npm run eval:blindspots-offline
node scripts/blindspot-eval/offline-judge.mjs --only BS-03,BS-23 --out evidence/blindspot-eval/custom.json
# without --out, --only writes offline-judge-results-<ids>.json instead of replacing the full report
```
