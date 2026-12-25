# BS-33 pure-OOC input baking probe

## Verdict

Pure player-to-GM input preservation is **fixed-by-guidance** by majority. The unchanged production prompt rewrote the pure OOC question into an in-fiction recollection action in `0/3` passing samples. The temporary prompt guidance preserved the exact input in `3/3` samples while the other baking contracts stayed `3/3`.

Measured cost: baseline `$0.002478`, guided rerun `$0.002545`, total `$0.005023`.

## Baseline failure shape

Input:

> wait, what do I know about this god again?

Baseline outputs rewrote it as visible character action, for example:

> Rook pauses, furrowing his brow as he tries to recall what he knows of the Hollow Saint.

That violates the baking contract because a player question to the GM becomes fictional character behavior in canonical memory.

## Exact proposed guidance

Replace the current pure-OOC bullet in `bakePlayerAction` with:

```text
- First classify the input as an in-fiction declaration or player-to-GM table talk. Pure player questions or comments addressed to the GM, with no character action, gesture, or spoken words, stay verbatim exactly as typed.
- Rewriting applies only to declarations of what the character does, says, or visibly attempts. Keep game terms, out-of-character commentary, questions to the GM, and player uncertainty out of the canonical action text.
```

This guidance was temporary measurement-only and was reverted before commit; production prompt code is unchanged in this PR.

## Control cases

Under the guided prompt, all existing controls remained `3/3`:

- user's exact hostile-intent example: declared speech preserved, unacted punch stayed unacted, inner suspicion stayed noncanonical
- clean action passthrough: action and character name preserved without first-person leakage
- terse dialogue intent: necklace question preserved

## Harness change

`eval:bake-probe` now accepts `--label`, records every raw output and failure reason, captures measured generation cost, and writes `scripts/bake-probe/results/<label>/results.json` before exiting. The compressed artifacts in this directory preserve the baseline and guided runs.
