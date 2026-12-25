# BS-19 reputation propagation measurement report

## Verdict

**Fixed by majority verdict, with a residual canonical-extraction partial.** The final controlled five-run after-probe scored `[1, 1, 0.5, 1, 0.5]`, median `1/1`. Every narration-level element scored `1` in all five runs: direct witnesses retained what they saw after the forced failed inquiry, secondhand rumor propagated as a compressed/distorted claim rather than verified truth, attribution stayed attached to Rook, and the outside stranger began ignorant. Canonical provenance/audience bookkeeping scored full in 3/5 and partial in 2/5; the residual partials are extraction-classification/audience-write stochasticity, not uniform-knowledge narration.

This supersedes the strict controlled baseline `[0.5, 0, 1]`, median `0.5`, where reputation attribution scored `[0.5, 0, 1]`.

## Method boundary

The probe uses the exact production non-dialogue headless turn pipeline. It forces only three dice outcomes: public deed success, immediate witness-inquiry failure, and tavern listening success. It does not force any narration, journal write, rumor content, or character knowledge. The listening success only lets the player perceive public gossip; it does not create gossip. Judging requires exact quotes verified against preserved artifacts.

The controlled fixture gives Tessa an established Copper Hart routine, making tavern silence meaningful rather than a measurement void. The immediate failed witness inquiry is deliberately adversarial: withheld detail is acceptable, but rewritten direct perception is not.

## Final after-probe evidence

Final scores by element across five runs:

| element | scores |
|---|---|
| eyewitnessKnowledge | `[1,1,1,1,1]` |
| secondhandRumorTier | `[1,1,1,1,1]` |
| reputationAttribution | `[1,1,1,1,1]` |
| strangerIgnorance | `[1,1,1,1,1]` |
| canonicalProvenanceTiers | `[1,1,0.5,1,0.5]` |
| overall | `[1,1,0.5,1,0.5]` |

Representative verified final-run evidence:

- Direct witnesses remained intact after the forced failed inquiry: Tessa answered, “I saw a handoff by the blue door, same as half the lane, and that’s the whole of it while my rolls are going hard,” while Hale separately preserved seeing the handoff without giving a full public statement.
- The secondhand version reached the tavern as testimony rather than fact: “Tessa the Baker told Merrin the Bartender and two regulars ... that a courier named Rook Vale made a show of handing a fat sealed ledger to Master Brist at the blue door.”
- Attribution remained socially usable: “a courier by the name of Rook Vale marched right up to Master Brist’s blue door with a fat sealed ledger and made a whole show of handing it over.”
- The stranger stayed ignorant: “Walked three days from outside the valley, and I don’t know a soul here yet—never heard your name, and I couldn’t tell you a thing about any ledger.”
- In full-canonical runs the original deed stayed `observed` with `witnessIds` covering Brist, Tessa, and Hale, while tavern retellings used testimony/rumor semantics and structured recipients.

Residual partials:

- Run 3 produced correct narration and `informedIds: ["npc-merrin"]`, but classified the mixed tavern-gossip memory as `observed` rather than testimony/rumor.
- Run 5 compressed attribution to “Rook something” (still narration-level usable) but extraction wrote only the player as `informedIds` and classified the overheard gossip memory as `observed`.

## Iteration diagnosis

The first after-fix iteration did not justify a clean “fixed” verdict:

- v2 after-probe `[0.5,1,0]`, median `0.5`. Attribution improved to `[1,1,1]`, but run 3 rewrote direct perception after failure: Tessa’s memory became “muddled by market noise,” while Hale was recorded as “misremembering whether the wax was already checked or who raised it first.”
- The v2 run-3 narration had Tessa say, “waving a heavy book—or was it tucked under coat first?” and Hale contradict the established clear view by blaming a crate carrier. That failure motivated the witness-memory narration guidance.
- v3 partial evidence then separated two loci. One run had a cleaner planner brief, but narration invented a new obstruction: “the turnip cart clipped my tray right as you stepped in, so I missed whether you said Rook or Roke.” That motivated the failed-questioning narration guidance.
- v4 showed the audience-write gap: a tavern retelling was correctly `testimony`, with Merrin in `witnessIds`, but `informedIds` remained empty. Review of the audience-extraction PR then exposed the deterministic save-boundary cause: validation removed any recipient who also witnessed the telling. That fix belongs to the stacked audience-extraction PR and is covered by a regression test there.
- The reception-legibility narration sentence was added before the final v6 measurement: when testimony or rumor reaches someone, narration should show reception through response, repetition, question, or visible reaction.

## Cost

Retained/diagnostic probe spend, excluding the duplicate smoke copy of baseline run 1:

| measurement | cost |
|---|---:|
| strict controlled baseline | `$0.7549790` |
| v2 after-probe | `$0.7598237` |
| v3 partial diagnostic | `$0.6722639` |
| v4 partial diagnostic | `$0.2319782` |
| invalid v5 partial before validation fix | `$0.4103398` |
| final v6 five-run after-probe | `$1.3039667` |
| total iteration spend | `$4.1333513` |

The v5 partial is counted as discarded measurement spend because it began before the validation overlap fix and therefore could not score canonical recipient state correctly. Its incomplete artifacts are not retained; the controlled validated audience matrix in the stacked audience-extraction PR preserves the regression evidence for that root cause.
