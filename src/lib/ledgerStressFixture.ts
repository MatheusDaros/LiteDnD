import type { ChatMessage, GameSession, JournalEntry } from "./types";
const now = "2026-12-19T15:00:00.000Z";

function message(index: number, role: "player" | "gm"): ChatMessage {
  const texture = " Lantern light moves across wet stone while dockworkers argue about wages, patrols, missing cargo, and the next high tide.".repeat(4);
  const text = role === "player"
    ? `I investigate the crowd and ask about rumor ${index}, watching for anyone who recognizes me.`
    : `The crowd answers with a detailed but ordinary rumor ${index}, then the scene continues.${texture}`;
  return { id: `${role}_${index}`, role, turnNumber: index, rawText: text, prose: text, createdAt: now };
}

export function stressSession(journalSize: number, activeTurns: number, npcCount: number): GameSession {
  const journal: JournalEntry[] = [
    {
      id: "j_spoon", turnNumber: 2, kind: "joke", text: "Rook calls the spoon a very small ladle, and Mara laughs.", provenance: "observed",
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], informedIds: [], locationId: "loc_tavern", importance: 1,
      tags: ["spoon", "utensil", "small ladle", "mara"], aboutEntryIds: [], status: "active", supersedes: [], createdAt: now,
    },
    {
      id: "j_password", turnNumber: 3, kind: "secret", text: "Rook whispers the cellar password to the barkeep.", provenance: "observed",
      actorIds: ["pc", "barkeep"], witnessIds: ["pc", "barkeep"], informedIds: [], locationId: "loc_tavern", importance: 4,
      tags: ["cellar", "password", "barkeep"], aboutEntryIds: [], status: "active", supersedes: [], createdAt: now,
    },
  ];
  for (let index = 0; index < journalSize; index += 1) {
    journal.push({
      id: `j_noise_${index}`, turnNumber: 4 + index, kind: index % 5 === 0 ? "event" : "dialogue",
      text: `A unrelated crisis ${index} reshapes the city watch and the dockworkers' strike.`, provenance: index % 7 === 0 ? "world" : "observed",
      actorIds: index % 3 === 0 ? ["pc"] : [], witnessIds: index % 3 === 0 ? ["pc"] : [], informedIds: [],
      locationId: index % 2 ? "loc_tavern" : "loc_market", importance: 3 + (index % 3),
      tags: [`crisis ${index}`, "watch", "dockworkers"], aboutEntryIds: [], status: "active", supersedes: [], createdAt: now,
    });
  }
  const characters = [
    { id: "pc", name: "Rook", isPlayer: true, knownFacts: ["Rook is a smuggler."], ignorantOf: [], locationId: "loc_tavern", presentInScene: true },
    { id: "mara", name: "Mara Vale", knownFacts: ["Mara knows the spoon joke."], ignorantOf: [], locationId: "loc_tavern", presentInScene: true },
    { id: "barkeep", name: "Barkeep", knownFacts: ["The barkeep knows the cellar password."], ignorantOf: [], locationId: "loc_tavern", presentInScene: true },
    { id: "sal", name: "Sal Voss", knownFacts: [], ignorantOf: ["Rook knows the cellar password."], locationId: "loc_market", presentInScene: false },
  ];
  for (let index = 0; index < npcCount; index += 1) {
    characters.push({
      id: `npc_${index}`, name: `NPC ${index}`, knownFacts: [`NPC ${index} has a detailed opinion about the strike.`],
      ignorantOf: [], locationId: index % 2 ? "loc_market" : "loc_road", presentInScene: false,
    });
  }
  return {
    id: "stress", title: "Stress", createdAt: now, updatedAt: now,
    worldPrompt: "A port city strained by a dockworkers' strike.", characterPrompt: "Rook is a smuggler.", difficulty: "normal",
    chapters: Array.from({ length: Math.max(0, Math.floor(activeTurns / 12)) }, (_, index) => ({
      id: `chapter_${index}`, chapterNumber: index + 1, title: `Chapter ${index + 1}`,
      summary: `Compressed dangers, bargains, strikes, and consequences accumulate in chapter ${index + 1}.`,
      compressedAt: now, turnRange: [index * 12 + 1, index * 12 + 12] as [number, number],
    })),
    activeMessages: Array.from({ length: activeTurns * 2 }, (_, index) => message(index + 1, index % 2 ? "gm" : "player")),
    characterFacts: characters,
    ledger: {
      locations: [
        { id: "loc_tavern", label: "The Broken Flagon", firstTurn: 1, updatedTurn: 1 },
        { id: "loc_market", label: "Market", firstTurn: 1, updatedTurn: 1 },
        { id: "loc_road", label: "Coast Road", firstTurn: 1, updatedTurn: 1 },
      ],
      playerLocationId: "loc_tavern",
      inventory: [
        { id: "item_key", name: "iron key", quantity: 1, holder: { type: "player" }, firstTurn: 2, updatedTurn: 2 },
        ...Array.from({ length: Math.min(90, Math.floor(journalSize / 3)) }, (_, index) => ({
          id: `item_noise_${index}`, name: `stored crate ${index}`, quantity: 1,
          holder: { type: "location" as const, locationId: "loc_market" }, firstTurn: 1, updatedTurn: 1,
        })),
      ],
      journal,
    },
    visualContinuityLedger: "", currentSceneLabel: "tavern", pendingCompression: null,
    turnCount: journalSize + 8, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
}
