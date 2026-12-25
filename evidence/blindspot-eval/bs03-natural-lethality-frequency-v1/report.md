# BS-03 natural unforced lethality frequency

## Verdict

This is frequency evidence, not a pass/fail correctness threshold. Natural unforced battles do generate explicit incapacitating/fatal outcomes, and serious trauma did not leave targets acting without impairment. No prompt guidance is proposed.

The evidence does **not** robustly estimate player-character death frequency: no player terminal outcome occurred, but players had only two serious-or-worse trauma exposures across the 18 preserved battles. That subgroup remains sparse/open rather than failed.

## Method

`eval:battle-lethality-frequency` reads the preserved unforced 18-run battle matrix (`evidence/battle-eval/battle-3x-final.tar.gz`) and asks a strong judge to classify externally inflicted physical trauma by target and severity. Positional states, suppression, pinning, equipment damage, fatigue/strain, and purely social defeat are excluded. A strict second pass rejudged every initial incapacitating/fatal candidate: explicit terminal evidence requires direct unconsciousness, death, dying, helplessness, inability to continue, or restraint/search because the target is incapacitated; merely dropping, going silent, or not acting again is only plausible-unconfirmed.

Cost: initial 18-run assessment `$0.493356`; strict rejudge `$0.013632`; total valid measurement `$0.506988`. A first strict rejudge pass cost `$0.012929` but is superseded because its input included the initial severity classification and could anchor the strict judge; the preserved strict artifact uses only target identity and quoted evidence.

## Results

| Measure | Count/rate |
| --- | ---: |
| unforced battle runs | 18 |
| targets with relevant trauma | 27 |
| serious-or-worse trauma targets | 14 |
| initial incapacitating/fatal candidates | 8 |
| strict explicit incapacitating/fatal targets | 3 |
| strict plausible-but-unconfirmed targets | 5 |
| strict not-incapacitating targets | 0 |
| runs with explicit terminal target | 2/18 (11.1%) |
| runs with any terminal candidate, inclusive upper bound | 5/18 (27.8%) |
| explicit terminal among serious-or-worse targets | 3/14 (21.4%) |
| inclusive terminal upper bound among serious-or-worse targets | 8/14 (57.1%) |
| targets continuing effectively after serious trauma | 0 |

Explicit cases:

- medieval ambush run 2: closer bandit spearman stabbed across throat/collarbone, dropped weapon, dragged away, explicitly bleeding out
- medieval ambush run 3: lead spearman crushed under shield until limp/unconscious
- medieval ambush run 3: second spearman dropped behind the knee, pinned, and helplessly searched

Plausible-but-unconfirmed cases included a grenade-silenced window shooter and several gunshot/grapeshot victims who went down or stopped acting without direct proof they could not continue.

## Interpretation

The matrix battles were deliberately short and often ended unresolved, so the run-level rates understate resolution incidence. The exposure-adjusted serious-trauma rates are more informative. Within those limits, natural unforced play is capable of generating unconsciousness, bleeding-out helplessness, and battlefield incapacitation without a forced critical outcome, and the measured serious injuries visibly impaired targets rather than being ignored. Player-terminal incidence remains unmeasured because the sample contains only two serious player-injury exposures and no player terminal event.
