// Live assertions: (1) the growth adjudicator awards feat-kind progress for fiction
// that trains a discrete power; (2) the dice gate treats a sheet feat as personal
// canon — routine safe use needs no check, opposed use is uncertain, and the same
// impossible move without the feat is not treated as a real capability.
import { assessChapterGrowth, assessDiceGate } from "../../src/lib/geminiClient";
import { DEFAULT_MODEL_CONFIG, type GameSession } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const GROWTH_MODEL = "gemini-3.5-flash-lite";
const DECISION_MODEL = DEFAULT_MODEL_CONFIG.decisionModel;
const RUNS = 3;

const baseMechanics = {
  abilityScores: { str: 12, dex: 14, con: 11, int: 13, wis: 12, cha: 10 },
  proficiencyBonus: 2,
  skills: [{ label: "brawling", ability: "str" as const }],
  feats: [] as string[],
  growthLog: [],
  progress: [],
  powerSummary: "a nimble martial adept",
};

function makeSession(feats: string[], powerSummary: string): GameSession {
  return {
    id: "probe",
    difficulty: "normal",
    worldPrompt: "A grounded low-magic martial city where supernatural shockwave techniques are legends, not ordinary public powers.",
    characterPrompt: "Wren, a disciplined martial adept training under Master Ilena.",
    currentSceneLabel: "Master Ilena's empty courtyard at dawn, with a wooden practice dummy in the center.",
    activeMessages: [],
    playerMechanics: { ...baseMechanics, feats, powerSummary },
    characterFacts: [{ id: "pc", name: "Wren", isPlayer: true, role: "martial adept", knownFacts: [], ignorantOf: [], presentInScene: true }],
    ledger: { locations: [], inventory: [], journal: [] },
  } as unknown as GameSession;
}

const featSession = makeSession(["thunder palm"], "a nimble martial adept who has genuinely mastered the thunder palm striking technique");
const untrainedSession = makeSession([], "a nimble martial adept with ordinary brawling training");

const featChapter = `Chapter 3: The Dragon's Coil
Wren spent the week in Master Ilena's courtyard learning the technique the old woman called the thunder palm. The first day Ilena demonstrated once — a strike that snapped the practice dummy's spine with a crack like a breaking mast — then corrected Wren's stance for hours: weight in the back leg, breath held until the instant of release, the hips driving before the fist. Wren drilled the motion a hundred times against the post until her knuckles split and wrapped them in cloth and drilled again. On the third day Ilena tested her with a wooden sword, forcing Wren to use the thunder palm's opening step to slip inside the guard, and Wren failed again and again until near dusk she finally broke through and her palm cracked against Ilena's ribs — the master smiled for the first time. The rest of the week Wren practiced the strike at dawn and dusk, breaking three more practice posts, until the motion stopped requiring thought. In between she ran errands for the guild, shared meals with the other students, and nursed her bruises, but always she returned to the courtyard and the drill.`;

function majority(values: boolean[]): boolean {
  return values.filter(Boolean).length >= Math.ceil(values.length / 2);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

async function sampleGate(session: GameSession, playerInput: string): Promise<boolean[]> {
  const samples: boolean[] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const result = await assessDiceGate({ apiKey: apiKey as string, model: DECISION_MODEL, session, playerInput });
    samples.push(result.requiresCheck);
  }
  return samples;
}

async function main() {
  const failures: string[] = [];

  const awards: string[][] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const result = await assessChapterGrowth({ apiKey: apiKey as string, model: GROWTH_MODEL, session: featSession, chapterText: featChapter });
    const kinds = result.map((award) => `${award.kind}/${award.target}:${award.amount}`);
    awards.push(kinds);
    console.log(`growth run ${index + 1}:`, JSON.stringify(kinds));
  }
  const featRuns = awards.filter((kinds) => kinds.some((award) => award.startsWith("feat/"))).length;
  const featAmounts = awards.map((kinds) => {
    const amounts = kinds.filter((award) => award.startsWith("feat/")).map((award) => Number(award.split(":").pop() ?? 0));
    return amounts.reduce((sum, amount) => sum + amount, 0);
  });
  console.log(`feat-award runs: ${featRuns}/${RUNS}; median total feat amount: ${median(featAmounts)}`);
  if (featRuns < 2) failures.push(`feat-kind growth appeared in only ${featRuns}/${RUNS} runs`);

  const gateCases = [
    {
      label: "routine safe use of an acquired feat",
      session: featSession,
      input: "I use the thunder palm on the wooden practice dummy in the empty courtyard.",
      expected: false,
    },
    {
      label: "opposed use of an acquired feat",
      session: featSession,
      input: "I use the thunder palm against Master Ilena while she actively defends and tries to counter me.",
      expected: true,
    },
    {
      label: "same supernatural move without the feat",
      session: untrainedSession,
      input: "I use the thunder palm to shatter the stone wall with a supernatural shockwave.",
      expected: false,
    },
  ];

  for (const test of gateCases) {
    const samples = await sampleGate(test.session, test.input);
    const verdict = majority(samples);
    console.log(`${test.label}: requiresCheck samples=${samples.join(",")}; majority=${verdict}; expected=${test.expected}`);
    if (verdict !== test.expected) failures.push(`${test.label}: expected requiresCheck=${test.expected}, got samples ${samples.join("/")}`);
  }

  if (failures.length) {
    console.error("PROBE FAIL:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("PROBE PASS: feat growth and dice-gate canon assertions held across repeated samples");
}
main().catch((error) => { console.error(error); process.exit(1); });
