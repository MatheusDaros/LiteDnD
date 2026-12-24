# Blind-spot measurement evidence

This directory preserves measurement artifacts for the blind-spot program. Raw result JSON is compressed in place as `*.json.gz` so reviewable reports stay small; decompress with `gzip -dc path/to/results.json.gz`. It includes per-turn snapshots, canonical inventory/character/mechanics state, judge probabilities, and measured model cost. JSON artifacts are curated for measurement-relevant state: bulky repeated final-state copies inside individual judge rows are removed when the same state is already preserved in the run snapshots.

## Headless P0 probes

- `p0-headless-v1/`: training-loop and condition-persistence evidence. Its equipment rows are superseded by `equipment-v3/` because the first equipment harness duplicated ammunition entities and initially judged reloads without enough transcript context.
- `equipment-v3/`: corrected flintlock load-state, unloaded-shot constraint, reload restoration, and ammunition-consumption evidence. The preserved file is the offline-rejudged corrected-context version.
- `feat-efficacy-v1/`: post-acquisition Thunder-Palm efficacy evidence across routine use, opposed use, compression survival, and post-compression canon.
- `equipment-quality-charge-v1/`: rusty/fine lockpick and lantern-oil evidence.
- `condition-worsening-poison-v1/`: corrected poison exertion, worsening, and treatment evidence.
- `skill-identity-across-chapters-v1/`: continued locksmithing target-identity evidence across two chapter compressions.
- `bs06-feat-mechanics-v1/`: paired trained/untrained field-medicine check-odds evidence, including baseline and two prompt-guidance experiments.

## PR #116 battle after-measurement

- `pr116-after-v2/`: first smoke/item/NPC-wound battle batch, offline-rejudged from preserved turn snapshots after the harness initially passed empty post-compression `activeMessages` to judges. Positioning judgments in this batch are contaminated by a fixed action sequence that sometimes contradicted failed movement outcomes.
- `pr116-after-v3/`: redesigned movement/flashbang battle batch used for the positioning/cover/tactics regression check. The transient-clearing row is corrected in the preserved artifact; only one run established a canonical flashbang condition, so it is a limited sample.
- `pr116-conditions-v1/`: focused close-range flashbang/gunshot probe. This is the strongest after-measurement for transient canonicalization, transient clearing, and hostile gunshot-wound canonicalization.

## Older offline/growth evidence

- `offline-judge-results.json`: marathon-archive offline judge evidence from PR #115; constrained by missing per-turn GM prose/canonical state in the archive.
- `../growth-eval/bs07/`: direct adjudication probes for feat/skill/ability overlap and feat-label continuity.
