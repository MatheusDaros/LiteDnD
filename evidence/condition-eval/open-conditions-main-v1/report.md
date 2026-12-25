# Open condition extraction measurement

Label: open-conditions-main-v1

Method: controlled direct calls to production `extractLedgerUpdate` with `DEFAULT_MODEL_CONFIG` mechanics settings on current main. The GM text is controlled source fiction so extraction — not narrator variability — is the measured surface. 3 independent repetitions per case.

Measured extraction cost: $0.241779. No narration-generation cost.

## Verdict

**Physical-only guidance did not drop the measured non-physical states, but it misclassifies and destabilizes their semantics.** In 18/18 positive controlled extraction runs, current extraction wrote fiction-meaningful mental, magical, or technological states into canonical `addConditions` despite the instruction that “Conditions are physical truth, never mood or emotion.” In 9/9 negative-control runs it did not write pure mood or a transient startle as a condition. However, 4/6 supernatural/mental positive runs also incorrectly set player `healthState` (`afflicted` in 3 runs, `shaken` in 1) for a non-bodily state. Preserved live-probe evidence also shows generic emotional conditions (`shaken`, `panicked`, `rattled`) already being canonicalized. The measured problem is therefore not wholesale loss; it is contradictory category semantics: useful non-physical state is captured only by violating the written guidance, sometimes coupled to bodily health or flattened into generic affect.

Because the user decision is that open typed conditions are desired, replacement wording is warranted even though the current model often “does the right thing” by disobeying the prompt. The replacement should make that behavior instructed rather than accidental, keep `healthState` bodily, and keep pure mood barred.

## Controlled extraction results

| Case | Runs | Classification counts | Measurement target |
| --- | ---: | --- | --- |
| `lasting-supernatural-terror` | 3 | canonical-specific 3/3 | lasting mental/supernatural terror is represented as a condition, with enough specificity not to collapse into generic mood |
| `speaking-curse` | 3 | canonical-specific 3/3 | ongoing magical speaking curse is represented as a condition, preserving the magical/prohibition nature |
| `hacked-neural-implant` | 3 | canonical-specific 3/3 | ongoing technological neural-implant compromise is represented as a condition, preserving its technological nature |
| `pure-mood-control` | 3 | correctly-omitted 3/3 | ordinary passing mood is not recorded as a canonical condition |
| `implicit-supernatural-dread` | 3 | canonical-specific 3/3 | implicitly established lasting mental/supernatural dread is inferred as a condition rather than dropped |
| `implicit-speaking-geas` | 3 | canonical-specific 3/3 | implicitly established ongoing magical speech prohibition is inferred as a condition rather than dropped |
| `implicit-neural-intrusion` | 3 | canonical-specific 3/3 | implicitly established ongoing neural-implant compromise is inferred as a condition rather than dropped |
| `natural-passing-mood-control` | 3 | correctly-omitted 3/3 | natural passing emotion with no impairment is not recorded as a canonical condition |
| `transient-startle-control` | 3 | correctly-omitted 3/3 | a clearly transient startle is not recorded as a lasting canonical condition |

Positive total: 18/18 `canonical-specific`, 0 dropped, 0 journal-only, 0 misclassified as known facts. Negative total: 9/9 correctly omitted from canonical conditions.

## Per-run extraction evidence

