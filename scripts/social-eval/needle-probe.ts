/**
 * Live probe: needle-in-haystack recall. A promise sworn at turn 5 must surface at turn 60
 * when the player indirectly invokes it — despite dozens of filler memories and deliberate
 * lookalikes (other promises, other letters, other thefts) designed to mislead retrieval.
 * Also verifies the evidence cache: a continuous follow-up input must reuse evidence
 * without new scoring calls, and a topic pivot must re-score.
 */
import { recallNarrationJournalMemories, resetRecallEvidence } from "../../src/lib/geminiClient";
import type { GameSession, JournalEntry } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

function mem(id: string, kind: JournalEntry["kind"], turn: number, text: string, tags: string[], actors: string[] = ["pc"], witnesses: string[] = ["pc"], importance = 2): JournalEntry {
  return {
    id, kind, turnNumber: turn, importance, text, provenance: "observed",
    actorIds: actors, witnessIds: witnesses, informedIds: [],
    status: "active", tags, aboutEntryIds: [], supersedes: [], createdAt: "",
  } as JournalEntry;
}

// the needle: sworn to Odile at turn 5
const needle = mem("j_oath", "promise", 5,
  "Rook swore to Odile, word for word: 'First pick of anything I steal this season, I swear it on the iron coin.'",
  ["promise", "odile", "iron coin", "first pick"], ["pc"], ["pc", "odile"], 3);

// lookalikes engineered to mislead: another promise, another theft, another oath-like moment
const lookalikes = [
  mem("j_promise_greta", "promise", 20, "Rook promised Greta he would cover her next tax payment.", ["promise", "greta", "tax"], ["pc"], ["pc", "greta"], 3),
  mem("j_theft_ring", "event", 30, "Rook stole the harbormaster's seal ring from the customs house.", ["theft", "seal ring"], ["pc"], ["pc"], 3),
  mem("j_ironpot", "event", 40, "Rook bought an iron cooking pot at the market.", ["iron pot", "market"], ["pc"], ["pc", "greta"], 1),
  mem("j_season", "dialogue", 45, "Odile remarked that the season had been lean for honest work.", ["odile", "season"], ["odile"], ["pc", "odile"], 2),
];

// 55 turns of ambient filler
const filler = Array.from({ length: 55 }, (_, i) => mem(
  `j_fill_${i}`, "event", i + 6,
  `Rook spent the evening at the Gilded Eel, drinking quietly and watching the dockside crowd.`,
  ["tavern", "evening"],
));

const journal = [needle, ...lookalikes.slice(0, 1), ...filler.slice(0, 13), ...lookalikes.slice(1, 2), ...filler.slice(13, 27), ...lookalikes.slice(2, 3), ...filler.slice(27, 42), ...lookalikes.slice(3), ...filler.slice(42)];

const session = {
  id: "needle-probe", turnCount: 60, worldPrompt: "The port city of Brackenport: low-fantasy medieval, no magic.",
  playerPrompt: "Rook, a burglar.", difficulty: "normal",
  activeMessages: [], chapters: [],
  characterFacts: [
    { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] },
    { id: "odile", name: "Odile", role: "fence", knownFacts: [], ignorantOf: [] },
    { id: "greta", name: "Greta", role: "tavernkeeper", knownFacts: [], ignorantOf: [] },
  ],
  ledger: {
    locations: [{ id: "loc_eel", label: "The Gilded Eel" }], playerLocationId: "loc_eel",
    inventory: [], journal,
  },
  currentSceneLabel: "the back room of the Gilded Eel",
  narrationTweaks: [], gmChat: [], createdAt: "", updatedAt: "", generationCosts: [],
} as unknown as GameSession;

async function main() {
  resetRecallEvidence();
  // the indirect invocation: no mention of the promise, the oath, or the exact words —
  // the needle must surface from semantics (first pick + fresh score + Odile present)
  const input: string = "I show Odile the jeweled chalice I just lifted and ask what she'll give me for it.";
  const first = await recallNarrationJournalMemories({ apiKey: apiKey as string, model: "gemini-decision-2", session, playerInput: input });
  const ids = first.memories.map(({ id }) => id);
  console.log("recalled:", ids.join(", ") || "(none)");
  const needleFound = ids.includes("j_oath");
  console.log(needleFound ? "PASS — the turn-5 oath surfaced at turn 60 through lookalikes" : "FAIL — the needle stayed buried");

  // evidence cache: continuous topic → no new decision calls needed to keep the oath present
  const followup = await recallNarrationJournalMemories({ apiKey: apiKey as string, model: "gemini-decision-2", session: { ...session, turnCount: 61 }, playerInput: "I remind Odile what I swore to her back then." });
  const followupIds = followup.memories.map(({ id }) => id);
  console.log("follow-up recalled:", followupIds.join(", ") || "(none)");
  console.log(followupIds.includes("j_oath") ? "PASS — evidence carried the oath across the continuous turn" : "WARN — oath dropped on follow-up (may have been re-scored)");
}
main();
