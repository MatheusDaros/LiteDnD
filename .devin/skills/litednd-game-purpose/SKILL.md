---
name: litednd-game-purpose
description: "Use whenever making any design, architecture, prompt, or feature decision in LiteDnD. States what the game is FOR and the reasoning frame every decision must pass through — read before judging trade-offs, not just when editing prompts or state."
---

# What LiteDnD is for

LiteDnD is a tabletop RPG where **the LLM is the Game Master**. Not an assistant to a rules engine, not a prose generator decorating a state machine — the GM. The product exists to give one player the depth of a human-GMed tabletop session with none of the bookkeeping: no character sheet management, no world database, no setup burden. One prompt for the world, one for the character, then play.

Everything in the codebase serves one of two roles, and every design decision must know which role it is touching:

**The GM's judgment — belongs to the model.** Anything a human GM would decide by reading the table: what an act means to this NPC, how hard this check is in these circumstances, whether a repeated gesture still carries weight, what complications follow a failure, how the world reacts. The engineering job for judgment is to *feed the model the context it needs and get out of the way*. If a decision is contextual, the correct design is broad guidance plus rich context — never a fixed rule that re-decides afterward. A deterministic transformation of model output is only ever correct for mechanically verifiable facts.

**The table's facts — belongs to deterministic code.** Canonical state (inventory, locations, knowledge, journals), dice mechanics once committed, validation of what the model proposes, crash/reload idempotency. Facts must be exact, replayable, and never drift — because the GM's judgment is only as good as the facts it reads.

## Questions to ask before any mechanism

1. **Is this a fact or a judgment?** Facts get machinery; judgment gets context. Encoding judgment as mechanism is the original sin of this codebase — it produced permanent-failure dice, novelty decay that never recovers, and fixed witness weightings.
2. **What consumes this?** A schema field, prompt instruction, or pipeline value with no named consumer is dead weight that costs model attention and invites circular justification.
3. **The second time, the tenth time, after a month?** Deterministic logic designed for the single instance is a latent bug.
4. **Does this make the GM better or replace it?** The planner's difficulty assessment, extraction's impact magnitudes, narration's expression of agendas — these are GM judgment. The right investment is context quality (what the model can see), not outcome constraints.
5. **Would a human GM find this natural?** The player's experience should feel like a table with a great GM: consistent world, remembered promises, NPCs with their own lives, meaningful consequences. Mechanisms that produce artifacts no table would have (seed-shopping, permanent failure by exact wording) are design failures even when "correct."

## The player's experience is the test

Before shipping, ask what the player feels: consistency (the world remembers), agency (their choices matter), fairness (dice mean something), immersion (no mechanical artifacts leaking into fiction). A feature that is technically correct but produces a moment of "that's not what happened" or "that's unfair" is wrong.
