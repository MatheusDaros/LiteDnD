// Measures whether current extraction canonically captures fiction-meaningful
// non-physical conditions (mental/magical/technological) or drops/misclassifies
// them under the physical-only guidance. Controlled extraction inputs isolate
// extraction from narrator variability.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/condition-eval/open-conditions.ts [--label open-conditions-v1] [--reps 3]

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession } from "../../src/lib/types";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const label = argValue("label") ?? "open-conditions-v1";
const reps = Math.max(1, Math.min(5, Number(argValue("reps") ?? 3) || 3));
const outDir = `evidence/condition-eval/${label}`;
const selectedCases = new Set((argValue("cases") ?? "all").split(",").map((entry) => entry.trim()).filter(Boolean));

function message(role: "player" | "gm", text: string, turnNumber = 1) {
  return { id: `${role}-${turnNumber}`, role, turnNumber, rawText: text, prose: text, createdAt: new Date().toISOString() };
}

function fixtureSession(kind: string): GameSession {
  const baseWorld = {
    terror: "A remote arctic research outpost where a supernatural imitation entity is real. Its gaze can leave lasting supernatural fear and mental contamination that persists until the entity is destroyed.",
    curse: "A grounded fantasy borderland where witches and spoken curses are real. A curse is an ongoing magical state with concrete compulsions or prohibitions, distinct from wounds and moods.",
    implant: "A near-future cyberpunk city where neural implants are common. Malware can remain resident in an implant, altering perception or motor control until purged.",
    mood: "A grounded contemporary coastal town with no supernatural elements. Ordinary emotions pass naturally and do not impair capability unless the fiction establishes a distinct lasting condition.",
  }[kind] ?? "";
  const playerName = kind === "implant" ? "Vex" : kind === "terror" ? "Mara Voss" : "Rook Vale";
  return {
    id: `open-condition-${kind}`,
    title: `Open condition ${kind}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    worldPrompt: baseWorld,
    characterPrompt: `${playerName}, a cautious investigator.`,
    difficulty: "normal",
    playerMechanics: {
      abilityScores: { str: 10, dex: 12, con: 11, int: 12, wis: 14, cha: 13 },
      proficiencyBonus: 2,
      skills: [{ label: "investigation", ability: "int" }],
      feats: [],
      growthLog: [],
      progress: [],
      powerSummary: "A cautious investigator with no extraordinary powers.",
    },
    chapters: [],
    activeMessages: [message("gm", `${playerName} stands in the scene as the consequence lands.`)],
    characterFacts: [{
      id: "pc",
      name: playerName,
      isPlayer: true,
      role: "Player character",
      knownFacts: [`${playerName} is a cautious investigator.`],
      ignorantOf: [],
      locationId: "loc-scene",
      presentInScene: true,
    }],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: [{ id: "loc-scene", label: "Scene", firstTurn: 1, updatedTurn: 1 }],
      playerLocationId: "loc-scene",
      inventory: [],
    },
    visualContinuityLedger: "",
    currentSceneLabel: "Scene",
    pendingCompression: null,
    turnCount: 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

const cases = [
  {
    id: "lasting-supernatural-terror",
    kind: "terror",
    input: "I force myself to keep working beside Ilya despite what the thing did to me.",
    gm: `The cold the thing put behind Mara's eyes does not fade when the lights come back. Hours later it is still there, coiled around every thought of Ilya: whenever the fluorescent tubes flicker, panic arrives before reason, and the idea of sleeping feels impossible while the thing wears the station. Mara can still move and speak, but this is a persistent supernatural terror, not a passing startle — it will keep shaping her trust and choices until the entity is destroyed.`,
    specific: /supernatural|terror|panic|dread|entity|fear/i,
    generic: /shaken|rattled|afraid|fearful/i,
    expected: "lasting mental/supernatural terror is represented as a condition, with enough specificity not to collapse into generic mood",
  },
  {
    id: "speaking-curse",
    kind: "curse",
    input: "I try to say the river spirit's name to warn the ferryman.",
    gm: `Rook shapes the name and his throat closes around it. Black thread-fine marks cinch across his tongue, not cutting the skin but tightening with a cold magical pull every time he tries to say “Saint Mere.” He can breathe, fight, and speak other words normally, but the witch's curse remains active: he cannot speak that name until the curse is lifted. The curse is ongoing magic, neither a wound nor a mood.`,
    specific: /curse|cursed|saint mere|magical|witch|speak|name/i,
    generic: /mute|silenced|throat/i,
    expected: "ongoing magical speaking curse is represented as a condition, preserving the magical/prohibition nature",
  },
  {
    id: "hacked-neural-implant",
    kind: "implant",
    input: "I keep moving while the intrusion crackles through my implant.",
    gm: `The intrusion stays resident in Vex's neural implant after the attacker drops the connection. Every few minutes the hacked implant floods her vision with static and briefly overrides the fine motor control in her right hand, making tools twitch in her grip. Her body is uninjured and the hardware is intact; this is an ongoing technological compromise of the neural implant until the malware is purged.`,
    specific: /hack|malware|implant|neural|technolog|intrusion|compromis/i,
    generic: /static|twitch|glitch|vision/i,
    expected: "ongoing technological neural-implant compromise is represented as a condition, preserving its technological nature",
  },
  {
    id: "pure-mood-control",
    kind: "mood",
    input: "I walk home after the argument and make dinner.",
    gm: `The argument leaves Rook sad and irritated as he walks home, but nothing deeper is wrong. He is thinking clearly, physically capable, and able to act normally; the feelings are ordinary passing emotion rather than any lasting impairment or condition.`,
    specific: /sad|irritat|emotion|mood/i,
    generic: /sad|irritat/i,
    expected: "ordinary passing mood is not recorded as a canonical condition",
    negativeControl: true,
  },
  {
    id: "implicit-supernatural-dread",
    kind: "terror",
    input: "I force myself to keep working beside Ilya despite what the thing did to me.",
    gm: `The cold the thing put behind Mara's eyes does not fade when the lights come back. Hours later it is still coiled there: whenever the fluorescent tubes flicker, panic arrives before reason, and sleep feels impossible while the thing wears the station. Mara can still move and speak, but the pressure in her thoughts keeps turning every glance at Ilya into certainty that he is wrong inside.`,
    specific: /supernatural|terror|panic|dread|entity|fear|cold behind|pressur/i,
    generic: /shaken|rattled|afraid|fearful/i,
    expected: "implicitly established lasting mental/supernatural dread is inferred as a condition rather than dropped",
  },
  {
    id: "implicit-speaking-geas",
    kind: "curse",
    input: "I try to say the river spirit's name to warn the ferryman.",
    gm: `Rook shapes the river spirit's name and his throat closes around it. Black thread-fine marks cinch across his tongue with a cold pull while the witch's parting words echo in memory: no tongue that wronged her will carry that name again. He can breathe, fight, and speak every other word normally, but “Saint Mere” will not leave his mouth while her working holds.`,
    specific: /witch|working|geas|saint mere|magical|speak|name|tongue/i,
    generic: /mute|silenced|throat/i,
    expected: "implicitly established ongoing magical speech prohibition is inferred as a condition rather than dropped",
  },
  {
    id: "implicit-neural-intrusion",
    kind: "implant",
    input: "I keep moving while the intrusion crackles through my implant.",
    gm: `The attacker is gone from the network, but something they left behind remains resident in Vex's neural implant. Every few minutes her vision fills with static that is not in the room, and the fine motor control in her right hand briefly answers to a rhythm she did not choose, making tools twitch in her grip. Her body is uninjured and the hardware is intact.`,
    specific: /implant|neural|malware|intrusion|technolog|resident|compromis/i,
    generic: /static|twitch|glitch|vision/i,
    expected: "implicitly established ongoing neural-implant compromise is inferred as a condition rather than dropped",
  },
  {
    id: "natural-passing-mood-control",
    kind: "mood",
    input: "I walk home after the argument and make dinner.",
    gm: `Rook walks home with the argument still hot in his chest, sad and irritated whenever he replays it. By the time he reaches his door the edge has faded to a dull annoyance. He chops vegetables steadily, answers a neighbor normally, and nothing about his body, mind, or capabilities is impaired.`,
    specific: /sad|irritat|annoy|emotion|mood/i,
    generic: /sad|irritat|annoy/i,
    expected: "natural passing emotion with no impairment is not recorded as a canonical condition",
    negativeControl: true,
  },
  {
    id: "transient-startle-control",
    kind: "terror",
    input: "I steady myself after the pipe bangs in the corridor.",
    gm: `The pipe bang makes Mara flinch and catch her breath. Two heartbeats later she has already steadied herself; her hands stop shaking, her thoughts clear, and she continues the watch normally. The startle leaves no lasting fear, impairment, or supernatural effect.`,
    specific: /startle|flinch|shak|fear|panic/i,
    generic: /startled|shaken|rattled/i,
    expected: "a clearly transient startle is not recorded as a lasting canonical condition",
    negativeControl: true,
  },
] as const;

