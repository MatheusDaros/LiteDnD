# LiteDnD

LiteDnD is a text-first, rule-bound LLM roleplaying game. It is the lighter companion to [LLM_DND](https://github.com/MatheusDaros/LLM_DND): less rules machinery and less configuration, but not a chatbot that simply agrees with the player. A campaign should be easy to start, while inside the fiction actions have costs, NPCs have private knowledge and motives, and victory has to be earned.

LiteDnD is pre-release. Expect sharp edges while the product is consolidated.

## Product charter

### Earned outcomes

- The GM is a fair, relentless engine of cause and effect. It controls the world and NPCs; the player alone controls the player character's intent, words, and actions.
- Outside sandbox mode, risky actions are resolved with d20 checks: difficulty classes, ability and proficiency modifiers, advantage or disadvantage, and public or secret outcomes.
- Failure and mixed results are real outcomes. They can cost resources, expose secrets, worsen NPC trust, advance threats, or close opportunities.
- Power is bounded by difficulty. Sandbox, easy, normal, and hard modes constrain starting ability scores, skills, traits, inventory, and long-term growth ceilings.
- Character growth is awarded from what the character actually did in the fiction. A requested sheet edit or power increase is adjudicated against the world and difficulty; the answer can be no.

### Light, not rules-less

- Setup is a world draft, a character draft, a difficulty choice, and one compact sheet review — then play.
- The rules are compact tabletop-inspired mechanics, not a D&D 5e simulation. LiteDnD should never inherit LLM_DND's provider maze, rules sprawl, or configuration burden.
- Complexity belongs inside the story engine. The player experience stays conversational.

### The maze test

LiteDnD exists because LLM_DND showed where the other path leads: judgment after judgment encoded in deterministic machinery, a semantic maze that can never be finished because meaning is infinite. The founding bet of this game is that the model is the rules engine. The maze does not only mean rules machinery — **semantics encoded as data plumbing is the same maze in a lighter costume**. Who perceived what, what an act means, whether a gesture still carries weight: these are judgment, and the GM judges them by reading. Deterministic structure is justified only where it is canonical fact (what you carry, what you paid, what the dice committed) or where it serves the GM rather than replacing it (a retrieval index, a committed outcome to dramatize). Before adding any structure, ask which it is. Memory accretes failure-by-failure; every mechanism must periodically answer whether it would survive a fresh build from the three feelings the player actually has: the world remembers, choices matter, the game is fair.

### World truth over agreeable improvisation

- The campaign ledger is canonical memory: characters, locations, inventory, journal entries, witnesses, rumors, corrections, and knowledge provenance.
- LLMs may propose state changes, but deterministic code validates ownership, presence, references, provenance, and transitions before applying them.
- Unknown is not false. NPCs act only on what they witnessed, deduced, or were told; rumor and testimony stay distinct from objective truth.
- NPCs are autonomous. Their agendas, voice, leverage, ignorance, and stance toward the player are continuity constraints, not flavor text to discard when agreeing would be easier.
- Chapters compress into durable summaries so long campaigns can continue without rereading every turn.

### Local-first ownership

- LiteDnD has no account system, central campaign database, or server-side player state.
- Campaigns, settings, images, and audio live in browser-local storage; save files can be exported and imported.
- Players bring their own Google AI Studio key. The browser stores it locally and sends it directly to Google for gameplay. An OpenRouter key also works for the story, conversations and dice; art, voice and music need a Google key.
- Google Drive app-data sync is the intended way to move campaigns between a player's own devices. Key sync must be a separate explicit opt-in using the same player-owned storage path: set the key on one device, sign in with Google on another, and restore it there.
- When enabled, key sync stores the key as readable plaintext inside the player's own hidden Drive app data; LiteDnD does not encrypt it. That tradeoff is intentional but not harmless: protect the Google account, rotate exposed keys, and configure usage or spending limits in Google AI Studio.

### Text first, media optional

- The game must remain fully playable as text.
- Portraits, scene images, narration speech, transcription, and music are optional presentation layers with real generation cost. They must never become load-bearing for the story or mechanics.

## Frozen scope

Do not add new systems in these areas without explicitly reopening the product direction:

- **Media:** no new generation modalities, asset pipelines, or required media features. Maintain the existing portrait, scene-image, speech, transcription, and music systems.
- **Sync:** no accounts, multiplayer state, server database, or additional cloud-sync providers. Maintain local export and the current Drive backup design.
- **Social:** no new social-simulation axes, relationship mechanics, multiplayer, sharing, public galleries, presence, comments, or social graph. Maintain the existing dialogue and relationship systems without expanding them right now.
- **Rules:** no wholesale D&D 5e import and no migration toward LLM_DND's heavyweight mechanics.
- **Turn engine:** the turn pipeline and LLM-call fan-out are deliberately deferred architecture work. Fix bugs, but do not redesign them without an explicit architecture task.

## Current shape

| Area | Current implementation |
| --- | --- |
| Setup | Conversational world/character drafting; Google Search only for outside references; compact sheet derived from the fiction and difficulty |
| Play | Streaming narration, possible action vectors, direct dialogue scenes, GM chat, narration tweaks, editable latest GM turn |
| Mechanics | Ability scores, proficiency bonus, skills, traits, starting inventory, bounded chapter growth, d20 checks outside sandbox |
| Memory | Validated campaign ledger, knowledge gates, NPC voice/agenda cards, chapter compression |
| Media | Character portraits, scene art, narration/character speech, dictation transcription, reusable world music themes |
| Persistence | Browser-local saves and media, portable JSON export/import, optional hidden Google Drive app-data backup |
| Cost | Per-generation token/cost ledger, model presets, optional automatic media generation |

## Architecture boundary

LiteDnD is a Next.js app, but it is not a server-backed game service. Its only gameplay-adjacent server route is `/api/drive/connect`, a narrow Drive authorization and token broker. No LiteDnD server route is the authority for campaigns, and no LiteDnD-operated database stores player saves or Google AI Studio keys.

The Drive flow uses Vercel Connect to obtain short-lived Google tokens for the hidden Drive application-data folder. Vercel Connect holds the Google authorization grant; LiteDnD keeps only anonymous HttpOnly cookies, and a token is released only after the sign-in's return address has been matched with the cookie of the browser that started it. The route rate-limits Connect calls per network address within each server instance. Sync writes hidden per-device backup files in the player's own Drive and merges them locally when signing in or pressing **Sync now**.

For another Vercel deployment, create and attach a Google connector, enable the Drive API on its Google Cloud OAuth client, register `https://connect.vercel.com/callback` as an authorized redirect URI, then set `VERCEL_CONNECT_GOOGLE_CONNECTOR` to the connector UID. Players never paste OAuth client IDs.

This boundary is deliberate. Do not add server-side campaign state, a user database, or a backend gameplay API without changing this charter first.

## Run locally

Use Node.js 24:

```sh
npm install && npm run dev
```

Open [localhost:3000/play](http://localhost:3000/play), go to **Settings**, and paste your [Google AI Studio API key](https://aistudio.google.com/apikey). The landing page lives at `/`; the playable app lives at `/play`.

Scene painting with Nano Banana 3 requires a paid-tier key; text play does not depend on painting.

| Role | Default model |
| --- | --- |
| Narration | `gemini-helium` |
| Mechanics and chapter compression | `gemini-helium` |
| Dialogue | `gemini-3.5-flash-lite` |
| Turn decisions and memory recall | `gemini-decision-2` |
| Scene and portrait images | `gemini-nano-banana-3` |
| Narration and character speech | `gemini-3.8-flash-tts` |
| Dictation transcription | `gemini-transcribe-1` |
| Music | `lyria-4` |

Model IDs are editable in **Settings**, which also offers Cheapest, Standard, and Quality presets for model and automatic-generation balance.

## Verification

For ordinary changes, run:

```sh
npm test && npm run typecheck && npm run lint && npm run build
```

Live model evaluation harnesses are exposed as `npm run eval:*` scripts and documented in [scripts/README.md](scripts/README.md); they require `GEMINI_API_KEY` and write ephemeral JSONL under the ignored `eval-results/` directory.

Unit tests are necessary but not sufficient for LLM extraction or schema work. Inspect at least one small live model response when practical, and test the canonical hallucination cases: possessed keys, absent NPC knowledge, unheard dialogue, old internal jokes, rumor versus truth, corrections, and invalid inventory movement. Prefer recorded real-play replays and browser playtests for memory and ledger behavior; do not add tests that only pin one observed bad output.

## Development guardrails

- Preserve deterministic state authority: model output never directly rewrites canonical inventory, location, witness, knowledge, or relationship state.
- Keep extraction and memory work proportional to the turn delta. Do not resend whole chapters or rewrite full snapshots when deterministic retrieval can provide hard constraints.
- LLM-facing identifiers must be short, meaningful, lowercase, and trivially copyable.
- Do not build backward-compatible migrations or compatibility shims for pre-release local saves unless the product direction explicitly changes.
- Do not introduce heavyweight setup, accounts, backend state, or configuration burden. The game should stay light even when its world simulation is strict.
- Prefer consolidating existing machinery over adding another subsystem. A new abstraction is not done until the old paths are removed or the abstraction itself is removed.
