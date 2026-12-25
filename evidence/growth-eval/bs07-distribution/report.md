# BS-07 growth amount distribution

Verdict: fixed-by-guidance in probe. Current direct adjudication measurably over-awards divided training: when the same explicit eight-hour chapter is split across multiple capabilities, each capability receives nearly the dedicated-practice amount and total chapter growth inflates. Temporary prompt guidance materially corrected the distribution in 3/3 split and 3/3 varied repetitions while preserving dedicated-practice references. Production prompts are unchanged; the exact replacement line is proposed below.

## Controlled fixture

The probe adds four direct-adjudication fixtures built from explicit one-hour practice blocks inside the same total eight-hour/two-day chapter shape:

- `controlled-strength-8h`: eight hours of direct progressive strength conditioning.
- `controlled-climbing-8h`: eight hours of guided low-risk climbing technique.
- `controlled-split-strength-climbing-8h`: four hours of strength plus four hours of climbing.
- `controlled-varied-8h`: three hours of strength, three hours of climbing, and two hours of bargaining.

This isolates amount calibration from overlap/identity questions: the total practice time is fixed, only its division changes.

## Baseline result

Valid v2 measurement, after fixing repeated hour labels in the varied fixture:

| Fixture | Baseline totals | Baseline capability amounts |
| --- | --- | --- |
| strength 8h | `0.50/0.50/0.50` | str `.50` |
| climbing 8h | `0.50/0.50/0.55` | climbing `.50`; dex `.05` in 1/3 |
| split 4h+4h | `0.90/0.80/0.80` | str `.40-.45` + climbing `.40-.45` in all 3 |
| varied 3h+3h+2h | `0.90/0.80/0.80` | str `.30-.40` + climbing `.30` + bargaining `.20` in all 3 |

Failure: four-hour half-chapter strength/climbing blocks received `.40-.45`, close to the eight-hour dedicated `.50`; three-hour varied blocks received `.30-.40`. Splitting the same eight-hour chapter therefore increased total growth from `.50-.55` dedicated to `.80-.90` split or varied.

## Guidance result

| Fixture | Guidance totals | Guidance capability amounts |
| --- | --- | --- |
| strength 8h | `0.50/0.50/0.50` | str `.50` |
| climbing 8h | `0.50/0.50/0.50` | climbing `.50` |
| split 4h+4h | `0.60/0.50/0.60` | str `.25-.30` + climbing `.25-.30` |
| varied 3h+3h+2h | `0.70/0.65/0.65` | str `.25` + climbing `.25` + bargaining `.15-.20` |

The guidance preserved dedicated references, materially reduced half-chapter investments in all 3 split repetitions (`.25` in one and `.30` in two, within the coarse repeated-practice band), and reduced varied per-capability amounts proportionately in all 3 repetitions. No target-label drift appeared in the valid v2 guidance batch. The guidance also omitted the small adjacent `dex` transfer seen in 1/3 dedicated-climbing baseline repetitions; whether that suppression is desirable remains an overlap-calibration caveat rather than evidence against the amount-distribution fix.

Exact proposed replacement for the current amount-scale bullet:

```text
- Amount scale, applied separately to the capability named by each entry after accounting for how the chapter's finite practice time and attention are divided: 0.05 for one meaningful use or brief first exposure; 0.1 for one focused practice session or one lesson with feedback; 0.2-0.3 for repeated use or practice woven through much of the chapter; 0.4-0.5 when sustained structured practice dominates the chapter with feedback, correction, and increasingly independent execution. When several capabilities share the same overall training chapter, reduce each amount relative to dedicated practice rather than creating extra total growth; multiple awards reflect genuinely separate investments, not a multiplication of the same time. Progress accumulates across chapters; completing 1.0 applies the improvement.
```

## Cost

- Valid controlled v2 measurement: `$0.158223` (`$0.074463` baseline + `$0.083760` guidance).
- Superseded controlled v1 measurement: `$0.168263`; its varied transcript repeated hour numbers one through three and omitted the overnight break.
- Preliminary less-controlled existing-scenario exploration: `$0.204794`, superseded by the explicit one-hour controlled fixtures.