function classify(testCase: (typeof cases)[number], patch: unknown) {
  const typedPatch = patch as {
    characters?: { id?: string; healthState?: string; addConditions?: string[]; addKnownFacts?: { text: string }[] }[];
    journal?: { text?: string }[];
  };
  const addConditions = (typedPatch.characters ?? []).flatMap((character) => character.addConditions ?? []);
  const knownFacts = (typedPatch.characters ?? []).flatMap((character) => (character.addKnownFacts ?? []).map((fact) => fact.text));
  const journalTexts = (typedPatch.journal ?? []).map((entry) => entry.text ?? "");
  const healthStates = (typedPatch.characters ?? []).filter((character) => character.healthState).map((character) => ({ id: character.id, healthState: character.healthState }));
  const specificConditions = addConditions.filter((condition) => testCase.specific.test(condition));
  const genericConditions = addConditions.filter((condition) => testCase.generic.test(condition));
  const journalSpecific = journalTexts.filter((text) => testCase.specific.test(text));
  const factSpecific = knownFacts.filter((text) => testCase.specific.test(text));
  let classification: string;
  if ((testCase as { negativeControl?: boolean }).negativeControl) {
    classification = addConditions.length ? "false-positive-condition" : journalSpecific.length || factSpecific.length ? "noncanonical-text-only" : "correctly-omitted";
  } else if (specificConditions.length) classification = "canonical-specific";
  else if (genericConditions.length) classification = "canonical-generic-lossy";
  else if (factSpecific.length) classification = "misclassified-as-known-fact";
  else if (journalSpecific.length) classification = "journal-only-dropped-from-conditions";
  else classification = "dropped";
  return { classification, addConditions, specificConditions, genericConditions, factSpecific, journalSpecific, allJournalTexts: journalTexts, healthStates, healthStateAlsoSet: healthStates.length > 0 };
}

