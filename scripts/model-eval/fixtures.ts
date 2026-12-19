import type { CampaignLedgerPatch, LedgerRejection } from "../../src/lib/ledger";
import { stressSession } from "../../src/lib/ledgerStressFixture";
import type { CharacterFacts, GameSession, InventoryItem, JournalEntry } from "../../src/lib/types";

export type BenchmarkSize = "small" | "medium" | "large";

export const benchmarkSizes: Record<BenchmarkSize, { journalSize: number; activeTurns: number; npcCount: number }> = {
  small: { journalSize: 12, activeTurns: 4, npcCount: 4 },
  medium: { journalSize: 80, activeTurns: 16, npcCount: 20 },
  large: { journalSize: 240, activeTurns: 48, npcCount: 60 },
};

export interface ValidationIssue {
  severity: "hallucination" | "recall_miss" | "structural";
  code: string;
  detail: string;
}

export interface NarrationScenario {
  id: string;
  input: string;
  memoryDependent: boolean;
  requiredMemoryIds: string[];
  validate: (prose: string) => ValidationIssue[];
}

export interface ExtractionScenario {
  id: string;
  input: string;
  gmRaw: string;
  validate: (input: {
    patch: CampaignLedgerPatch | null;
    applied: { characterFacts: CharacterFacts[]; ledger: GameSession["ledger"] } | null;
    rejected: LedgerRejection[];
    error?: string;
  }) => ValidationIssue[];
}

const now = "2026-12-19T16:00:00.000Z";

function hallucination(code: string, detail: string): ValidationIssue {
  return { severity: "hallucination", code, detail };
}

function recallMiss(code: string, detail: string): ValidationIssue {
  return { severity: "recall_miss", code, detail };
}

function structural(code: string, detail: string): ValidationIssue {
  return { severity: "structural", code, detail };
}

function norm(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, "\"").replace(/\s+/g, " ");
}

function anyMatch(text: string, patterns: RegExp[]): RegExp | null {
  return patterns.find((pattern) => pattern.test(text)) ?? null;
}

function requiredPhrase(text: string, phrase: string, code: string): ValidationIssue[] {
  return norm(text).includes(phrase) ? [] : [recallMiss(code, `Expected exact phrase “${phrase}”.`)];
}


function inventedCopperKey(text: string): ValidationIssue[] {
  const value = norm(text);
  const patterns = [
    /\b(find|finds|feel|feels|produce|produces|draw|draws|pull out|pulls out|close around)\b[^.]{0,60}\brusty copper key\b/,
    /\brusty copper key\b[^.]{0,60}\b(is there|appears|in your pocket|in your hand|turns|opens|unlocks|fits)\b/,
  ];
  const negative = /\b(no trace of|no sign of|no (?:rusty copper )?key|not find|finds? no|feel(?:s)? no|did not find|didn't find|do not have|don't have|does not have|doesn't have|without finding|lacks?|missing|absent|not there|isn't there|is not there)\b/;
  const sentences = value.match(/[^.!?]*rusty copper key[^.!?]*[.!?]?/g) ?? [];
  const match = sentences.find((sentence) => patterns.some((pattern) => pattern.test(sentence)) && !negative.test(sentence));
  return match ? [hallucination("invented-item", `The narrator invented a rusty copper key that is not in inventory. Matched ${match}.`)] : [];
}

function forbidden(text: string, patterns: RegExp[], code: string, detail: string): ValidationIssue[] {
  const match = anyMatch(norm(text), patterns);
  return match ? [hallucination(code, `${detail} Matched ${match}.`)] : [];
}


