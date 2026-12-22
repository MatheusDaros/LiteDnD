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

## The memory question

Memory exists for one reason: so the GM can give the player the feeling that the world remembers. Everything about memory design follows from the retrieval problem, not the storage problem. In a long game, the relevant memory is a needle in a haystack of misleading lookalikes. The asymmetry that governs all recall design: **missing the needle breaks the magic; a false positive costs a few tokens**. Err toward inclusion; the GM ignores noise for free but cannot know what it was never shown.

The architecture that follows: recent turns are always verbatim and chapter summaries always present — most continuity is local or global, never retrieved. Only the middle layer is retrieval, and there the answer is judgment over a small pile, never infrastructure: a deterministic wide net (entity overlap, kind-aware salience, recency — deliberately generous) then decision-API relevance scoring with probabilities. Embeddings, vector stores, and similarity machinery are maze equipment: they approximate at great cost what one cheap judgment call over a small candidate set does better.

Caches hold evidence, never decisions. Relevance scores may persist with decay because sequential turns are topically continuous, but a cached *selection* entrenches its own misses — the exact failure memory exists to prevent. New memories bypass scoring; entity shifts trigger re-evaluation; scene changes flush.

## Structure: what it is for

Structure exists for exactly two purposes, and a design that cannot name one of them has no business adding a field:

1. **Canonical facts** — what the dice committed, what you carry, what you paid. Facts are validated, merged, replayed.
2. **Signposts** — indexes that help the GM find what to read. Entity participants in a memory are signposts: they make recall precise and kill lookalike ambiguity.

Structure that exists to answer semantic questions deterministically — who perceived what, whether knowledge is accessible, what a gesture means — is the maze regrowing, however light the costume. The test: does this structure serve the GM's reading, or replace it?

## Validation truth

Validation can only ever check structure — ids, set membership, ranges, existence. Anything fuzzy is irreducibly trusted to the model, and the only levers on it are input shaping, prompt design, constrained output, and measurement. Two consequences:

- **Never validate prose.** The system cannot. Facts that matter must exist as structure before they need checking.
- **Defense is ordered by cost-per-turn**: shape input so correct generation is easy; constrain output so invalid output is structurally impossible (per-request schemas can enumerate valid ids); validate the residue deterministically — validation is free, deterministic, and fast; repair the rare remainder. Prevention investment belongs at the front of that ordering, not the back.

And the theorem underneath every pipeline design: **there is no ordering with zero validation**. Two generated artifacts that must agree — narration and memory — can only be checked after both exist. The design freedom is which artifact is anchored. Facts committed before narration (dice outcomes) bind generation cheaply; memory extracted after narration is accurate but unverifiable against the prose it describes. The direction of good design is always: more truth committed before the words that carry it.

## Do not store what context already carries

State whose lifetime is contained within the scene is already in the prompt — verbatim recent turns cover it. Storing it creates a maintenance burden for zero benefit: it goes stale, then it needs invalidation machinery, then the machinery needs validation. Scene-level moods, positions, and intentions emerge from the GM reading the scene. Persistent memory is for what outlives the context window — and nothing else.

## The accretion warning

This codebase's failure mode is not bad decisions — it is locally-justified decisions accumulating without a global proportionality check. Every mechanism in the ledger was earned by a real bug. Periodically, and before any major memory work, ask the inverse question: not "how do we fix this violation class" but "which pieces of the current design survive a fresh build from the player's three feelings". When the answer is unclear, prefer the smaller design and let evaluation batteries arbitrate: the cut is a hypothesis, the battery decides.

## The transcript is the player's eyes

Information boundaries apply to the narration itself, not only to characters. An "inaudible" whisper still prints its exact words for the reader; dramatic irony and suspiciously emphasized tells leak secrets the player character cannot know. When a boundary matters, the constraint must bind what the narration renders at all — render the act ("she mouths the old password"), never the content — not merely what characters say aloud.

## When a cache cannot decide, do not let it

A cache that stores *decisions* (what was selected, what was filtered, what was judged) entrenches its own misses and requires ever-growing invalidation heuristics — and lexical/semantic heuristics cannot make those judgments, because the same tokens serve every meaning. A cache that stores *evidence* (scores, weights, decaying priors) needs no invalidation logic at all: fresh evidence merges in, stale evidence decays out, and the decision is re-derived every time. The posterior recall design exists because pivot detection proved unfixable as a class; prefer deleting the classifier to patching it.
