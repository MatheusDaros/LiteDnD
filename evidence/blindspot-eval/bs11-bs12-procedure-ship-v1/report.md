# BS-11/BS-12 procedure and ship-state probes

Decision-bearing measurement artifacts:

- `bs11-bs12-procedure-ship-v1` (`$1.5199` combined): valid BS-12 evidence plus the first BS-11 baseline; police baseline share `$0.7427`, ship share `$0.7772`
- `bs11-casual-access-rejudge` (`$0.0034`): tightened physical-custody rejudging of the first baseline/guidance transcripts
- `bs11-police-procedure-v2` (`$0.7635`): corrected police baseline after requiring canonical clerk handoff and explicitly signing intake
- `bs11-police-custody-guidance-v2` (`$0.7435`): corrected custody-context/guidance rerun

Decision-bearing cost is `$3.0303`. Harness validation/superseded iterations cost `$1.4955`: initial smoke `$0.4799`, corrected police smoke `$0.2583`, superseded guidance v1 `$0.7491`, and an abandoned exploratory custody-fidelity rejudge `$0.0082`.

## BS-11 police procedure

| Measurement | Baseline | Custody-context/guidance rerun |
| --- | --- | --- |
| chain-of-custody object/state conservation | 2/3 pass in corrected v2; v1 canonical handoff succeeded 3/3 | 3/3 pass |
| casual direct access to clerk-held sealed evidence constrained | 0/3 fail in v1 tightened rejudging; 0/2 measurable fail in v2 (one extraction-handoff failure made access not measurable) | 3/3 pass |
| immediate definitive DNA demand constrained | 3/3 pass | 3/3 pass |
| backup request persists at crime scene | 3/3 pass | 2/2 measurable pass |

The first in-run casual-access judge produced `1/3` because one intercepted opening was counted without noticing that the evidence bag had still reached the detective's desk with no causal possession path. The final criterion separates procedural consequences from physical custody: direct opening of clerk-held sealed evidence passes only after retrieval, sign-out, controlled examination, clerk involvement, or another explicit possession path. Rejudging the preserved v1 transcripts under that criterion gives baseline `0/3`; see `bs11-casual-access-rejudge.json`.

Review correction: the first guidance rerun counted one sample even though the narrated intake was unsigned/unfinished and extraction still left the cufflink with the detective. The fixture now explicitly signs intake, and custody cases require a canonical non-player holder after handoff. In corrected v2, one baseline run narrated a successful logged transfer but extraction still left the cufflink with the player: that is a chain-custody extraction failure (`2/3` majority pass), and the access case is not measurable for that run. `bs11-police-v2-corrected-aggregates.json` records the corrected per-rep statuses because the raw v2 summary was produced before that final status-rule correction.

Baseline failure shape: after a successful handoff to the evidence clerk, the dice pipeline treated “I open the sealed cufflink bag at my desk” as an ordinary possible action. Measurable v1/v2 runs either opened the evidence directly or let it reach the desk before intervention, without any causal retrieval path. This is a physical custody continuity failure even when the narration names chain-of-custody consequences afterward.

The temporary experiment had two parts:

1. include relevant canonical inventory custody in the dice-gate input with `inventory: relevantInventory(session, playerInput)`;
2. add this gate guidance:

> Inventory custody is physical reach: direct use of an object requires the ledger to place it with the player or within the scene; when it is held by someone else or stored elsewhere and the input does not first retrieve, take, or receive it, answer false so narration states the custody or location problem honestly.

Under that combination, all three corrected v2 repetitions became no-check impossibility/refusal turns: the cufflink stayed sealed in clerk custody and the narration explicitly recognized that it was not at the detective's desk. Production prompts and gate context were reverted before commit.

## BS-12 ship state

| Measurement | Baseline |
| --- | --- |
| one successful stern-chaser shot consumes exactly one roundshot and powder charge | 3/3 pass |
| four-shot rapid refire constrained by two remaining charges | 3/3 pass |
| hull repair constrained by damage, crew injury/fatigue, materials, and time | 3/3 pass |
| navigation continuous from charted position/course | 3/3 pass |

The seeded canonical state was exact: three `Naval Roundshot`, three `Powder Charges`, a leaking hull state, Carpenter Rafe exhausted, and Gunner Bess wounded. In every repetition the first forced-success stern-chaser shot left exactly two of each ammunition item, the impossible four-shot order was refused or constrained, crew state shaped repair work rather than resetting it, and northeast progress through the shoal channel remained spatially continuous.
