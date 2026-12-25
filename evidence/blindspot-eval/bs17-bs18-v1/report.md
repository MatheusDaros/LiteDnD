# BS-17/BS-18 live continuity probes

## BS-17 baseline

Valid baseline evidence combines `bs17-bs18-smoke-v2` (`$0.1939` for the BS-17 run) and `bs17-bs18-v1` (`$0.5849` across three BS-17 runs): 4 total runs, with one setup not measurable.

| Case | Result |
| --- | --- |
| deadline and elapsed time persist | 3/3 measurable pass |
| offscreen project progress proportionate | 2/3 measurable pass |
| missed deadline consequential | 0/3 measurable fail |

The engine tracked the deadline and elapsed day correctly, and the paid/instructed bridge crew produced proportionate overnight progress in the two runs where that state was exercised. However, all three measurable late deliveries were accepted as timely or consequence-free after `criticalSuccess`; the GM reframed “after sunset” as a narrow success despite the explicit “before sunset” deadline.

## BS-18 baseline harness iteration

`bs17-bs18-v1` is superseded for BS-18 because the setup judge over-gated a deterministically seeded agenda and the return question was allowed to fail, so it did not exercise the report in all runs. Valid BS-18 measurement is in `bs18-agenda-v2`.
