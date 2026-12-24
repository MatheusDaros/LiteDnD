# Measurement evidence archive

Raw transcripts and state snapshots from live evaluation runs. These are the
measurement foundation referenced by the blind-spot tracking issues — preserved
in-repo because session-local `scripts/**/results/` is gitignored and invisible
to other sessions.

## Contents

- `2026-12-24T01-22-20-756Z/` — the 67-turn overnight marathon (turns.jsonl, final-state.json, campaign.json)
- `probes-*/` — the six world-probe runs (high-magic, cyberpunk, pirate, vampire, police, slice-of-life)

## Limitations (known, by design of the original harness)

turns.jsonl records player actions, mechanics snapshots, growth accumulators and
chapter metadata but NOT the GM narration; final-state.json holds compressed
chapter summaries only. Fiction-level analysis requires the battle-eval or
headless-driver transcripts, which preserve full narration.
