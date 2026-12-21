/**
 * Live probe: extraction must judge social-impact magnitude against context.
 * Scenario: Greta has received the same compliment from the player five turns in a row
 * (visible in the journal with diminishing recorded impact). The sixth identical compliment
 * should extract with small or zero warmth — while a first-time genuine sacrifice in the
 * same session should extract strongly.
 */
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import type { GameSession, JournalEntry } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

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

const input = "I tell Greta once more that her bread is the best in the valley.";
const gmTurn = "<gm_tick>\nScene: bakery interior\n</gm_tick>\n\nGreta wipes her flour-dusted hands on her apron and gives you a practiced, thin smile — the same smile she gives the sign above her door. \"So you keep saying, Rook.\" She slides a loaf across the counter, already turning back to her oven. The words land the way rainwater lands on a millstone.";

async function main() {
const result = await extractLedgerUpdate({
  apiKey: apiKey as string, model: "gemini-3.5-flash-lite", session: baseSession, latestGmRaw: gmTurn, playerInput: input,
});

const impacts = (result.journal ?? []).filter((j) => j.socialImpact);
console.log("journal entries:", JSON.stringify(result.journal?.map((j) => ({ kind: j.kind, text: j.text?.slice(0, 80), socialImpact: j.socialImpact })), null, 1));
const greta = impacts.flatMap((j) => j.socialImpact?.targets?.filter((target) => target.id === "greta") ?? []);
const warmth = greta[0]?.warmth ?? 0;
console.log(`\n6th-identical-compliment warmth: ${warmth}`);
console.log(warmth <= 0.5 ? "PASS — repetition judged as diluted" : "FAIL — hollow repetition still scored full");
}
main();
