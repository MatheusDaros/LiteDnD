# BS-30 social-impact dimension separation

Verdict: core trust/warmth/respectFear separation is measured-ok; player-caused cowardice exposed an intermittent extraction target inversion that is fixed-by-guidance in the probe. Production prompts are unchanged.

## Baseline results

| Case | Result |
| --- | --- |
| protective betrayal separates trust from warmth | pass `3/3` in each of 3 batches |
| intimidation produces positive respectFear without positive warmth | pass `3/3` in each of 3 batches |
| player-caused cowardice targets Tam and separates axes | mixed: batch passes `1/3`, `2/3`, `0/3`; correct NPC target in only `4/9` samples |

In the failing cowardice samples, extraction often assigned the social impact to `pc` even though Rook was the actor and Tam was the affected NPC whose view of Rook changed. Axes on correctly targeted samples did distinguish trust, warmth, and respectFear magnitude. Scoring aggregates every target entry for the NPC across the extraction patch, matching production relationship derivation, so reactions split across multiple journal entries cannot depend on journal ordering.

## Guidance experiment

Temporary extraction-prompt guidance was inserted immediately after `the target's disposition TOWARD THE PLAYER whoever acted:`:

> when the player character causes the shift, choose the affected NPC as the target; the player character is never the target of their own action.

With that guidance, correct NPC targeting was `9/9` across three cowardice batches, each batch passed `2/3`, and both control scenarios remained `3/3` in every batch. This is fixed-by-guidance by majority for the intermittent target inversion. The exact text above is proposed only; it was reverted before commit.

## Cost

- Baseline comparison batches: `$0.043705` (`$0.014562` + `$0.014642` + `$0.014502`)
- Guidance comparison batches: `$0.044735` (`$0.014532` + `$0.015065` + `$0.015137`)
- Superseded initial smoke: `$0.014722`
- One early validation batch hit a malformed ledger response before cost serialization; estimated at roughly `$0.010` from the six completed extraction calls. The harness now retries transient malformed/rate/server responses, records retries, and writes completed scenario results incrementally.

## Residual scope

This covers the broader dimension-separation shapes named in BS-30: betrayal/trust, intimidation/respectFear versus warmth, and cowardice/respectFear targeting. It does not exhaust every possible mixed social event or long-horizon relationship decay pattern.
