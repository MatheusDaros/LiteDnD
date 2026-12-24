# Compression fidelity evaluation

`eval:compression` uses the headless exact production turn pipeline to create a short non-dialogue chapter, preserves the complete pre-compression transcript, forces chapter compression, and asks a judge model to compare the summary against the transcript it compresses.

Measured elements: exact promise wording, unresolved debt, physical cost, practice/test outcome, unresolved threads, and causal accuracy/no invented resolution. Artifacts are written under `evidence/compression-eval/` so the transcript, compressed state, judge verdicts, and aggregate can be committed as measurement evidence.

```sh
GEMINI_API_KEY=... npm run eval:compression -- --runs 1 --label smoke
GEMINI_API_KEY=... npm run eval:compression -- --runs 3 --label full
GEMINI_API_KEY=... npm run eval:compression -- --rejudge evidence/compression-eval/<existing-run-dir>
```

Scope boundary: no dialogue mode, UI, media generation, or browser serialization. Use battle-eval/browser harnesses for those surfaces.
