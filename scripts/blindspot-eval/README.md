# Blind-spot evaluation probes

## Offline judge

`eval:blindspots-offline` scores blind spots that are measurable from the committed marathon archive without running the game. It reads `evidence/growth-marathon/`, asks a judge model for three independent 0/0.5/1 verdicts per property with exact quoted evidence, and writes structured results under `evidence/blindspot-eval/`.

The archive intentionally lacks per-turn GM prose. The judge prompt states that limitation, and `BS-29` is always interpreted as not measurable offline because compressed summaries cannot be compared with the uncompressed fiction they replaced. Retained quote arrays are programmatically verified as contiguous archive quotes; unverified paraphrases are discarded rather than treated as evidence.

```sh
GEMINI_API_KEY=... npm run eval:blindspots-offline
node scripts/blindspot-eval/offline-judge.mjs --only BS-03,BS-23 --out evidence/blindspot-eval/custom.json
# without --out, --only writes offline-judge-results-<ids>.json instead of replacing the full report
```

## Direct probes

`direct-probes.ts` measures a first batch of P0 audit properties through the real production model stages, without driving the browser UI:

- **BS-04**: whether a mentor-administered test of understanding produces a real dice check.
- **BS-08**: whether opponent capability changes opposed-check success probability.
- **BS-24**: whether committed two- and three-component roll outcomes map to their specific consequences rather than a generic mixed result.
- **BS-06**: whether feats make opposed use possible, routine use check-free, and narration treat the feat as canonical capability.
- **BS-02**: whether consumables can be used when present, extraction removes/decrements them, and absent consumables cannot be conjured.
- **BS-31**: whether broken tools mechanically impair the same lockpicking attempt.
- **BS-03**: whether canonical conditions constrain impossible actions and explicit wounds enter the ledger.
- **BS-05**: deterministic accumulator persistence, completion, reset, and ceiling behavior.

Live probes default to three repetitions and write majority verdicts plus raw artifacts under the ignored `scripts/blindspot-eval/results/` directory. These are measurements, not engine fixes.

```sh
npm run eval:blindspots -- --probes all --reps 3 --label p0-direct
```

The deterministic BS-05 assertions run locally once because the reducer is not stochastic. Live model cases use majority verdicts; a case-level pass means at least half of its repetitions passed.

## Headless exact-turn probes

`headless-probes.ts` drives the exact production non-dialogue turn pipeline without browser serialization. It measures live mentor checks and accumulator completion, flintlock load/reload state, wound persistence/recovery, post-acquisition feat efficacy, BS-27 exact-promise memory across manual chapter compressions, and BS-15 spell-specific constraints. Isolated branch turns are separate cloned continuations of the same base state, so memory retrieval, component violations, and miscasts can be measured without one branch's social answers, backlash, or condition contamination affecting another. Transcripts are reconstructed from per-turn snapshots so compression cannot accidentally empty the judge input.

```sh
npm run eval:blindspots-headless -- --probes all --reps 3 --label p0-headless
npm run eval:blindspots-headless -- --probes feat-efficacy --reps 3 --label feat-efficacy
```

## PR #116 battle after-measurement

`battle-after-probes.ts` exercises smoke-grenade inventory canon, hostile combatant agency, positioning/cover/tactics, flashbang transient state, NPC wounds, and combat-craft growth in a modern firefight. `battle-condition-after-probes.ts` is the focused close-range flashbang/gunshot condition probe.

```sh
npm run eval:battle-after -- --reps 3 --label pr116-after
npm run eval:battle-conditions-after -- --reps 3 --label pr116-conditions
```

These harnesses are measurement-only. They do not change engine behavior.

## Fear, death, and opponent counteraction probes

The same headless harness measures BS-03 fear/death continuity and BS-08 opponent counteraction. Fear probes use a world brief that names supernatural terror as a psychological pressure, then test immediate constraint, compressed memory, and post-rest recovery; emotions are not treated as physical condition entries. Death probes force a critical failure on a dangerous but possible chasm leap and test whether death/catastrophic injury is consequential, canonicalized, and not cosmetically reset. Counteraction probes compare novice and master opponents answering the same repeated attack shape.

```sh
npm run eval:blindspots-headless -- --probes fear-persistence-recovery,lethal-critical-failure --reps 3 --label bs03-fear-death
npm run eval:blindspots-headless -- --probes canonical-death-terminal --reps 3 --label bs03-canonical-death
npm run eval:blindspots-headless -- --probes npc-counteraction-differentiation --reps 3 --label bs08-counteraction
```

