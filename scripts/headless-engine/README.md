# Headless engine evaluation driver

`driver.ts` runs the exact production non-dialogue turn path (`bakePlayerAction` → `prepareDiceForTurn` → `commitDiceRoll` → `runTurn`) without browser serialization. It is for live fiction-level evaluation harnesses that need parallel campaigns or preserved full transcripts.

It is not a replacement for browser end-to-end tests: it intentionally skips UI, image/TTS generation, cloud sync, and click-driven dialogue mode. Dice checks are auto-confirmed immediately after preparation.

`smoke.ts` is a two-turn paid API smoke test:

```sh
GEMINI_API_KEY=... npx tsx scripts/headless-engine/smoke.ts
```

Outputs stay under ignored `scripts/headless-engine/results/`.
