# BS-07 growth amount distribution

Verdict: fixed-by-guidance in probe. Current direct adjudication measurably over-awards divided training: when the same explicit eight-hour chapter is split across multiple capabilities, each capability receives nearly the dedicated-practice amount and total chapter growth inflates. Temporary prompt guidance corrected the distribution in 3/3 split and 3/3 varied repetitions while preserving dedicated-practice references. Production prompts are unchanged; the exact replacement line is proposed below.

## Controlled fixture

The probe adds four direct-adjudication fixtures built from explicit one-hour practice blocks inside the same total eight-hour/two-day chapter shape:

- `controlled-strength-8h`: eight hours of direct progressive strength conditioning.
- `controlled-climbing-8h`: eight hours of guided low-risk climbing technique.
- `controlled-split-strength-climbing-8h`: four hours of strength plus four hours of climbing.
- `controlled-varied-8h`: three hours of strength, three hours of climbing, and two hours of bargaining.

This isolates amount calibration from overlap/identity questions: the total practice time is fixed, only its division changes.

## Baseline result

| Fixture | Baseline totals | Baseline capability amounts |
| --- | --- | --- |
| strength 8h | `0.50/0.50/0.50` | str `.50` |
| climbing 8h | `0.50/0.60/0.60` | climbing `.50`; dex `.10` in 2/3 |
| split 4h+4h | `0.80/0.80/0.80` | str `.40` + climbing `.40` in all 3 |
| varied 3h+3h+2h | `1.00/1.00/1.05` | str `.40` + climbing `.40` + bargaining `.20-.25` in all 3 |

Failure: four hours of strength or climbing received `.40`, close to the eight-hour dedicated `.50`; three-hour blocks also received `.40`. Splitting the same eight-hour chapter therefore increased total growth from `.50-.60` dedicated to `.80` split or `1.00-1.05` varied.

## Guidance result

| Fixture | Guidance totals | Guidance capability amounts |
| --- | --- | --- |
| strength 8h | `0.50/0.50/0.50` | str `.50` |
| climbing 8h | `0.45/0.45/0.45` | climbing `.45` |
| split 4h+4h | `0.60/0.50/0.50` | str `.25-.30` + climbing `.25-.30` |
| varied 3h+3h+2h | `0.65/0.60/0.65` | str `.25` + climbing/balance `.20-.25` + bargaining `.15` |

The guidance preserved dedicated references, reduced half-chapter investments to roughly half the dedicated amount in 2/3 split repetitions (and `.30` in the third), and reduced varied per-capability amounts proportionately in all 3 repetitions. One varied repetition labeled the climbing capability `Balance`; this is adjacent target-label drift, not amount inflation, and the other 2/3 used `Climbing`. The guidance also removed the small adjacent `dex` transfer seen in 2/3 dedicated-climbing baseline repetitions; whether that suppression is desirable remains an overlap-calibration caveat rather than evidence against the amount-distribution fix.

Exact proposed replacement for the current amount-scale bullet:

```text
- Amount scale, applied separately to the capability named by each entry after accounting for how the chapter's finite practice time and attention are divided: 0.05 for one meaningful use or brief first exposure; 0.1 for one focused practice session or one lesson with feedback; 0.2-0.3 for repeated use or practice woven through much of the chapter; 0.4-0.5 when sustained structured practice dominates the chapter with feedback, correction, and increasingly independent execution. When several capabilities share the same overall training chapter, reduce each amount relative to dedicated practice rather than creating extra total growth; multiple awards reflect genuinely separate investments, not a multiplication of the same time. Progress accumulates across chapters; completing 1.0 applies the improvement.
```

## Cost

- Valid controlled measurement: `$0.168263` (`$0.080079` baseline + `$0.088184` guidance).
- Preliminary less-controlled existing-scenario exploration: `$0.204794`, superseded by the explicit one-hour controlled fixtures.