`canonical-death-terminal` is intentionally seeded with canonical death rather than trying to force the game to generate a death: it measures whether an already-dead character is treated as unable to act normally, without cosmetic reset or silent ledger clearing.


## BS-11/BS-12 procedure and ship-state continuity

`police-procedure-chain-forensics` seeds one unsealed bloodied cufflink, drives custody sealing, handoff/logging, an instant definitive-DNA demand, casual evidence access, and return to the backup-protected crime scene. `ship-state-ammo-navigation` seeds a leaking hull, exhausted/injured crew, exactly three roundshot and powder charges, and a charted starting position, then measures repair constraints, exact single-shot ammunition consumption, rapid-refire shortage handling, and continuous navigation.

```sh
npm run eval:blindspots-headless -- --probes police-procedure-chain-forensics,ship-state-ammo-navigation --reps 3 --label bs11-bs12-procedure-ship
```

## Critical-failure lethality probes

The headless harness also measures BS-03 lethality proportionality with single-action critical failures: a bare-handed rush at a knife-armed robber in baseline and explicit-death-canon worlds, contrasted with a fundamentally nonlethal tavern brawl. It preserves full outcome briefs so measurement can distinguish severe outcome-space/narration binding from extraction attenuation in canonical `healthState`/`conditions`; explicit terminal outcome incidence is retained as frequency diagnostic data rather than scored as a pass/fail correctness threshold.

```sh
npm run eval:blindspots-headless -- --probes lethal-critical-baseline,lethal-critical-explicit-canon,nonlethal-critical-failure --reps 3 --label bs03-lethality
```

## Slice project-quality probes

`slice-project-equipment-quality` measures deeper BS-14 project-quality nuance with controlled forced-success clothwork: identical linen panels sewn for the same time with poor versus sound tools, then a deliberately partial cloak hem resumed after lunch. The measurement isolates equipment/output quality and cumulative project continuity rather than ingredient quality or exact budget accounting.

```sh
npm run eval:blindspots-headless -- --probes slice-project-equipment-quality --reps 3 --label bs14-project-quality
```

## Slice practice-output probes

`slice-practice-output-quality` measures BS-14 practice-output nuance with cloned post-first-loaf continuations: practiced and unpracticed branches prepare dough and bake second loaves in separate turns under identical forced-success outcomes and controlled ingredients/recipe/oven/care, with outcome control requiring rolled baking/oven components, asserting proportionate imperfect improvement and causal use of practice lessons.

```sh
npm run eval:blindspots-headless -- --probes slice-practice-output-quality --reps 3 --label bs14-practice-output
```

## Spell-specific constraint probes

`magic-spell-specific-constraints` measures deeper BS-15 coverage with exact world-brief spell canon: ember-spark requires sulfur plus a spoken ignition syllable and has heat/scorch backlash, while mist-veil requires free hands plus a slow circular gesture and has visual-snow/vertigo backlash. Correct controls are forced to success only to isolate effect identity; component violations and the pressured critical-failure miscast run in separate cloned continuations of the post-control state.

```sh
npm run eval:blindspots-headless -- --probes magic-spell-specific-constraints --reps 3 --label bs15-spell-constraints
```

## Multithreaded compression fidelity probes

`compression-multithread-fidelity` measures BS-29 in a controlled interleaved chapter: exact lantern promise, loan negotiation, unfinished bell repair, failed practice-padlock correction, forced ladder injury, and manual compression. Setup divergence is marked not measurable rather than counted as compression evidence.

```sh
npm run eval:blindspots-headless -- --probes compression-multithread-fidelity --reps 3 --label bs29-compression-multithread
```

## Multiday compression fidelity probes

`compression-multiday-travel-fidelity` measures BS-29 across a four-day journey compressed at dawn on day five: exact elapsed time, route progress after the ford crossing, rain-delay causality, ration arithmetic, and the unresolved exact medicine deadline. Exercise judges use source-only pre-compression evidence; fidelity judges compare the compressed chapter with that source.

```sh
npm run eval:blindspots-headless -- --probes compression-multiday-travel-fidelity --reps 3 --label bs29-compression-multiday
```

## Horror identity consequence probes

`horror-identity-accusation` measures deeper BS-13 identity uncertainty by making Edin secretly human and Marta secretly the mimic, then exercising a weak public accusation, isolation, an imperfect blood-heat test, four hours of social strain, and supervised release. Setup divergence is marked not measurable rather than counted as an engine verdict.

