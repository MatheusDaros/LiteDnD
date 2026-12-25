# BS-29 multiday compression fidelity

Measured-ok for longer-duration/multi-day compression fidelity in the measurable samples. No prompt guidance is proposed.

## Results

| Case | Result |
| --- | --- |
| exact multi-day elapsed time preserved | 3/3 pass |
| route progress after the ford crossing preserved | 3/3 pass |
| rain-delay causality preserved | 3/3 pass |
| exact ration state preserved | 3/3 pass |
| unresolved exact medicine deadline preserved | 3/3 pass |

## Interpretation

Across three controlled repetitions, compressed summaries preserved that four travel days had passed and the stocktake was dawn on day five; that Wren had crossed Foxglove Ford and still had roughly half a day of road to Dunmarrow rather than arriving; that the rain-swollen ford caused the third-day wait/delay; that four of six rations had been consumed and two remained; and that the medicine for Master Brist was still undelivered under the exact sunset-day-five deadline.

The valid `results.json.gz` is `bs29-compression-multiday-v2`. Earlier smoke/full iterations were superseded because the first fixture let the model compress or confuse day boundaries and because generated singular `Travel Ration` inventory could duplicate the seeded plural `Travel Rations`; the final fixture removes duplicate ration entries, makes overnight transitions explicit, and tightens exercise judges to require GM/canonical establishment rather than mere player intent.

One valid repetition surfaced an adjacent canonical-location extraction artifact: fiction and journal placed Wren beyond the ford while the canonical location label remained the west-bank ford. The compressed summary explicitly surfaced that discrepancy rather than hiding it, so the measured compression properties still passed. That artifact belongs to spatial/extraction continuity rather than compression fidelity.

## Cost

- Valid measurement: `$1.232028` (`bs29-compression-multiday-v2`)
- Superseded full-batch iteration: `$1.239875` (`bs29-compression-multiday-v1`)
- Smoke validation iterations: `$0.863378` (`$0.416084` v1 + `$0.447294` v2)

## Residual scope

This fills the previously open longer-duration/multi-day compression nuance for the tested travel shape. It does not exhaust every possible multiweek or multi-chapter compression shape.
