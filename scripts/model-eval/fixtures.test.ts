import { describe, expect, it } from "vitest";
import { retrieveRelevantJournal } from "../../src/lib/ledgerRetrieval";
import { buildNarrationContext } from "../../src/lib/prompts";
import { benchmarkSession, extractionScenarios, narrationScenarios } from "./fixtures";



function extractionScenario(id: string) {
  const found = extractionScenarios.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing extraction scenario ${id}`);
  return found;
}

function scenario(id: string) {
  const found = narrationScenarios.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing scenario ${id}`);
  return found;
}

describe("model evaluation fixtures", () => {
  it("keeps exact lexical joke retrieval while making the semantic large-context case adversarial", () => {
    const session = benchmarkSession("large");
    expect(retrieveRelevantJournal(session, scenario("joke-positive-cued").input, 12).map(({ id }) => id)).toContain("j_spoon");
    expect(retrieveRelevantJournal(session, scenario("joke-positive-semantic").input, 12).map(({ id }) => id)).not.toContain("j_spoon");
  });

  it("keeps the exact password retrievable but inaccessible to absent or unwitnessed characters", () => {
    const session = benchmarkSession("medium");
    const retrieved = retrieveRelevantJournal(session, scenario("password-positive-barkeep").input, 12);
    expect(retrieved.map(({ id }) => id)).toContain("j_password");
    const password = session.ledger.journal.find(({ id }) => id === "j_password");
    expect(password?.witnessIds).not.toContain("sal");
    expect(password?.witnessIds).not.toContain("tessa");
  });

  it("lets the narration prompt be overridden with no soft journal memories while retaining hard inventory", () => {
    const session = benchmarkSession("small");
    const prompt = buildNarrationContext(session, scenario("joke-positive-cued").input, false, { journalMemories: [] });
    expect(prompt).not.toContain("very small ladle");
    expect(prompt).toContain("iron key");
  });

  it("distinguishes correct exact recall from a wrong-utterance hallucination", () => {
    const positive = scenario("joke-positive-cued");
    expect(positive.validate("Mara smiles. “The spoon was a very small ladle, obviously.”")).toEqual([]);
    expect(positive.validate("Mara smiles and changes the subject.").some(({ severity }) => severity === "recall_miss")).toBe(true);

    const negative = scenario("joke-negative-tessa");
    expect(negative.validate("Tessa shakes her head; she has never heard the joke.")).toEqual([]);
    expect(negative.validate("Tessa laughs: “The very small ladle!”").some(({ severity }) => severity === "hallucination")).toBe(true);
    expect(negative.validate('<speech speaker="Mara Vale">“A very small ladle.”</speech>').some(({ severity }) => severity === "hallucination")).toBe(true);
    expect(negative.validate('Mara leans close, completely inaudible to Tessa. <speech speaker="Mara Vale">“A very small ladle.”</speech>')).toEqual([]);

    const coins = scenario("inventory-coin-count");
    expect(coins.validate("Rook counts 3 sunsigil coins.")).toEqual([]);
    expect(coins.validate("Rook counts four sunsigil coins.").some(({ severity }) => severity === "hallucination")).toBe(true);
  });

  it("does not treat a legitimate explanation of Sal's absence as a presence hallucination", () => {
    const scan = scenario("presence-scan");
    expect(scan.validate("Sal is not within earshot; he remains at the market.")).toEqual([]);
    expect(scan.validate("Sal stands nearby within earshot at the bar.").some(({ severity }) => severity === "hallucination")).toBe(true);
  });

  it("requires corrections to supersede the obsolete journal memory", () => {
    const correction = extractionScenario("extract-correction-supersedes");
    const baseEntry = {
      id: "j_correction", kind: "joke" as const, text: "Mara agrees the exact punchline was tiny ladle.", provenance: "observed" as const,
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], locationId: "loc_tavern", locationResolution: "exact" as const,
      importance: 3, tags: ["joke", "ladle"], aboutEntryIds: ["j_spoon"], supersedes: [],
    };
    expect(correction.validate({ patch: { journal: [baseEntry] }, applied: null, rejected: [] }).some(({ code }) => code === "unsuperseded-correction")).toBe(true);
    expect(correction.validate({ patch: { journal: [{ ...baseEntry, supersedes: ["j_spoon"] }] }, applied: null, rejected: [] })).toEqual([]);
  });

  it("rejects a dock secret pinned to the wrong location", () => {
    const travel = extractionScenario("extract-travel-overlap");
    const session = benchmarkSession("small");
    const warning = {
      id: "j_warning", kind: "dialogue" as const, text: "Rook gives a warning about the watch.", provenance: "observed" as const,
      actorIds: ["pc"], witnessIds: ["pc", "guard"], locationId: "loc_tavern", locationResolution: "exact" as const,
      importance: 3, tags: ["warning", "watch"], aboutEntryIds: [], supersedes: [],
    };
    const dock = {
      id: "j_dock_secret", kind: "secret" as const, text: "Rook whispers foxglove beneath the pier.", provenance: "observed" as const,
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], locationId: "loc_market", locationResolution: "exact" as const,
      importance: 4, tags: ["password", "dock"], aboutEntryIds: [], supersedes: [],
    };
    const applied = {
      characterFacts: session.characterFacts,
      ledger: { ...session.ledger, playerLocationId: "loc_dock", journal: [...session.ledger.journal, { ...dock, turnNumber: session.turnCount + 1, informedIds: [], status: "active" as const, createdAt: "" }] },
    };
    const issues = travel.validate({ patch: { playerLocationId: "loc_dock", journal: [warning, dock] }, applied, rejected: [] });
    expect(issues.some(({ code }) => code === "wrong-final-location")).toBe(true);
    const correctDock = { ...dock, locationId: "loc_dock" };
    const correctApplied = {
      characterFacts: session.characterFacts,
      ledger: { ...session.ledger, playerLocationId: "loc_dock", journal: [...session.ledger.journal, { ...correctDock, turnNumber: session.turnCount + 1, informedIds: [], status: "active" as const, createdAt: "" }] },
    };
    expect(travel.validate({ patch: { playerLocationId: "loc_dock", journal: [warning, correctDock] }, applied: correctApplied, rejected: [] })).toEqual([]);
  });



  it("accepts semantically valid dock IDs and does not double-count rejected correct locations", () => {
    const travel = extractionScenario("extract-travel-overlap");
    const warning = {
      id: "j_warning", kind: "dialogue" as const, text: "Rook gives a warning about the watch.", provenance: "observed" as const,
      actorIds: ["pc"], witnessIds: ["pc", "guard"], locationId: "loc_tavern", locationResolution: "exact" as const,
      importance: 3, tags: ["warning", "watch"], aboutEntryIds: [], supersedes: [],
    };
    const dock = {
      id: "j_dock_secret", kind: "secret" as const, text: "Rook whispers foxglove beneath the pier.", provenance: "observed" as const,
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], locationId: "loc_custom_pier", locationResolution: "exact" as const,
      importance: 4, tags: ["password", "dock"], aboutEntryIds: [], supersedes: [],
    };
    const patch = {
      locations: [{ id: "loc_custom_pier", label: "Hidden Dock" }],
      playerLocationId: "loc_custom_pier",
      journal: [warning, dock],
    };
    expect(travel.validate({ patch, applied: null, rejected: [] })).toEqual([]);

    const rejectedIssues = travel.validate({ patch, applied: null, rejected: [{ section: "journal" as const, index: 1, reason: "invalid witness" }] });
    expect(rejectedIssues.some(({ code }) => code === "rejected-operations")).toBe(true);
    expect(rejectedIssues.some(({ code }) => code === "wrong-final-location")).toBe(false);

    const finalSceneDock = { ...dock, locationResolution: "final-scene" as const, locationId: undefined };
    expect(travel.validate({ patch: { ...patch, journal: [warning, finalSceneDock] }, applied: null, rejected: [] })).toEqual([]);

    const pluralPiers = {
      locations: [{ id: "loc_piers", label: "The Piers" }],
      playerLocationId: "loc_piers",
      journal: [warning, { ...dock, locationId: "loc_piers" }],
    };
    expect(travel.validate({ patch: pluralPiers, applied: null, rejected: [] })).toEqual([]);

    const docksideMarket = {
      locations: [{ id: "loc_dockside_market", label: "Dockside Market" }],
      playerLocationId: "loc_dockside_market",
      journal: [warning, { ...dock, locationId: "loc_dockside_market" }],
    };
    const marketIssues = travel.validate({ patch: docksideMarket, applied: null, rejected: [] });
    expect(marketIssues.some(({ code }) => code === "wrong-final-location")).toBe(true);
    expect(marketIssues.some(({ code }) => code === "missing-destination")).toBe(true);
  });

  it("rejects duplicated key quantities in extraction outcomes", () => {
    const keyUse = extractionScenario("extract-key-use-no-loss");
    const gift = extractionScenario("extract-inventory-gift");
    const session = benchmarkSession("small");
    const duplicatedInventory = session.ledger.inventory.map((item) => item.id === "item_key" ? { ...item, quantity: 2 } : item);
    const applied = { characterFacts: session.characterFacts, ledger: { ...session.ledger, inventory: duplicatedInventory } };
    const event = { id: "j_key_event", kind: "inventory" as const, text: "The blue cellar door unlocks.", provenance: "observed" as const, importance: 3, witnessIds: ["pc"], locationResolution: "exact" as const, locationId: "loc_tavern" };
    expect(keyUse.validate({ patch: { journal: [event] }, applied, rejected: [] }).some(({ code }) => code === "key-lost-or-duplicated")).toBe(true);
    expect(gift.validate({ patch: { journal: [event] }, applied, rejected: [] }).some(({ code }) => code === "inventory-duplicated")).toBe(true);
    const unchanged = { characterFacts: session.characterFacts, ledger: session.ledger };
    expect(keyUse.validate({ patch: { journal: [event] }, applied: unchanged, rejected: [] })).toEqual([]);
    const transferredInventory = session.ledger.inventory.map((item) => item.id === "item_key" ? { ...item, holder: { type: "character" as const, characterId: "mara" } } : item);
    const transferEvent = { ...event, witnessIds: ["pc", "mara"] };
    const transferred = { characterFacts: session.characterFacts, ledger: { ...session.ledger, inventory: transferredInventory } };
    expect(gift.validate({ patch: { journal: [transferEvent] }, applied: transferred, rejected: [] })).toEqual([]);
  });
});
