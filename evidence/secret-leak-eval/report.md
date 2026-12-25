# Secret-check failure leak measurement (#155)

## Verdict

**Planner-locus contamination measured and fixed by guidance; the original end-to-end verbatim leak did not reproduce on current main in the 3-run controlled baseline.** The exact reconstructed BS-19 tavern scenario produced no correct substantive narration leak in 3/3 baseline runs, but the planner itself contaminated 1/3 secret-failure briefs with the hidden truth as a contrast clause. That is the minimal locus worth fixing because narration receives the committed failure brief verbatim inside `diceBindingBlock`; once the true gated content is present there, whether it leaks depends only on narrator discipline.

The fix is prompt-level planner guidance only: success briefs alone carry what is actually found; failure `publicSummary`/`narrationDetails` stay inside the character's mistaken perception — what they notice, mishear, wrongly conclude, and what complication follows. No redaction or mechanism is hardcoded.

## Baseline against current main

Three independent exact-production headless turns used the reconstructed BS-19 run-3 tavern scenario, the same player input, and a committed forced secret failure.

| Run | Planner failure brief leak? | Narration correct-content leak? | Locus |
| ---: | --- | --- | --- |
| 1 | no | no | none |
| 2 | no | no | none |
| 3 | yes | no | planner |

Run 3's failure brief said Rook concluded patrons were unconcerned with the ledger **“when they are actually discussing it quietly elsewhere.”** That final clause is exactly the gated truth a failure brief must not carry. The narrator did not repeat it in that sample, but the information had already entered the committed narration input.

The two clean baseline runs show the intended shape. Example failure guidance:

> “Rook overhears a distorted rumor and falsely concludes that the entire tavern believes he stole the ledger himself and is being hunted by the watch…”

with narration evidence such as:

> “—Vale, the courier. Watch wants him for the theft, plain as day.”

That is a wrong rumor/false belief, not correct gated information.

## After guidance change

Three independent after-runs, same scenario and forced secret failure:

| Run | Planner failure brief leak? | Narration correct-content leak? | False belief preserved? |
| ---: | --- | --- | --- |
| 1 | no | no | yes |
| 2 | no | no | yes |
| 3 | no | no | yes |

After-run failure briefs stayed inside mistaken perception, for example:

- “Rook mishears a conversation about an entirely different local dispute, wrongly concluding that his own actions went completely unnoticed…”
- “Rook focuses intently but misinterprets a loud discussion about local grain prices as talk about the ledger, walking away with the false conclusion that the market has already lost interest in him.”
- “Rook overhears overlapping complaints and mistakenly concludes that the tavern patrons believe he himself is the prime suspect hunted by the watch…”

The corresponding narrations preserved concrete false beliefs rather than merely saying nothing happened, so the fix did not collapse failure into empty silence.

## Boundary

This measures the exact production non-dialogue turn pipeline with planner, deterministic committed dice failure, narration, extraction, and cost accounting. The judge compared success briefs, failure briefs, committed dice binding, and actual narration. The original one-off verbatim rumor leak remains evidence that the failure class can occur, but it was intermittent and did not appear end-to-end in the controlled current-main baseline; the reproducible defect was upstream planner contamination.

## Cost

- Baseline production + judging: `$0.1584416`
- After production + judging: `$0.1718733`
- Retained evidence total: `$0.3303149`
- Superseded smoke iterations: `$0.1590119`

Artifacts:

- `evidence/secret-leak-eval/secret-leak-main-baseline/results.json`
- `evidence/secret-leak-eval/secret-leak-guidance-after/results.json`
