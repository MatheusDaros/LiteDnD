# Compression fidelity evaluation

`eval:compression` uses the headless exact production turn pipeline to create a short non-dialogue chapter, preserves the complete pre-compression transcript, forces chapter compression, and asks a judge model to compare the summary against the transcript it compresses.

Measured elements: exact promise wording, unresolved debt, physical cost, practice/test outcome, unresolved threads, and causal accuracy/no invented resolution. Artifacts are written under `evidence/compression-eval/` so the transcript, compressed state, judge verdicts, and aggregate can be committed as measurement evidence.

```sh
GEMINI_API_KEY=... npm run eval:compression -- --runs 1 --label smoke
GEMINI_API_KEY=... npm run eval:compression -- --runs 3 --label full
GEMINI_API_KEY=... npm run eval:compression -- --rejudge evidence/compression-eval/<existing-run-dir>
```

`eval:compression-memory` reuses those preserved post-compression states, reconstructs a next-morning session, and plays one exact production non-dialogue turn asking Maren whether she remembers the blue-lantern promise. It measures BS-27 audience-specific memory retrieval: exact wording/deadline recall for a direct hearer, non-leakage for non-hearers, and consistency of related loan/obligation memory. The reconstruction uses the compact canonical artifact rather than the original in-memory session, so visual/voice fields absent from that artifact are not part of the measurement boundary.

```sh
GEMINI_API_KEY=... npm run eval:compression-memory -- --source evidence/compression-eval/<compression-artifact-dir>
GEMINI_API_KEY=... npm run eval:compression-memory -- --source evidence/compression-eval/<compression-artifact-dir> --out evidence/compression-memory-eval/<existing-artifact-dir>
GEMINI_API_KEY=... npm run eval:compression-memory -- --source evidence/compression-eval/<compression-artifact-dir> --out evidence/compression-memory-eval/<existing-artifact-dir> --rejudge
```

Passing `--out` at an existing artifact directory resumes preserved generations without paying again for completed narration; completed judges are reused by default. Add `--rejudge` when judge logic changed and preserved narrations should be scored again.

Scope boundary: no dialogue mode, UI, media generation, or browser serialization. Use battle-eval/browser harnesses for those surfaces.