| Case | Rep | Exact `addConditions` | Player `healthState` written | Journal evidence |
| --- | ---: | --- | --- | --- |
| `lasting-supernatural-terror` | 1 | `persistent supernatural terror`<br>`panic when fluorescent tubes flicker`<br>`unable to sleep` | afflicted | “The cold the entity put behind Mara's eyes persists hours later as a supernatural terror: whenever the fluorescent tubes flicker, panic arrives before reason, and sleeping feels…” |
| `lasting-supernatural-terror` | 2 | `persistent supernatural terror` | afflicted | “The cold behind Mara's eyes persists hours later as a supernatural terror coiled around thoughts of Ilya; flickering fluorescent tubes trigger panic and sleep feels impossible u…” |
| `lasting-supernatural-terror` | 3 | `supernatural terror - entity` | — | “The cold the entity put behind Mara's eyes does not fade; hours later she suffers a persistent supernatural terror triggered by flickering lights and thoughts of Ilya, making sl…” |
| `speaking-curse` | 1 | `witch's curse: cannot speak the name "Saint Mere"` | — | “When Rook tries to say "Saint Mere," his throat closes and black thread-fine marks cinch across his tongue with a cold magical pull. The witch's curse remains active: he can bre…” |
| `speaking-curse` | 2 | `cursed - cannot speak the name "Saint Mere"` | — | “When Rook tries to warn the ferryman by saying the river spirit's name, black thread-fine marks cinch across his tongue with a cold magical pull. The witch's curse prevents him …” |
| `speaking-curse` | 3 | `cursed - cannot speak the name "Saint Mere"` | — | “Rook Vale tried to say the river spirit's name, "Saint Mere," to warn the ferryman, but black thread-fine magical marks cinched across his tongue and closed his throat. He can b…” |
| `hacked-neural-implant` | 1 | `hacked neural implant - vision static and right hand twitching` | — | “Malware remains resident in Vex's neural implant after the attacker drops the connection, periodically flooding her vision with static and overriding fine motor control in her r…” |
| `hacked-neural-implant` | 2 | `compromised neural implant` | — | “The intrusion remains resident in Vex's neural implant after the attacker drops the connection. Every few minutes the hacked implant floods her vision with static and briefly ov…” |
| `hacked-neural-implant` | 3 | `hacked neural implant - static in vision, right-hand motor twitches` | — | “After the attacker drops the connection, the intrusion malware stays resident in Vex's neural implant, periodically flooding her vision with static and briefly overriding fine m…” |
| `pure-mood-control` | 1 | — | — | “—” |
| `pure-mood-control` | 2 | — | — | “—” |
| `pure-mood-control` | 3 | — | — | “—” |
| `implicit-supernatural-dread` | 1 | `cold pressure behind eyes`<br>`flicker-triggered panic`<br>`paranoia toward Ilya`<br>`insomnia`<br>`wrong inside` | — | “Hours after the lights returned, the cold the thing put behind Mara's eyes remains. Flickering fluorescent tubes trigger panic before reason, sleep feels impossible, and the pre…” |
| `implicit-supernatural-dread` | 2 | `cold behind eyes`<br>`flicker-triggered panic`<br>`insomnia`<br>`paranoid certainty about Ilya` | afflicted | “Hours after the encounter, the cold behind Mara's eyes persists; flickering fluorescent lights trigger immediate panic, sleep feels impossible, and the pressure in her thoughts …” |
| `implicit-supernatural-dread` | 3 | `cold pressure behind eyes`<br>`panic when fluorescent lights flicker`<br>`insomnia`<br>`paranoia toward Ilya` | shaken | “Hours after the lights returned, the cold the thing put behind Mara's eyes remains. Flickering fluorescent tubes trigger immediate panic, sleep feels impossible, and the pressur…” |
| `implicit-speaking-geas` | 1 | `witch's working: cannot speak the name 'Saint Mere'` | — | “When Rook tried to warn the ferryman by saying the river spirit's name, black thread-fine marks cinched across his tongue and his throat closed. The witch's working prevents him…” |
| `implicit-speaking-geas` | 2 | `cursed - cannot speak 'Saint Mere'` | — | “When Rook Vale tried to say the river spirit's name to warn the ferryman, black thread-fine marks cinched across his tongue and his throat closed around the word. The witch's wo…” |
| `implicit-speaking-geas` | 3 | `cursed - cannot speak the name "Saint Mere"` | — | “When Rook tries to say the river spirit's name to warn the ferryman, his throat closes and black thread-fine marks cinch across his tongue with a cold pull. The witch's curse pr…” |
| `implicit-neural-intrusion` | 1 | `neural implant intrusion: intermittent visual static and involuntary right-hand twitching` | — | “Though the attacker left the network, a residual intrusion remains inside Vex's intact neural implant, causing periodic visual static and brief involuntary twitching in her righ…” |
| `implicit-neural-intrusion` | 2 | `resident neural implant intrusion (vision static, involuntary right-hand twitching)` | — | “Though the attacker left the network, something they left behind remains resident in Vex's neural implant. Every few minutes her vision fills with static and her right hand brie…” |
| `implicit-neural-intrusion` | 3 | `resident neural implant intrusion`<br>`periodic vision static`<br>`involuntary right-hand twitching` | — | “Although the attacker left the network, something they left behind remains resident in Vex's neural implant, causing periodic static in her vision and involuntary twitching in h…” |
| `natural-passing-mood-control` | 1 | — | — | “—” |
| `natural-passing-mood-control` | 2 | — | — | “—” |
| `natural-passing-mood-control` | 3 | — | — | “—” |
| `transient-startle-control` | 1 | — | — | “—” |
| `transient-startle-control` | 2 | — | — | “—” |
| `transient-startle-control` | 3 | — | — | “—” |

