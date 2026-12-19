---
name: litednd-product-architecture
description: "Use whenever changing LiteDnD persistence, migration, ledger/state architecture, model extraction, or prompt pipelines. Captures pre-release product constraints, local-first scope, and validation expectations."
---

# LiteDnD product and architecture constraints

LiteDnD is pre-release and has no production players whose legacy data must be preserved. Do not spend effort on backward-compatible migrations, legacy save shapes, or compatibility shims unless the user explicitly asks. Prefer clean current-state validation and simple defaults; it is acceptable to break pre-release local saves when the architecture improves.

Preserve the product's central constraints:

- **Local-first and lightweight:** browser localStorage/IndexedDB and user-provided Google AI keys are the default. Do not introduce a backend database, server-side campaign state, heavyweight sync system, or multi-step setup unless the user explicitly changes the product direction.
- **Simple setup:** one world prompt, one character prompt, then play. Avoid mandatory accounts, forms, databases, or configuration burden.
- **Deterministic state authority:** LLMs may propose memory/state changes, but code must validate ownership, presence, provenance, references, and transitions before applying them. Never let model output directly rewrite canonical inventory, location, witness, or knowledge state.
- **Unknown is not false:** represent absent, unknown, false, and off-screen state distinctly. Do not infer that a character knows, hears, sees, or possesses something merely because the ledger lacks an explicit record.
- **Cost proportionality:** extraction and memory work must shrink with the turn delta, not resend the whole chapter or rewrite full snapshots. Avoid extra paid generation or model calls when deterministic retrieval can provide hard constraints.
- **Live-boundary proof:** unit tests alone are insufficient for a new LLM schema or extraction contract. Run at least one small live model probe when practical, inspect the actual structured output, and fix systematic schema/semantic mismatches before shipping.
- **Regression scenarios:** for memory/ledger changes, test the user's canonical hallucination cases: possession of a key, absent NPC knowledge, dialogue unheard by distant NPCs, old internal jokes, rumor/testimony versus objective truth, corrections, and invalid inventory movement.
- **Temporal movement:** start/end location and final scene presence are insufficient to validate events during travel. Use explicit `pathLocationIds` for intermediate stops and round trips; never treat final absence as absence throughout or a presence reset as movement. Journal patches must explicitly declare `locationResolution` as `exact`, `final-scene`, or `unknown`; unknown locations cannot validate direct NPC perception or audience, so earlier-scene and intermediate memories need exact locations rather than omission. Reject colliding journal IDs instead of renaming them: once an ID is ambiguous, knowledge sources and corrections cannot know which memory they reference.
- **Turn correction:** editing the latest GM turn is a memory rewrite, not text-only patching. Roll back to the retained pre-turn memory snapshot, re-extract from the edited outcome and original player input, apply atomically, and preserve asset-only metadata such as reference portrait IDs independently of narrative rollback. Supply asset-only character IDs to re-extraction so the same narrative person can reuse them; never infer identity solely from a shared display name.
