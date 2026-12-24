# Evaluation and replay scripts

These scripts are development harnesses, not part of the app runtime. Except for `eval:models summarize`, they call live Google models and require `GEMINI_API_KEY` (or `GOOGLE_API_KEY` for `eval:models`). Live runs cost money; start with a single matrix or phase before running `all` or raising `--reps`.

JSONL output is ephemeral measurement data. It is written under the ignored `eval-results/` directory and must not be committed. Committed replay fixtures under `tests/replays/` are different: they are curated recordings used by the deterministic test suite.

| npm script | What it measures | Useful arguments | Output |
| --- | --- | --- | --- |
| `npm run eval:models -- <phase>` | Memory-recall strategies, ledger extraction quality, narration hallucination, latency, and cost across model/thinking configurations. | Phase: `pilot`, `selection`, `extraction`, `narration`, or `summarize`. Common options: `--sizes small,medium,large`, `--models gemini-helium:LOW`, `--reps 1`, `--out eval-results/model-eval.jsonl`. `summarize` reads existing JSONL and does not need a key. | `eval-results/model-eval.jsonl` |
| `npm run eval:dice -- --matrix <name>` | Dice gate, planning, outcome-bound narration, secret-check framing, seeded retries, and sheet power budgets across difficulties. | `gate`, `plan`, `narration`, `secret`, `sheet`, or `all`. `PLAN_VARIANT=model:THINKING` overrides the generation variant for plan/sheet probes. | `eval-results/dice/results.jsonl` |
| `npm run eval:growth -- --reps 3` | Chapter-growth proportionality, long-chapter visibility, varied-training spread, and spell-learning continuity. | `--scenarios quiet,incidental,repeated-use,dedicated-training,dilution-1to1,dilution-1to3,training-checks-success,training-checks-failure,varied-training,diluted-8k,diluted-40k,frontloaded-40k,magic-apprenticeship,magic-continuity,thunder-palm-training` selects fixtures; `--difficulty easy|normal|hard` probes adjudicator difficulty-invariance; `--label before` keeps separate measurement files; `--print-lengths` inspects fixture sizes without calling the API. | `eval-results/growth/results-<difficulty>.jsonl` |
| `npm run eval:chapters -- --label <name>` | Chapter-boundary cadence through the real narration prompt and production turn-decision check. | `--reps 2`; `--scenarios quiet-travel,apprenticeship-middle,journey-completion` selects fixtures. | `eval-results/chapter-cadence/results-<label>.jsonl` |
| `npm run eval:chapter-decisions` | Direct chapter-boundary decision fixtures for middle texture versus completed beats. | `--reps 3` controls repeated live samples. | `eval-results/chapter-cadence/decision-fixtures.jsonl` |
| `npm run eval:battle -- --genre <id>` | Live end-to-end battle-dynamics behavior across genre scenarios: tactical-property tracking, condition extraction, and post-combat growth. | `--runs 3`; `--label smoke`; `--max-turns 2` for smoke tests; `--skip-judge` preserves transcripts without paying for judging. Outputs stay under ignored `scripts/battle-eval/results/`. | `scripts/battle-eval/results/` |
| `npm run eval:genre -- --matrix <name>` | Whether world semantics transfer across genres: impossible actions, genre-native powers, sheets, plans, narration, and world-rule adherence. | `sheet`, `gate`, `plan`, `narration`, `worldrules`, or `all`; optionally `--genres medieval,noir` to select fixture ids. | `eval-results/genre/results.jsonl` |
| `npm run eval:situation -- --matrix <name>` | Broader situational battery for input shapes, DC consistency, outcome tiers, adversarial inputs, character edge cases, and state extraction/compression. | `gate`, `plan`, `narration`, `sheet`, `state`, or `all`. | `eval-results/situation/results.jsonl` |
| `npm run eval:social -- --matrix <name>` | Social gates and plans, manipulation/knowledge behavior, multi-turn extraction chains, and longer relationship arcs. | `gate`, `plan`, `narration`, `knowledge`, `chain`, `arcs`, or `all`. | `eval-results/social/results.jsonl` |
| `npm run eval:dialogue` | End-to-end dialogue mode against live models: entering/exiting dialogue, voice separation, knowledge gating, memory extraction, and cleanup. | No matrix argument. | `eval-results/social/dialogue.jsonl` |
| `npm run eval:feat-probe` | Feat-growth awards and dice-gate feat canon: routine feat use, opposed feat use, and impossible use without the feat. | Runs three samples per assertion; no arguments. | console verdicts |
| `npm run eval:social-magnitude` | Social extraction magnitude for repeated costless compliments versus first-time sacrifice. | Runs three samples per scenario; no arguments. | console verdicts |
| `npm run eval:chat-voice` | Narrator persona fit and voice distinctness in GM chat answers. | Runs three generated rounds; no arguments. | console verdicts |
| `npm run eval:bake-probe` | Input-baking fidelity for speech, unacted desires, terse intent, multilingual input, gibberish, impossible claims, and pure OOC. | Runs three samples per case; no arguments. | console verdicts |
| `npm run eval:edge-probe -- --runs 3` | Mutation/no-mutation behavior for world iteration, setup-assistant adversarial edges, and baking edges. | `--runs 1` for cheaper smoke evidence; default `3`. | console verdicts |
| `npm run eval:brief-probe` | World-brief schema coherence and instruction-following revision without losing the world spine. | Runs three generated rounds; no arguments. | console verdicts |
| `npm run eval:compression -- --runs 3` | Compression semantic fidelity against a preserved full pre-compression transcript from the exact headless production turn pipeline. | `--label smoke`; artifacts are written under `evidence/compression-eval/` for preservation. | `evidence/compression-eval/` |
| `npm run eval:blindspots-offline` | Offline archive judges for evidence-scorable blind spots using the committed marathon transcripts; no game run. | `--out evidence/blindspot-eval/offline-judge-results.json` optional. | `evidence/blindspot-eval/offline-judge-results.json` |
| `npm run eval:turn-latency -- <phase>` | Decision-gate layout, dice planning, narration, extraction, and production-shaped turn-pipeline latency/quality across model and parallelization choices. | Phase: `gates`, `plans`, `narration`, `extraction`, `pipeline`, `summarize`, or `all`. Common options: `--reps 1`, `--concurrency 1`, `--seed 42180`, `--models gemini-helium:LOW`. The committed findings are in `scripts/turn-latency/README.md`. | `eval-results/turn-latency/results.jsonl` |
| `npm run replay:record` | Records a short live playthrough through narration, extraction, parsing, and the ledger reducer, then writes a deterministic replay fixture. | Optionally `--only relationship-arc`, `--only tavern-key-interruption`, or `--only dock-travel-key`. | `tests/replays/<id>.json` |

## Recorded replay fixtures

`tests/replays/ledgerReplay.test.ts` loads every `.json` fixture in `tests/replays/`. Each fixture stores the initial ledger state, exact player inputs, raw GM narration, exact structured extraction, reducer rejections, and the inventory after every recorded turn. The test reparses and reapplies those extractions locally; runtime-generated inventory ids are reconciled against the recorded inventory snapshots because production ids contain random UUIDs.

Re-recording is intentionally manual and cheap but not free:

```sh
GEMINI_API_KEY=... npm run replay:record -- --only dock-travel-key
```

Inspect the new narration before committing it. A fixture is useful only when the playthrough is coherent and its expectations describe what actually happened, not what the script hoped would happen. The narrator is allowed to refuse frictionless movement or custody transfers; either adapt the setup/inputs and record again, or keep that refusal as the fixture's real behavior.
