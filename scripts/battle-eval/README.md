# Battle dynamics evaluation

`eval:battle` drives short combat scenarios through the real browser app and measures whether the GM tracks the tactical facts the fiction puts in play. It uses the growth-marathon CDP driver, adapts scripted tactical intents to the live scene, preserves every turn transcript and state snapshot, then asks a judge model to score each property 0/0.5/1 with quoted evidence.

Measured properties: positioning, range, area of effect, cover, item usage, qualitative equipment properties, maneuvers, tactics, flanking, sneak attacks, initiative/order coherence, and friendly-fire awareness. It also separately judges condition-ledger extraction and post-combat growth. Raw extraction patches are not currently exposed by the app automation API, so the judge receives canonical before/after state, per-turn condition diffs, memory rejections, dice payloads, inventory state, and chapter/growth diffs instead.

Requirements:

- production build served at `LITEDND_APP_URL` (default `http://localhost:3100/play`)
- Chrome CDP available on `localhost:29229`
- `GEMINI_API_KEY` in the shell or saved in the app
- media generation is disabled by the driver before play

Examples:

```sh
npm run build
npx next start -p 3100
GEMINI_API_KEY=... npm run eval:battle -- --genre medieval-ambush --runs 1 --label smoke
GEMINI_API_KEY=... npm run eval:battle -- --runs 3 --label full
```

Useful arguments:

- `--genre <id>` or comma-separated ids; default `all`
- `--runs <n>` repeated runs per genre; default `1`
- `--label <label>` output label; default `run`
- `--max-turns <n>` truncate intent arcs for smoke tests
- `--skip-judge` drive and preserve transcripts without paying for judging

Outputs are ephemeral ignored files under `scripts/battle-eval/results/<stamp>-<label>/`: events, per-turn states, `transcript.md/json`, canonical evidence, judge verdicts, `matrix.json`, and `report.md`. Single runs are smoke evidence only; comparative conclusions need repeated runs.

`rejudge.mjs` rebuilds a preserved run transcript from per-turn state snapshots, refreshes canonical evidence, and can rerun the judge without paying for another live battle:

```sh
node scripts/battle-eval/rejudge.mjs --prepare-only scripts/battle-eval/results/<set>/<genre>/run-1
node scripts/battle-eval/rejudge.mjs scripts/battle-eval/results/<set>/<genre>/run-1
```

Original transcript/canonical/judge JSON files are copied to `*.original.json` once before replacement.

`combine.mjs` builds one matrix/report from judged runs across separate run sets without replaying or copying battles:

```sh
node scripts/battle-eval/combine.mjs --label battle-3x scripts/battle-eval/results/<set-a>/<genre>/run-1 ...
```
