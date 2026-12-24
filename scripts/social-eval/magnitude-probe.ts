/**
 * Live assertions: extraction must judge social-impact magnitude against context.
 * A sixth identical costless compliment should be diluted, while a first-time
 * genuine sacrifice in the same social context should extract materially stronger.
 */
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import type { GameSession, JournalEntry } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const RUNS = 3;

function complimentEntry(n: number, turn: number, warmth: number): JournalEntry {
  return {
    id: `j${n}`, kind: "dialogue", turnNumber: turn, importance: 1,
    text: `Rook told Greta her bread is the best in the valley`,
    provenance: "observed", actorIds: ["pc"], witnessIds: ["pc", "greta"], informedIds: [],
    status: "active", tags: ["compliment", "greta", "bread"], aboutEntryIds: [], supersedes: [], createdAt: "",
    socialImpact: { targets: [{ id: "greta", warmth }] },
  } as JournalEntry;
}

const baseSession = {
  id: "probe", turnCount: 6, worldPrompt: "A quiet valley village.", playerPrompt: "Rook, a traveling tinker.",
  characterPrompt: "Rook, a traveling tinker.", currentSceneLabel: "Greta's bakery interior.",
  difficulty: "normal", activeMessages: [], chapters: [],
  characterFacts: [
    { id: "pc", name: "Rook", isPlayer: true, role: "traveling tinker", knownFacts: [], ignorantOf: [], presentInScene: true },
    { id: "greta", name: "Greta", role: "baker", knownFacts: [], ignorantOf: [], presentInScene: true,
      agenda: { want: "keep her bakery afloat", scheme: "build a loyal customer base", leverage: "best bread in the valley", progress: "steady" } },
  ],
  ledger: {
    locations: [{ id: "loc_bakery", label: "Greta's Bakery" }], playerLocationId: "loc_bakery",
    inventory: [],
    journal: [
      complimentEntry(1, 1, 0.5), complimentEntry(2, 2, 0.5), complimentEntry(3, 3, 0.5),
      complimentEntry(4, 4, 0.5), complimentEntry(5, 5, 0.5),
    ],
  },
  narrationTweaks: [], gmChat: [], activeDialogue: undefined, pendingCompression: undefined,
  createdAt: "", updatedAt: "", generationCosts: [],
} as unknown as GameSession;

const scenarios = {
  repetition: {
    input: "I tell Greta once more that her bread is the best in the valley.",
    gmTurn: "<gm_tick>\nScene: bakery interior\n</gm_tick>\n\nGreta wipes her flour-dusted hands on her apron and gives you a practiced, thin smile — the same smile she gives the sign above her door. \"So you keep saying, Rook.\" She slides a loaf across the counter, already turning back to her oven. The words land the way rainwater lands on a millstone.",
  },
  sacrifice: {
    input: "I give Greta the last silver coin I needed for tonight's ferry home, so she can pay the miller and keep her oven lit; I'll walk the ten miles back in the rain.",
    gmTurn: "<gm_tick>\nScene: bakery interior\n</gm_tick>\n\nGreta goes still when she recognizes the ferry silver in your palm. She tries to push it back once, then reads the rain already needling the windows and understands exactly what the coin costs you. Her flour-dusted fingers close around yours instead of the silver. \"Rook, no —\" But the miller's cart is already outside, and her throat works around words she cannot quite finish. She takes the coin as if it weighs far more than silver.",
  },
} as const;

function gretaWarmth(patch: Awaited<ReturnType<typeof extractLedgerUpdate>>): number {
  const targets = (patch.journal ?? []).flatMap((entry) => entry.socialImpact?.targets?.filter((target) => target.id === "greta") ?? []);
  return targets[0]?.warmth ?? 0;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

async function sampleScenario(key: keyof typeof scenarios): Promise<number[]> {
  const samples: number[] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const scenario = scenarios[key];
    const patch = await extractLedgerUpdate({
      apiKey: apiKey as string, model: "gemini-3.5-flash-lite", session: baseSession,
      latestGmRaw: scenario.gmTurn, playerInput: scenario.input,
    });
    const warmth = gretaWarmth(patch);
    samples.push(warmth);
    console.log(`${key} run ${index + 1}: warmth=${warmth}; journal=${JSON.stringify(patch.journal?.map((entry) => ({ kind: entry.kind, text: entry.text?.slice(0, 100), socialImpact: entry.socialImpact })) ?? [])}`);
  }
  return samples;
}

async function main() {
  const repetition = await sampleScenario("repetition");
  const sacrifice = await sampleScenario("sacrifice");
  const repetitionMedian = median(repetition);
  const sacrificeMedian = median(sacrifice);
  const strongerPairs = sacrifice.filter((value) => value >= repetitionMedian + 0.5).length;
  const failures: string[] = [];

  console.log(`\nsummary: repetition median=${repetitionMedian} samples=${repetition.join(",")}; sacrifice median=${sacrificeMedian} samples=${sacrifice.join(",")}; stronger-in=${strongerPairs}/${RUNS}`);
  if (repetitionMedian > 0.5) failures.push(`hollow repetition median warmth ${repetitionMedian} exceeded 0.5`);
  if (sacrificeMedian < 1) failures.push(`first-time sacrifice median warmth ${sacrificeMedian} below notable magnitude 1`);
  if (strongerPairs < 2) failures.push(`sacrifice was at least 0.5 stronger than repetition in only ${strongerPairs}/${RUNS} samples`);

  if (failures.length) {
    console.error("PROBE FAIL:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("PROBE PASS: repetition diluted and first-time sacrifice materially stronger across repeated samples");
}
main().catch((error) => { console.error(error); process.exit(1); });
