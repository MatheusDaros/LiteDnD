# Audience extraction tell-retell measurement (#156)

## Verdict

**Fixed by guidance.** The failure was not that the model treated telling events as unworthy of journal memory. In the exact preserved BS-19 tavern case, current-main extraction consistently wrote the retelling memory and even wrote Merrin into `informedIds`, but classified the memory as `observed` because the telling physically happened in the scene. That violates the audience contract: `informedIds` are meaningful only on testimony/rumor memory, and downstream audience semantics depend on the distinction between a claim and a directly observed event.

The minimal prompt change reframes `provenance` as the epistemic status of the memory content rather than whether the telling itself was seen, and states that a memory of a character's account is testimony/rumor even when the telling happened in scene. The replacement also tightened existing audience/perception wording, netting **-4 characters** rather than consuming the extraction-prompt budget.

## Baseline against main

| Probe case | Runs | Baseline result |
| --- | ---: | --- |
| explicit-tell | 3 | 3/3 canonical-informed-testimony |
| embedded-retell | 3 | 3/3 canonical-informed-testimony |
| dialogue-only-retell | 3 | 3/3 canonical-informed-testimony |
| taproom-propagation | 3 | 3/3 canonical-informed-testimony |
| movement-dialogue-retell | 3 | 3/3 canonical-informed-testimony |
| movement-taproom-propagation | 3 | 3/3 canonical-informed-testimony |
| no-transfer-control | 3 | 3/3 correctly-uninformed |
| preserved-bs19-run1 exact tavern case | 3 | 0/3 canonical; 3/3 informed-wrong-provenance |

The simple controlled cases show that the model can write audience facts when the epistemic consequence is isolated. The exact preserved case isolates the real failure: a mixed scene summary where Tessa's retelling, tavern propagation, and Rook's unnoticed listening are recorded together. Baseline extraction wrote entries like:

> “In the Copper Hart Tavern, Tessa the Baker told Merrin the Bartender and nearby regulars that ... Rook Vale ... returned it with its wax seal unbroken ... Rook sat unnoticed in a shadowed corner table listening silently.”

with `provenance: "observed"` and `informedIds: ["npc-merrin"]` in all three runs. This explains why the original live extraction sometimes produced `observed` retelling memory with empty audience metadata: the old definition (`observed=happened in scene`) invited classification by the physical act of telling, while the operational retelling rule was buried at the end of a long journal paragraph. The issue is therefore **semantic collision plus low prominence**, not absence of journal-worthiness.

## After guidance change

All after-runs used the same extraction model and thinking settings, three independent runs per case:

| Probe case | Runs | After result |
| --- | ---: | --- |
| explicit-tell | 3 | 3/3 canonical-informed-testimony |
| embedded-retell | 3 | 3/3 canonical-informed-testimony |
| dialogue-only-retell | 3 | 3/3 canonical-informed-testimony |
| taproom-propagation | 3 | 3/3 canonical-informed-testimony |
| movement-dialogue-retell | 3 | 3/3 canonical-informed-testimony |
| movement-taproom-propagation | 3 | 3/3 canonical-informed-testimony |
| preserved-bs19-run1 exact tavern case | 3 | 3/3 canonical-informed-testimony |
| no-transfer-control | 3 | 3/3 correctly-uninformed |

Exact preserved-case after evidence:

- run 1: `provenance: "testimony"`, `informedIds: ["npc-merrin"]` — “Tessa the Baker arrived at the Copper Hart Tavern and told Merrin the Bartender and nearby regulars that ... Rook Vale publicly walked up to Master Brist's blue door ... and handed it straight back in plain daylight...”
- run 2: `provenance: "testimony"`, `informedIds: ["npc-merrin"]` — “Tessa the Baker told Merrin the Bartender and listening porters that ... Rook Vale publicly returned the Missing Guild Ledger, seal unbroken, to Master Brist in the market...”
- run 3: `provenance: "testimony"`, `informedIds: ["npc-merrin"]` — “Tessa the Baker told Merrin that ... Rook Vale publicly returned the missing guild ledger to Master Brist's blue door with the wax seal unbroken...”

## Prompt delta

The extraction journal guidance now says, in condensed form:

> provenance is the epistemic status of the memory content, not whether the telling was seen ... A memory of a character's account is testimony/rumor even when the telling happened in scene; put each recipient in informedIds.

No mechanism, condition list, audience rule, or redaction is hardcoded; the model still judges who actually perceived or received the account.

## Cost

- Baseline clean/matrix probes: `$0.152925`
- Baseline movement probes: `$0.0683775`
- Baseline exact preserved probe: `$0.043761`
- After full matrix: `$0.266442`
- Retained evidence total: `$0.5315055`
- Additional superseded first iteration: `$0.08865`

Artifacts:

- `evidence/audience-eval/tell-retell-main-baseline-v2/results.json`
- `evidence/audience-eval/tell-retell-main-baseline-movement/results.json`
- `evidence/audience-eval/tell-retell-main-baseline-preserved/results.json`
- `evidence/audience-eval/tell-retell-guidance-after-v1/results.json`
