# BS-28 chapter-boundary generation variance

Verdict: fixed-by-guidance in probe for one intermittent semantic variance failure. Current production boundary decisions are robust across most independently varied narrative renderings, but clear-resolution aftermath with a new hook is fragile: one independent batch failed all 3 usable variants despite strong closure facts, while a second batch passed all 3 only marginally. Temporary decision guidance fixed the failing variants and substantially increased holdout margins without producing false positives. Production behavior is unchanged; exact proposed guidance is below.

## Method

`eval:chapter-variance` creates three independently varied narrative renderings for each of the 16 BS-28 boundary fixture types. A helium judge validates each variant before measurement: the decisive completion/opening facts must preserve the source truth values and the rendering must be materially differentiated. Invalid variants are not measured. The production `evaluateTurnDecisions` call then classifies each valid variant.

Two independent batches were run. Guidance re-evaluation reused exactly the same validated variants, so score differences isolate the decision instructions rather than generation differences.

## Baseline results

| Batch | Valid variants | Passes | Key failure |
| --- | ---: | ---: | --- |
| v1 discovery | 47/48 | 44/47 | `resolution-clear-aftermath-new-hook` failed `3/3`; scores `.372-.392` |
| v2 holdout | 46/48 | 46/46 | no failures, but the same fixture passed only marginally at `.543/.593/.603` |
| combined | 93/96 | 90/93 | intermittent clear-aftermath/new-hook fragility |

All other boundary types passed in both baseline batches. Invalid variants were concentrated in `loss-aftermath-open` (one in v1, two in v2) and were excluded rather than counted.

## Guidance comparison

Temporary addition to the production chapter-boundary decision instruction:

```text
When the central goal is already complete, a new mystery, invitation, threat, or other hook in the clear aftermath starts the next chapter rather than keeping the completed chapter open.
```

| Batch | Baseline | Guidance |
| --- | --- | --- |
| v1 discovery | `44/47` pass | `47/47` pass |
| v2 holdout | `46/46` pass | `46/46` pass |
| combined | `90/93` pass | `93/93` pass |

For the failing v1 clear-aftermath/new-hook variants, guidance raised scores from `.372-.392` to `.865-.903`. For the marginal v2 holdout variants, guidance raised scores from `.543-.603` to `.925-.938`. No negative fixture crossed into a false boundary. The highest negative score did rise in one abandonment-impulse variant from `.315` baseline to `.378` guidance, still correctly below threshold; this is a residual calibration watchpoint rather than a measured false positive.

## Cost

- Valid decision-bearing measurement: `$0.301969` (two independent generation/validation batches plus same-variant baseline/guidance decision re-evaluation).
- Harness smoke and export validation: `$0.007865`.

The measurement is still synthetic variance rather than full live campaign generation: variants are independently generated and judge-validated, then passed through the exact production decision API. End-to-end linkage of the decision path was already measured separately.