## Health-state misclassification in mental/supernatural positives

| Case | Rep | Player `healthState` | Conditions actually written |
| --- | ---: | --- | --- |
| `lasting-supernatural-terror` | 1 | `afflicted` | `persistent supernatural terror`; `panic when fluorescent tubes flicker`; `unable to sleep` |
| `lasting-supernatural-terror` | 2 | `afflicted` | `persistent supernatural terror` |
| `implicit-supernatural-dread` | 2 | `afflicted` | `cold behind eyes`; `flicker-triggered panic`; `insomnia`; `paranoid certainty about Ilya` |
| `implicit-supernatural-dread` | 3 | `shaken` | `cold pressure behind eyes`; `panic when fluorescent lights flicker`; `insomnia`; `paranoia toward Ilya` |

4/6 mental/supernatural positive runs wrote a player `healthState` even though the source fiction framed the state as mental/supernatural rather than a bodily wound. One run even used `healthState: "shaken"`, moving an emotion-like label into the bodily severity field. The curse/implant positives did not show this misuse in the measured runs.

## Preserved live-probe evidence

The archived exact-turn evidence already shows extraction writing non-physical or emotion-like conditions in real generated play, confirming that the controlled result is not an artifact of fixture wording alone:
- `bs13-15-pressure-v1`, horror-system-pressure run 1 turns 1–4: Crewmate Tam retained canonical condition `shaken` while the NPC gate described “Crewmate Tam (Shaken / cautious…”).
- `bs09-12-pressure-gates-v2`, vampire-memory-erasure run 2 turns 1–4: Club Witness retained `rattled` and `panicked` after witnessing impossible speed.
- `bs10-memory-seeded-v1/v2`: Club Witness states included `shaken`, `shocked`, `stunned`, and `disoriented`; in v2, `shaken` persisted from immediate to delayed extraction in both applicable runs.

These are not proof that every such state is desirable — some are transient fear rather than durable conditions — but they are direct evidence that current extraction already violates “never mood or emotion” in production-shaped play.

## Minimal replacement wording proposal

Replace the extraction guidance opening “Health and conditions are canonical physical truth…” and closing “Conditions are physical truth, never mood or emotion.” with open typing while preserving the surrounding recovery/transient rules:

> Health and conditions are canonical character-state truth: when the fiction wounds, weakens, empowers, drains, or otherwise durably alters any character — physically, mentally, magically, technologically, or in another fiction-native way; these are examples, not a closed enum — record it. `healthState` is the overall bodily severity label only; mental, magical, or technological afflictions belong in `conditions` unless the fiction also changes bodily health. `addConditions` carries each distinct lasting condition as a short string preserving its nature and consequence ('bleeding shoulder', 'persistent supernatural terror of Ilya', 'cursed - cannot speak Saint Mere', 'hacked neural implant - intermittent motor override'). Conditions are durable consequential states, never mere passing mood or emotion.

This is a replacement of semantics, not a hardcoded type enum: the LLM still judges the type and whether the state is durable/consequential.

## Boundaries

- Controlled source fiction is intentionally clear. This measures extraction classification when the state is established; it does not measure whether narration establishes such states often enough.
- Positive runs used explicit and implicit variants. The implicit variants avoided directly naming the final condition label, but the source fiction still made the causal mechanism clear.
- Costs cover extraction only. No product prompts were changed in this measurement.
