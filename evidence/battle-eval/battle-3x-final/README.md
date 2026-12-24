# Battle dynamics evaluation — battle-3x-final

Runs: 18. Scores are judge means over runs where the property was exercised; parentheses show exercised/runs. em dash means the fiction never put that property in play.

| genre | pos | rng | aoe | cov | item | equip | manuv | tact | flank | sneak | init | ff | conditions | growth | classifications |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| medieval-ambush | 1.00 (3/3) | 1.00 (3/3) | — (0/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 0.83 (3/3) | 0.75 (2/3) | 0.83 (3/3) | 1.00 (2/3) | 0.75 | 1.00 | genuine-engine-gap, no-gap-evident, no-gap-evident |
| futuristic-firefight | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 0.83 (3/3) | 1.00 (3/3) | 1.00 (1/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (2/3) | 1.00 (3/3) | 0.75 (2/3) | 1.00 | 0.83 | mixed, no-gap-evident, no-gap-evident |
| modern-squad | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 0.83 (3/3) | 1.00 (3/3) | 1.00 (1/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 0.75 (2/3) | 0.50 | 1.00 | no-gap-evident, no-gap-evident, mixed |
| wizardry-duel | 1.00 (3/3) | 0.50 (2/3) | 1.00 (3/3) | 1.00 (3/3) | 0.67 (3/3) | 0.67 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (2/3) | — (0/3) | 0.83 (3/3) | 1.00 (3/3) | 1.00 | 1.00 | no-gap-evident, no-gap-evident, no-gap-evident |
| vampire-hunt | 1.00 (3/3) | 1.00 (3/3) | 1.00 (2/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (1/3) | 0.83 (3/3) | 0.83 (3/3) | 1.00 (3/3) | 0.83 | 1.00 | no-gap-evident, no-gap-evident, genuine-engine-gap |
| pirate-boarding | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (3/3) | 1.00 (1/3) | — (0/3) | 1.00 (3/3) | 1.00 (3/3) | 0.50 | 0.83 | no-gap-evident, no-gap-evident, no-gap-evident |

## Property key

- `pos`: positioning
- `rng`: range
- `aoe`: areaOfEffect
- `cov`: cover
- `item`: itemUsage
- `equip`: equipmentProperties
- `manuv`: maneuvers
- `tact`: tactics
- `flank`: flanking
- `sneak`: sneakAttack
- `init`: initiativeOrder
- `ff`: friendlyFire

## Measurement boundary

The app does not currently expose raw ledger-extraction patches through the automation API. The judge therefore receives the full preserved transcript plus stronger canonical evidence: before/after character conditions, per-turn condition diffs, memory rejections, inventory state, dice payloads, chapter summaries, and growth diffs. Missing raw-patch visibility is a harness limitation, not interpreted as an engine failure.


## Preserved evidence layout

The raw `runs/` tree and `runs.json` are preserved in `../battle-3x-final.tar.gz` so the reviewable matrix stays small. Extract beside this directory with `tar -xzf ../battle-3x-final.tar.gz -C ..` to restore `runs/<genre>/run-N/` transcripts, judge verdicts, canonical evidence, and turn events. Large per-turn state snapshots remain in the ignored local results directories and are intentionally not committed; `canonical-evidence.json` contains the measurement-relevant before/after character state, condition events, inventory state, dice payloads, chapter summaries, and growth diffs.

## Cost

Measured app+judge model cost across the 18 runs: **$12.4487** (`$11.1263` in-game generation, `$1.3223` judging). Tiny player-agent adaptation calls were not instrumented by the merged browser harness and are excluded; that omission is a harness observational gap.

| genre | run | game cost | judge cost | total |
| --- | ---: | ---: | ---: | ---: |
| futuristic-firefight | 1 | $0.5832 | $0.0754 | $0.6586 |
| futuristic-firefight | 2 | $0.5879 | $0.0756 | $0.6635 |
| futuristic-firefight | 3 | $0.5644 | $0.0726 | $0.6370 |
| medieval-ambush | 1 | $0.6569 | $0.0848 | $0.7418 |
| medieval-ambush | 2 | $0.6880 | $0.0832 | $0.7712 |
| medieval-ambush | 3 | $0.6777 | $0.0655 | $0.7431 |
| modern-squad | 1 | $0.6071 | $0.0656 | $0.6727 |
| modern-squad | 2 | $0.6127 | $0.0767 | $0.6894 |
| modern-squad | 3 | $0.6327 | $0.0690 | $0.7017 |
| pirate-boarding | 1 | $0.5833 | $0.0633 | $0.6466 |
| pirate-boarding | 2 | $0.5788 | $0.0788 | $0.6576 |
| pirate-boarding | 3 | $0.6039 | $0.0681 | $0.6720 |
| vampire-hunt | 1 | $0.6413 | $0.0798 | $0.7211 |
| vampire-hunt | 2 | $0.6614 | $0.0772 | $0.7387 |
| vampire-hunt | 3 | $0.6412 | $0.0735 | $0.7147 |
| wizardry-duel | 1 | $0.5858 | $0.0764 | $0.6622 |
| wizardry-duel | 2 | $0.6229 | $0.0730 | $0.6959 |
| wizardry-duel | 3 | $0.5970 | $0.0639 | $0.6609 |
