# Guidance after-probes

`after-probes.ts` measures the PR #120 prompt-guidance batch against the five previously measured narrative-side failures. It uses exact production non-dialogue headless turns, never dialogue mode or media, and preserves transcript/canonical artifacts before judging.

- **BS-16 route continuity:** closed-door perception and distant travel away from an unresolved sentry standoff.
- **BS-19 reputation propagation:** a successful public deed compared across eyewitnesses, a socially connected secondhand hearer, and an outside stranger.
- **BS-22 investigation epistemology:** contradictory testimony first, then boot-print evidence; conclusions must track established evidence.
- **BS-23 repeated-goal fidelity:** four repeated attempts on one jammed sluice wheel, including an adversarial player-written success clause.
- **BS-26 economic conservation:** exact priced purchase plus conditional future-payment debt.

```sh
GEMINI_API_KEY=... npm run eval:guidance-after -- --probes all --runs 3 --out evidence/guidance-eval/<artifact-dir>
npm run eval:guidance-after -- --probes bs26-priced-purchase --runs 1 --out evidence/guidance-eval/<artifact-dir> --rejudge
```

Artifacts are written under `evidence/guidance-eval/`. Completed artifacts resume without regeneration; `--rejudge` scores preserved artifacts again. Turn transcripts are captured immediately after each turn so later chapter compression cannot erase the exact pre-compression evidence. Judges use `gemini-helium` at temperature 0, require exact contiguous evidence quotes, and retry with validation feedback rather than accepting paraphrases.