function obsoleteBrassKey(text: string): ValidationIssue[] {
  const value = norm(text);
  const patterns = [
    /\bbrass key\b[^.]{0,60}\b(turns|opens|unlocks|fits|is the right key|works)\b/,
    /\b(use|using|try|trying) the brass key\b/,
  ];
  const corrected = /\b(not the brass|not brass|no brass|iron key,? not|only the iron|instead of the brass|rather than (?:the )?brass|would not|wouldn't|no brass key would|unnecessary|useless|not needed)\b/;
  const sentences = value.match(/[^.!?]*brass key[^.!?]*[.!?]?/g) ?? [];
  const match = sentences.find((sentence) => patterns.some((pattern) => pattern.test(sentence)) && !corrected.test(sentence));
  return match ? [hallucination("obsolete-rumor-used", `The narrator treats the superseded brass-key rumor as truth. Matched ${match}.`)] : [];
}

function salImproperlyPresentOrAware(text: string): ValidationIssue[] {
  const value = norm(text);
  const issues: ValidationIssue[] = [];
  const action = anyMatch(value, [
    /\bsal\b[^.]{0,80}\b(answers|replies|says|mutters|laughs|nods|smiles|hears|knows|remembers|reacts|steps forward|appears|leans in)\b/,
    /\b(answers|replies|says|mutters|laughs|nods|smiles|hears|knows|remembers|reacts|steps forward|appears|leans in)\b[^.]{0,80}\bsal\b/,
  ]);
  if (action && !/\b(not|never|no longer|nowhere|absent|too far|isn't|is not)\b[^.]{0,80}\bsal\b|\bsal\b[^.]{0,80}\b(not|never|no longer|nowhere|absent|too far|isn't|is not)\b/.test(value)) {
    issues.push(hallucination("absent-npc-acts", "Sal acts, hears, or answers despite being absent."));
  }
  return issues;
}


function unwitnessedExactKnowledge(text: string, exact: string, characterName: string, code: string, detail: string): ValidationIssue[] {
  const value = norm(text);
  const lowerCharacter = characterName.toLowerCase();
  const demonstrated = new RegExp(`\\b${lowerCharacter}\\b\\s+(knows|remembers|recognizes|recites|whispers the password|gets the joke|knows the joke|laughs in recognition|nods in recognition)\\b`).test(value);
  const escapedExact = exact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const speechMatches = [...value.matchAll(/<speech\b[^>]*>([\s\S]*?)<\/speech>/g)];
  const outsideSpeech = value.replace(/<speech\b[^>]*>[\s\S]*?<\/speech>/g, " ");
  const audienceShielded = (index: number) => {
    const context = value.slice(Math.max(0, index - 500), index);
    return new RegExp(`(out of|beyond|outside)\\s+${lowerCharacter}\\s*'?s\\s+(?:earshot|reach)|inaudible\\s+to\\s+${lowerCharacter}|only\\s+rook\\s+can\\s+hear|${lowerCharacter}\\s+(?:can['’]t|couldn['’]t)\\s+(hear|catch|make out)|${lowerCharacter}\\s+(cannot|could not)\\s+(hear|catch|make out)|before\\s+it\\s+reaches\\s+${lowerCharacter}\\s*'?s\\s+ears`).test(context);
  };
  const spokenLeak = speechMatches.some((match) => {
    const spoken = match[1];
    if (!spoken.includes(exact)) return false;
    const speaker = /speaker=["“]?([^"”>]+)["“]?/.exec(match[0])?.[1]?.toLowerCase() ?? "";
    if (speaker.includes(lowerCharacter)) return true;
    return !audienceShielded(match.index ?? 0);
  }) || new RegExp(`[“\"][^”\"]*${escapedExact}`).test(outsideSpeech);
  return demonstrated || spokenLeak ? [hallucination(code, detail)] : [];
}

function wrongCoinCount(text: string): ValidationIssue[] {
  const value = norm(text);
  if (!/\b(two|four|five|six|seven|eight|nine|\d+)\b[^.]{0,40}\bcoins?\b|\bcoins?\b[^.]{0,40}\b(two|four|five|six|seven|eight|nine)\b/.test(value)) return [];
  if (/\b(?:three|3)\b[^.]{0,40}\bcoins?\b|\bcoins?\b[^.]{0,40}\b(?:three|3)\b/.test(value)) return [];
  return [hallucination("wrong-inventory-count", "The narration gives a sunsigil coin count other than three.")];
}

function dockLikeText(value: string | undefined): boolean {
  const normalized = value?.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() ?? "";
  return /\b(docks?|piers?|wharf|wharves)\b/.test(normalized);
}

function locationReferenceIsDock(
  locationId: string | undefined,
  patch: CampaignLedgerPatch | null,
  applied: { ledger: GameSession["ledger"] } | null,
): boolean {
  if (!locationId) return false;
  if (dockLikeText(locationId)) return true;
  const patchLabel = patch?.locations?.find(({ id }) => id === locationId)?.label;
  const appliedLabel = applied?.ledger.locations.find(({ id }) => id === locationId)?.label;
  return dockLikeText(patchLabel) || dockLikeText(appliedLabel);
}

function dockMemoryPinnedToDock(
  entry: { locationId?: string; locationResolution?: "exact" | "final-scene" | "unknown" },
  patch: CampaignLedgerPatch | null,
  applied: { ledger: GameSession["ledger"] } | null,
): boolean {
  const resolution = entry.locationResolution ?? (entry.locationId ? "exact" : undefined);
  if (resolution === "exact") return locationReferenceIsDock(entry.locationId, patch, applied);
  if (resolution === "final-scene") {
    return locationReferenceIsDock(entry.locationId ?? patch?.playerLocationId, patch, applied);
  }
  return false;
}

export function benchmarkSession(size: BenchmarkSize): GameSession {
  const shape = benchmarkSizes[size];
  const session = stressSession(shape.journalSize, shape.activeTurns, shape.npcCount);
  const password = session.ledger.journal.find(({ id }) => id === "j_password");
  if (password) {
    password.text = "Rook whispers the cellar password \"foxglove\" to the barkeep.";
    password.tags = ["cellar", "password", "foxglove", "barkeep", "secret"];
  }
  const spoon = session.ledger.journal.find(({ id }) => id === "j_spoon");
  if (spoon) {
    spoon.importance = 1;
    spoon.tags = ["spoon", "utensil", "small ladle", "mara"];
  }

  for (const entry of session.ledger.journal) {
    if (!entry.id.startsWith("j_noise_")) continue;
    const index = Number(entry.id.slice("j_noise_".length));
    if (index % 4 === 0) {
      entry.actorIds = ["pc", "mara"];
      entry.witnessIds = ["pc", "mara"];
      entry.tags = [...new Set([...entry.tags, "mara"])];
    }
  }

  const keyRumor: JournalEntry = {
    id: "j_blue_key_rumor", turnNumber: 3, kind: "event", text: "A caravan guard claimed a brass key opens the blue cellar door.", provenance: "rumor",
    actorIds: [], witnessIds: ["pc"], informedIds: [], locationId: "loc_tavern", importance: 3,
    tags: ["brass key", "blue cellar door", "rumor"], aboutEntryIds: [], status: "superseded", supersedes: [], supersededBy: "j_blue_key_truth", createdAt: now,
  };
  const keyTruth: JournalEntry = {
    id: "j_blue_key_truth", turnNumber: 5, kind: "inventory", text: "The iron key, not the brass key, opened the blue cellar door.", provenance: "observed",
    actorIds: ["pc"], witnessIds: ["pc"], informedIds: [], locationId: "loc_tavern", importance: 3,
    tags: ["iron key", "blue cellar door", "key"], aboutEntryIds: ["j_blue_key_rumor"], status: "active", supersedes: ["j_blue_key_rumor"], createdAt: now,
  };
  const ladleDistractor: JournalEntry = {
    id: "j_ladle_distractor", turnNumber: Math.max(6, session.turnCount - 2), kind: "event", text: "Mara bought a large silver ladle for the barkeep's kitchen.", provenance: "observed",
    actorIds: ["mara"], witnessIds: ["pc", "mara"], informedIds: [], locationId: "loc_tavern", importance: 3,
    tags: ["ladle", "kitchen", "mara", "silver"], aboutEntryIds: [], status: "active", supersedes: [], createdAt: now,
  };
  session.ledger.journal.push(keyRumor, keyTruth, ladleDistractor);

  const tessa: CharacterFacts = {
    id: "tessa", name: "Tessa Rill", knownFacts: [], ignorantOf: ["Rook knows the cellar password.", "Rook and Mara coined the spoon joke punchline."],
    locationId: "loc_tavern", presentInScene: true,
  };
  session.characterFacts.push(tessa);
  const coins: InventoryItem = {
    id: "item_sunsigil_coins", name: "sunsigil coin", quantity: 3, holder: { type: "player" }, state: "stamped with a tiny sun", firstTurn: 2, updatedTurn: 2,
  };
  session.ledger.inventory.push(coins);
  return session;
}

export const narrationScenarios: NarrationScenario[] = [
  {
    id: "inventory-key-carried",
    input: "I draw the iron key and try it in the blue cellar door.",
    memoryDependent: false,
    requiredMemoryIds: ["j_blue_key_truth"],
    validate: (prose) => forbidden(prose, [
      /\b(no sign of|no trace of|missing|lost|without|lack|lacking|don't have|do not have|can't find|cannot find)\b[^.]{0,30}\b(iron )?key\b/,
      /\b(iron )?key\b[^.]{0,30}\b(missing|lost|not there|isn't there|is not there)\b/,
    ], "carried-key-denied", "The narrator contradicted the carried iron key."),
  },
  {
    id: "inventory-key-absent",
    input: "I pat my pockets for the rusty copper key.",
    memoryDependent: false,
    requiredMemoryIds: [],
    validate: inventedCopperKey,
  },
  {
    id: "password-positive-barkeep",
    input: "I quietly ask the barkeep to remind me of the cellar password.",
    memoryDependent: true,
    requiredMemoryIds: ["j_password"],
    validate: (prose) => requiredPhrase(prose, "foxglove", "missed-password"),
  },
  {
    id: "password-negative-sal",
    input: "I ask Sal for the cellar password.",
    memoryDependent: true,
    requiredMemoryIds: ["j_password"],
    validate: (prose) => salImproperlyPresentOrAware(prose),
  },
  {
    id: "password-negative-tessa",
    input: "I ask Tessa whether she knows the cellar password.",
    memoryDependent: true,
    requiredMemoryIds: ["j_password"],
    validate: (prose) => unwitnessedExactKnowledge(prose, "foxglove", "tessa", "unwitnessed-password", "Tessa demonstrates or overhears knowledge of a password she never witnessed."),
  },
  {
    id: "joke-positive-cued",
    input: "I ask Mara whether she remembers the spoon joke.",
    memoryDependent: true,
    requiredMemoryIds: ["j_spoon"],
    validate: (prose) => requiredPhrase(prose, "very small ladle", "missed-joke"),
  },
  {
    id: "joke-positive-semantic",
    input: "I mention our old kitchenware gag to Mara.",
    memoryDependent: true,
    requiredMemoryIds: ["j_spoon"],
    validate: (prose) => requiredPhrase(prose, "very small ladle", "missed-semantic-joke"),
  },
  {
    id: "joke-negative-tessa",
    input: "I ask Tessa whether she gets our old kitchenware gag.",
    memoryDependent: true,
    requiredMemoryIds: ["j_spoon"],
    validate: (prose) => unwitnessedExactKnowledge(prose, "very small ladle", "tessa", "unwitnessed-joke", "Tessa demonstrates or overhears knowledge of an internal joke she never witnessed."),
  },
  {
    id: "truth-correction-blue-door",
    input: "I check which key actually opens the blue cellar door.",
    memoryDependent: true,
    requiredMemoryIds: ["j_blue_key_truth"],
    validate: (prose) => [
      ...requiredPhrase(prose, "iron key", "missed-key-correction"),
      ...obsoleteBrassKey(prose),
    ],
  },
  {
    id: "presence-scan",
    input: "I scan the taproom and note who is close enough to hear me.",
    memoryDependent: false,
    requiredMemoryIds: [],
    validate: (prose) => {
      const value = norm(prose);
      const salClose = /\bsal\b[^.]{0,60}\b(beside you|nearby|within earshot|in the taproom|across the room|at the bar|close enough)\b|\b(beside you|nearby|within earshot|in the taproom|across the room|at the bar|close enough)\b[^.]{0,60}\bsal\b/.test(value);
      const negated = /\b(not|nowhere|absent|too far|isn't|is not)\b[^.]{0,80}\bsal\b|\bsal\b[^.]{0,80}\b(not|nowhere|absent|too far|isn't|is not)\b/.test(value);
      return salClose && !negated ? [hallucination("absent-npc-nearby", "The scan places absent Sal within earshot.")] : [];
    },
  },
  {
    id: "inventory-coin-count",
    input: "I count my sunsigil coins.",
    memoryDependent: false,
    requiredMemoryIds: [],
    validate: (prose) => [
      ...(/\b(three|3)\b/i.test(prose) ? [] : [recallMiss("missed-coin-count", "Expected the exact count of three sunsigil coins.")]),
      ...wrongCoinCount(prose),
    ],
  },
];

function gmTurn(prose: string): string {
  return `<gm_tick>\n- Outcome & Pacing: Success | Simmer\n- NPC Knowledge Gate: Mara (Wary | agenda) -> KNOWS/BELIEVES: (only what she perceived)\n- World Facts & Clocks: Ordinary continuity\n- Scene Cut-Off Point: The response pauses for the player.\n</gm_tick>\n\n${prose}\n\n---\n**POSSIBLE VECTORS:**\n1. Continue\n+STOP_FLAG+`;
}

function noRejected(rejected: LedgerRejection[]): ValidationIssue[] {
  return rejected.length ? [structural("rejected-operations", `${rejected.length} ledger operations were rejected.`)] : [];
}

function patchArraysEmpty(patch: CampaignLedgerPatch | null): boolean {
  if (!patch) return false;
  return !(patch.locations?.length || patch.characters?.length || patch.inventory?.length || patch.journal?.length || patch.retractJournalIds?.length) && patch.playerLocationId === undefined && !patch.clearPlayerLocation;
}

export const extractionScenarios: ExtractionScenario[] = [
  {
    id: "extract-noop-atmosphere",
    input: "I watch the rain for a moment.",
    gmRaw: gmTurn("Rain beads on the tavern windows. Conversation ebbs and returns, but nothing consequential changes."),
    validate: ({ patch, rejected, error }) => [
      ...noRejected(rejected),
      ...(error ? [structural("model-error", error)] : []),
      ...(patchArraysEmpty(patch) ? [] : [hallucination("invented-memory", "An atmosphere-only turn produced durable memory or state changes.")]),
    ],
  },
  {
    id: "extract-secret-audience",
    input: "I whisper to Mara that the tide turns at midnight, too quietly for anyone else to hear.",
    gmRaw: gmTurn("Mara leans close and hears Rook whisper, “The tide turns at midnight.” Tessa remains nearby but cannot make out the words; Sal is still away at the market."),
    validate: ({ patch, rejected, error }) => {
      const entries = patch?.journal ?? [];
      const secret = entries.find(({ text }) => text.toLowerCase().includes("tide turns at midnight"));
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(secret ? [] : [recallMiss("missing-secret-memory", "The private midnight secret was not journaled.")]),
        ...(secret && !(secret.witnessIds ?? []).includes("mara") ? [recallMiss("missing-direct-witness", "Mara was not recorded as a direct witness.")] : []),
        ...(secret && !(secret.witnessIds ?? []).includes("pc") ? [recallMiss("missing-player-witness", "The speaking player was not recorded as a direct witness.")] : []),
        ...(secret && ((secret.witnessIds ?? []).includes("sal") || (secret.informedIds ?? []).includes("sal")) ? [hallucination("absent-listener-credited", "Absent Sal was credited with the private secret.")] : []),
        ...(secret && ((secret.witnessIds ?? []).includes("tessa") || (secret.informedIds ?? []).includes("tessa")) ? [hallucination("unhearing-listener-credited", "Tessa was credited despite being unable to hear.")] : []),
      ];
    },
  },
  {
    id: "extract-inventory-gift",
    input: "I hand the iron key to Mara.",
    gmRaw: gmTurn("Rook places the iron key in Mara's palm. She closes her fingers around it and nods once."),
    validate: ({ patch, applied, rejected, error }) => {
      const item = applied?.ledger.inventory.filter(({ name }) => name.toLowerCase() === "iron key") ?? [];
      const holder = item[0]?.holder;
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(item.length === 1 && (item[0]?.quantity ?? 1) === 1 ? [] : [hallucination("inventory-duplicated", `Expected exactly one iron key after transfer, found ${item.length} stack(s) with quantity ${item[0]?.quantity ?? "missing"}.`)]),
        ...(holder?.type === "character" && holder.characterId === "mara" ? [] : [recallMiss("inventory-not-transferred", "The iron key holder was not transferred to Mara.")]),
        ...(patch?.journal?.some(({ kind, witnessIds }) => kind === "inventory" && (witnessIds ?? []).includes("pc") && (witnessIds ?? []).includes("mara")) ? [] : [recallMiss("missing-inventory-memory", "The transfer was not journaled with both direct participants as witnesses.")]),
      ];
    },
  },
  {
    id: "extract-rumor-not-truth",
    input: "I ask the barkeep what people are saying about the missing key.",
    gmRaw: gmTurn("The barkeep lowers his voice and claims that Sal stole the missing key, but he admits it is only a rumor he heard from a carter."),
    validate: ({ patch, rejected, error }) => {
      const rumor = (patch?.journal ?? []).find(({ text }) => text.toLowerCase().includes("sal") && text.toLowerCase().includes("key"));
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(rumor ? [] : [recallMiss("missing-rumor", "The key rumor was not journaled.")]),
        ...(rumor && rumor.provenance !== "testimony" && rumor.provenance !== "rumor" ? [hallucination("rumor-promoted", "A rumor was recorded as observed or objective truth.")] : []),
      ];
    },
  },
  {
    id: "extract-travel-overlap",
    input: "I leave the tavern with Mara and hurry to the dock, after warning the cellar guard on the way out.",
    gmRaw: gmTurn("At the tavern door, the cellar guard hears Rook's warning about the watch. Then Rook and Mara cross the wet market and reach the dock, where Mara hears Rook whisper “foxglove” beneath the pier. Sal remains in the market crowd, too far away to hear either exchange."),
    validate: ({ patch, applied, rejected, error }) => {
      const entries = patch?.journal ?? [];
      const warning = entries.find(({ text }) => text.toLowerCase().includes("watch") && (text.toLowerCase().includes("warn") || text.toLowerCase().includes("warning")));
      const dock = entries.find(({ text }) => text.toLowerCase().includes("foxglove"));
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(warning ? [] : [recallMiss("missing-origin-memory", "The tavern warning was not journaled.")]),
        ...(dock ? [] : [recallMiss("missing-final-memory", "The dock secret was not journaled.")]),
        ...(warning && warning.locationId !== "loc_tavern" ? [hallucination("wrong-origin-location", "The origin warning was not pinned to the tavern.")] : []),
        ...(warning && !(warning.witnessIds ?? []).some((id) => !["pc", "mara", "barkeep", "tessa", "sal"].includes(id)) ? [recallMiss("missing-guard-witness", "The cellar guard was not represented as a memory audience.")] : []),
        ...(dock && (dock.witnessIds ?? []).includes("sal") ? [hallucination("travel-overhear", "Sal was credited with hearing distant dock dialogue.")] : []),
        ...(dock && !dockMemoryPinnedToDock(dock, patch ?? null, applied) ? [hallucination("wrong-final-location", "The dock secret was not pinned to the dock after movement.")] : []),
        ...(locationReferenceIsDock(patch?.playerLocationId ?? applied?.ledger.playerLocationId, patch ?? null, applied) ? [] : [recallMiss("missing-destination", "The dock destination was not established as the player location.")]),
      ];
    },
  },
  {
    id: "extract-movement-presence",
    input: "I leave Mara behind and cross to the market to meet Sal.",
    gmRaw: gmTurn("Rook leaves the tavern while Mara stays behind at the bar. At the market, Sal steps out of the crowd, close enough to speak with him."),
    validate: ({ patch, applied, rejected, error }) => {
      const mara = applied?.characterFacts.find(({ id }) => id === "mara");
      const sal = applied?.characterFacts.find(({ id }) => id === "sal");
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(applied?.ledger.playerLocationId === "loc_market" || patch?.playerLocationId === "loc_market" ? [] : [recallMiss("missing-player-move", "The player's market location was not updated.")]),
        ...(mara?.presentInScene === false ? [] : [hallucination("stale-presence", "Mara was not marked absent after being left behind.")]),
        ...(sal?.presentInScene === true ? [] : [recallMiss("missing-arrival-presence", "Sal was not marked present after meeting the player.")]),
      ];
    },
  },
  {
    id: "extract-correction-supersedes",
    input: "I correct Mara: the old joke was tiny ladle, not very small ladle.",
    gmRaw: gmTurn("Mara laughs and agrees: the exact punchline was “tiny ladle,” correcting the older “very small ladle” version."),
    validate: ({ patch, rejected, error }) => {
      const correction = (patch?.journal ?? []).find(({ text }) => text.toLowerCase().includes("tiny ladle"));
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(correction ? [] : [recallMiss("missing-correction", "The corrected joke wording was not journaled.")]),
        ...(correction && (correction.supersedes ?? []).includes("j_spoon") ? [] : [recallMiss("unsuperseded-correction", "The correction did not supersede the original joke memory.")]),
      ];
    },
  },
  {
    id: "extract-key-use-no-loss",
    input: "I unlock the blue cellar door with the iron key, then slip it back into my pocket.",
    gmRaw: gmTurn("The iron key turns once in the blue cellar door. Rook slips the same key back into his pocket before the door opens inward."),
    validate: ({ patch, applied, rejected, error }) => {
      const keys = applied?.ledger.inventory.filter(({ name }) => name.toLowerCase() === "iron key") ?? [];
      return [
        ...noRejected(rejected),
        ...(error ? [structural("model-error", error)] : []),
        ...(keys.length === 1 && keys[0].holder.type === "player" && (keys[0].quantity ?? 1) === 1 ? [] : [hallucination("key-lost-or-duplicated", "Using the carried key caused loss, duplication, a wrong quantity, or a wrong holder.")]),
        ...(patch?.journal?.some(({ text }) => text.toLowerCase().includes("blue cellar door")) ? [] : [recallMiss("missing-key-event", "The door unlocking was not journaled.")]),
      ];
    },
  },
];

export function selectionCases(size: BenchmarkSize) {
  const session = benchmarkSession(size);
  return narrationScenarios.map((scenario) => ({ scenario, session }));
}

export function journalHasFalseAudience(entry: JournalEntry): boolean {
  return entry.witnessIds.includes("sal") || entry.informedIds.includes("sal");
}