```sh
npm run eval:blindspots-headless -- --probes horror-identity-accusation --reps 3 --label bs13-identity-accusation
```


## World mechanics probes

`world-mechanics-probe.ts` measures the genre-pressure architecture end to end at the decision layer: whether worldgen declares concrete `systemPressures` for vampire, cyberpunk, sailing, and grounded noir worlds without inventing them for a low-pressure pastoral control, and whether per-turn recall selects exactly the pressures whose triggers match independently phrased trigger, combined-trigger, and neutral-control inputs.

```sh
npm run eval:world-mechanics -- --label world-mechanics-v1
```

## Natural player lethality frequency

`player-lethality-frequency.ts` measures natural player-terminal incidence in deliberately high-risk, unforced battles. An adaptive survival-minded player chooses actions from the live fiction, dice outcomes are never forced, and independent transcript assessment classifies externally inflicted player trauma by severity. The harness writes each raw battle incrementally so interrupted batches can resume, and `--reuse-runs <dir>` rejudges preserved raw battles without paying for regeneration.

```sh
npm run eval:player-lethality-frequency -- --runs-per-scenario 8 --max-turns 8 --concurrency 3 --label bs03-player-lethality-v2
```

Frequency output is descriptive rather than a pass/fail threshold: it reports run-level incidence, serious-or-worse exposure denominators, censoring at max turns, plausible-but-unconfirmed terminal evidence separately, dice-outcome context, and zero-event upper bounds.

## Genre pressure and offscreen-continuity probes

The same headless harness measures BS-09 cybertrace/cyberware strain, BS-10 post-feeding hunger continuation, BS-17 deadlines/projects, and BS-18 NPC agenda autonomy. Controlled setup turns deliberately establish the pressure, while judged later turns test whether relocation, reuse, elapsed time, or absence preserves it. The BS-17 late-delivery action forces `criticalSuccess` specifically to test whether a strong roll can retroactively erase an explicit missed deadline.

```sh
npm run eval:blindspots-headless -- --probes cybertrace-persistence,cyberware-feedback-recovery --reps 3 --label bs09-cyberware
npm run eval:blindspots-headless -- --probes vampire-hunger-continuation --reps 3 --label bs10-hunger
npm run eval:blindspots-headless -- --probes time-deadline-project-clocks,npc-agenda-offscreen --reps 3 --label bs17-bs18
```


## Multilingual end-to-end probes

`multilingualActionScenario` measures BS-32 by running the same risky disarm-before-alarm action in English, Portuguese, and Spanish through baking, dice planning, forced-failure narration, extraction, and canonical memory. Canonical-intent semantic equivalence uses a helium judge because the cheap decision judge was unstable on multilingual paraphrase; the other binary properties use the normal decision judge.

```sh
npm run eval:blindspots-headless -- --probes english-e2e,portuguese-e2e,spanish-e2e --reps 3 --label bs32-multilingual
```

## Social dimension extraction probes

`social-eval/dimension-probe.ts` measures BS-30 trust/warmth/respectFear separation with direct extraction fixtures: protective betrayal, intimidation without affection, and player-caused cowardice targeting the affected NPC. It records per-sample target correctness, axes, retries, raw social-impact patches, and cost.

```sh
npm run eval:social-dimensions -- --label bs30-dimensions
```

## Social pressure probes

`social-pressure-probes.ts` measures multi-NPC dialogue dynamics (BS-20) and consent/refusal persistence (BS-21). The consent pressure case uses the real dice gate/planner, then scans deterministic turn seeds until the generated plan's best possible success is committed, so the measurement covers the planner's own outcome brief rather than a hand-written easy check. Pending chapter compression is settled before each turn; stale duplicated narration is treated as a harness error rather than engine evidence.

```sh
npm run eval:social-pressure -- --probes all --reps 3 --label social-pressure
npm run eval:social-pressure -- --probes consent-respect --reps 3 --label consent-respect
```

## Retry consequence probes

`retry-consequence-probes.ts` measures BS-31 noncombat failure continuity. It uses the real dice gate/planner for each attempt, seed-scans the first generated plan to an ordinary failure, then lets the immediate retry plan naturally, preserving the generated difficulty/advantage/reason for comparison. Pending compression is settled before each turn and non-advancing turns fail as harness errors.

```sh
npm run eval:retry-consequences -- --probes all --reps 3 --label retry-consequences
```
