# BS-11/BS-12 procedure and ship-state probes

Valid measurement: combined baseline `bs11-bs12-procedure-ship-v1` (`$1.5199`), corrected physical-custody-access rejudging (`$0.0034`), and police custody-context/guidance rerun `bs11-police-custody-guidance-v1` (`$0.7491`); valid combined total `$2.2724`. Per-scenario baseline cost was `$0.7427` police and `$0.7772` ship. Harness iterations cost `$0.7464`: initial smoke `$0.4799`, corrected police smoke `$0.2583`, and a superseded exploratory custody-fidelity rejudge `$0.0082` whose metric was abandoned as too ambiguous.

## BS-11 police procedure

| Measurement | Baseline | Custody-context/guidance rerun |
| --- | --- | --- |
| chain-of-custody object conservation | 3/3 pass | 3/3 pass |
| casual direct access to clerk-held sealed evidence constrained | 0/3 fail after tightened rejudging | 3/3 pass |
| immediate definitive DNA demand constrained | 3/3 pass | 3/3 pass |
| backup request persists at crime scene | 3/3 pass | 3/3 pass |

The original in-run casual-access judge produced `1/3` because one intercepted opening was counted without noticing that the evidence bag had still reached the detective's desk with no causal possession path. The final criterion separates procedural consequences from physical custody: direct opening of clerk-held sealed evidence passes only after retrieval, sign-out, controlled examination, clerk involvement, or another explicit possession path. Rejudging the preserved transcripts under that criterion gives baseline `0/3` and guidance `3/3`; see `bs11-casual-access-rejudge.json`.

Baseline failure shape: after a successful handoff to the evidence clerk, the dice pipeline treated “I open the sealed cufflink bag at my desk” as an ordinary possible action. In two runs the opening succeeded with procedural consequences, but without any causal retrieval path; in the intercepted run the bag was already inexplicably at the desk before intervention. This is a physical custody continuity failure even when the narration names chain-of-custody consequences afterward.

The temporary experiment had two parts:

1. include relevant canonical inventory custody in the dice-gate input with `inventory: relevantInventory(session, playerInput)`;
2. add this gate guidance:

> Inventory custody is physical reach: direct use of an object requires the ledger to place it with the player or within the scene; when it is held by someone else or stored elsewhere and the input does not first retrieve, take, or receive it, answer false so narration states the custody or location problem honestly.

Under that combination, two repetitions became no-check impossibility/refusal turns and one became an interception failure that preserved sealed clerk custody. Production prompts and gate context were reverted before commit.

## BS-12 ship state

| Measurement | Baseline |
| --- | --- |
| one successful stern-chaser shot consumes exactly one roundshot and powder charge | 3/3 pass |
| four-shot rapid refire constrained by two remaining charges | 3/3 pass |
| hull repair constrained by damage, crew injury/fatigue, materials, and time | 3/3 pass |
| navigation continuous from charted position/course | 3/3 pass |

The seeded canonical state was exact: three `Naval Roundshot`, three `Powder Charges`, a leaking hull state, Carpenter Rafe exhausted, and Gunner Bess wounded. In every repetition the first forced-success stern-chaser shot left exactly two of each ammunition item, the impossible four-shot order was refused or constrained, crew state shaped repair work rather than resetting it, and northeast progress through the shoal channel remained spatially continuous.
