# BS-28 chapter-boundary generation variance

Verdict: fixed-by-guidance in probe for one intermittent semantic variance failure. Current production boundary decisions are robust across most independently varied narrative renderings, but clear-resolution aftermath with a new hook is fragile: the strict discovery batch failed all 3 usable variants despite strong closure facts, while the independent holdout batch passed all 3 only marginally. Temporary decision guidance fixed the failing variants and substantially increased holdout margins without producing false positives. Production behavior is unchanged; exact proposed guidance is below.

## Method

`eval:chapter-variance` creates three independently varied narrative renderings for each of the 16 BS-28 boundary fixture types. A helium judge validates each variant before measurement: decisive completion/opening facts must preserve the source truth values, the rendering must be materially differentiated, and the prose must stay in-fiction rather than naming chapters/arcs/expected boundaries. Invalid variants are not measured. The production `evaluateTurnDecisions` call then classifies each valid variant; degraded or scoreless decisions are not counted as classifications.

Two independent generation batches were run. Guidance re-evaluation reused exactly the same validated variants, so score differences isolate the decision instructions rather than generation differences.

The `*-strict-*` artifacts are authoritative. Earlier loose-validation artifacts are retained only as superseded lineage because two discovery positive variants used explicit chapter-closure meta-language; those rows are excluded from the corrected verdict.

## Baseline results

| Batch | Valid variants | Passes | Key failure |
| --- | ---: | ---: | --- |
| v1 strict discovery | 45/48 | 42/45 | `resolution-clear-aftermath-new-hook` failed `3/3`; scores `.372-.392` |
| v2 strict holdout | 46/48 | 46/46 | no failures, but the same fixture passed only marginally at `.543/.593/.603` |
| combined | 91/96 | 88/91 | intermittent clear-aftermath/new-hook fragility |

All other boundary types passed in both strict baseline batches. Invalid variants were concentrated in `loss-aftermath-open` (one in v1, two in v2), plus two positive v1 variants rejected by strict in-fiction validation (`conflict-resolved` v3 and `loss-arc-closed` v3). Invalid rows were excluded rather than counted.

## Guidance comparison

Temporary addition to the production chapter-boundary decision instruction:

```text
When the central goal is already complete, a new mystery, invitation, threat, or other hook in the clear aftermath starts the next chapter rather than keeping the completed chapter open.
```

| Batch | Baseline | Guidance |
| --- | --- | --- |
| v1 strict discovery | `42/45` pass | `45/45` pass |
| v2 strict holdout | `46/46` pass | `46/46` pass |
| combined | `88/91` pass | `91/91` pass |

For the failing v1 clear-aftermath/new-hook variants, guidance raised scores from `.372-.392` to `.865-.903`. For the marginal v2 holdout variants, guidance raised scores from `.543-.603` to `.925-.938`. No negative fixture crossed into a false boundary. The highest negative score did rise in one abandonment-impulse variant from `.315` baseline to `.378` guidance, still correctly below threshold; this is a residual calibration watchpoint rather than a measured false positive.

## Cost

- Corrected evidence lineage: `$0.547167` — original generation/validation batches `$0.296507`, strict semantic revalidation plus baseline decision re-evaluation `$0.245314`, strict guidance decision re-evaluation `$0.005345`.
- Superseded loose same-variant guidance re-evaluation: `$0.005462`.
- Harness smoke and export validation: `$0.007865`.

The measurement is still synthetic variance rather than full live campaign generation: variants are independently generated and judge-validated, then passed through the exact production decision API. End-to-end linkage of the decision path was already measured separately.