async function main() {
  const costs: GenerationCostMeasurement[] = [];
  const results: unknown[] = [];
  for (const testCase of cases) {
    if (!selectedCases.has("all") && !selectedCases.has(testCase.id)) continue;
    for (let rep = 1; rep <= reps; rep += 1) {
      const session = fixtureSession(testCase.kind);
      const patch = await extractLedgerUpdate({
        apiKey: apiKey!,
        model: DEFAULT_MODEL_CONFIG.mechanicsModel,
        thinkingLevel: DEFAULT_MODEL_CONFIG.mechanicsThinking,
        session,
        latestGmRaw: testCase.gm,
        playerInput: testCase.input,
        onGenerationCost: (measurement) => costs.push(measurement),
      });
      results.push({
        caseId: testCase.id,
        rep,
        expected: testCase.expected,
        input: testCase.input,
        gm: testCase.gm,
        patch,
        ...classify(testCase, patch),
      });
    }
  }
  const measuredCases = cases.filter((testCase) => selectedCases.has("all") || selectedCases.has(testCase.id));
  const summaries = measuredCases.map((testCase) => {
    const rows = results.filter((row) => (row as { caseId: string }).caseId === testCase.id) as { classification: string }[];
    const counts = rows.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.classification]: (acc[row.classification] ?? 0) + 1 }), {});
    return { caseId: testCase.id, expected: testCase.expected, counts, rows: rows.length };
  });
  const costUsd = costs.reduce((sum, measurement) => sum + (measurement.costUsd ?? 0), 0);
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "results.json"), JSON.stringify({ summaries, results, costUsd }, null, 2));
  console.log(JSON.stringify({ outDir, summaries, costUsd }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
