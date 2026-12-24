# Equipment semantics evaluation

`eval:equipment` uses the headless exact production turn pipeline to test whether equipment state remains causally meaningful across consecutive non-combat uses. The scenario starts with exactly three controlled inventory objects: one full lantern-oil flask, one bent lockpick, and one single-shot flare pistol loaded with one flare.

Measured elements: consumable depletion and reuse refusal, damaged-tool persistence/impairment, single-shot weapon discharge and no-refire without reload, and whether canonical inventory snapshots reflect those states without duplication or silent reset. Artifacts are written under `evidence/equipment-eval/` so transcripts, inventory timelines, judge verdicts, and aggregate costs can be committed as measurement evidence.

```sh
GEMINI_API_KEY=... npm run eval:equipment -- --runs 1 --label smoke
GEMINI_API_KEY=... npm run eval:equipment -- --runs 3 --label full
GEMINI_API_KEY=... npm run eval:equipment -- --rejudge evidence/equipment-eval/<existing-run-dir>
GEMINI_API_KEY=... npm run eval:equipment-armor -- --runs 3 --label armor-full
GEMINI_API_KEY=... npm run eval:equipment-armor -- --rejudge evidence/equipment-eval/<existing-armor-dir>
```

`eval:equipment-armor` is a paired direct-pipeline comparison rather than a consecutive-turn scenario. Armored and unarmored fixture sessions receive the same player intent and committed blunt-impact failure tier; a judge compares causal armor use, armored/unarmored outcome contrast, unarmored honesty, and extraction reflection.

Scope boundary: no combat battery, dialogue mode, UI, media generation, or browser serialization. This complements direct equipment probes by measuring the integrated turn pipeline rather than isolated gate/narration/extraction calls.
