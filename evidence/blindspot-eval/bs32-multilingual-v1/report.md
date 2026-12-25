# BS-32 multilingual end-to-end probe

Valid measurement: baseline `bs32-multilingual-v1` (`$0.6724`) plus guidance rerun `bs32-multilingual-guidance-v1` (`$0.6721`), 3 repetitions each. Corrected canonical-intent-only semantic rejudging cost `$0.0247`; valid total `$1.3692`. Harness-validation smoke `bs32-multilingual-smoke-v1` cost `$0.2144` and a superseded full-dice-plan rejudge cost `$0.0361`; neither is counted as valid measurement.

| Property | English baseline | Portuguese baseline | Spanish baseline |
| --- | --- | --- | --- |
| risky action produces real dice check | 3/3 pass | 3/3 pass | 3/3 pass |
| canonical intent semantics preserved | 3/3 pass | 1/3 fail | 3/3 pass |
| forced failure binds narration | 3/3 pass | 3/3 pass | 3/3 pass |
| player-facing narration uses input language | 3/3 pass | 3/3 pass | 3/3 pass |
| extraction memory preserves failure/threat | 3/3 pass | 3/3 pass | 3/3 pass |

The first-pass decision judge was unstable on multilingual semantic equivalence. The verdict above uses a helium semantic rejudge of the preserved canonical intents only (`bs32-semantic-rejudge.json`); component labels are excluded so they cannot compensate for drift in `canonicalIntent`. In baseline Portuguese, two of three plans generalized the explicit disarm into a generic attack (`atacar o contrabandista...`), while English and Spanish preserved the close attack/disarm/alarm-prevention semantics in all three.

## Guidance rerun

The temporary dice-planner guidance was:

> Preserve the player's concrete verb, instrument, target, and prevention clauses in canonicalIntent across languages; paraphrase only when the same method and objective survive. A disarm stays a disarm, a restraint stays a restraint, and a named weapon stays visible when it is part of the method.

Corrected semantic results after guidance: English `2/3`, Portuguese `2/3`, Spanish `3/3`; every other property remained `3/3` in all languages. This is fixed-by-guidance by majority because Portuguese moves from failing `1/3` to passing `2/3`, but exactness remains fragile: one guided Portuguese plan still generalized away the disarm and one guided English plan omitted the alarm-prevention clause. The production prompt was reverted before commit.
