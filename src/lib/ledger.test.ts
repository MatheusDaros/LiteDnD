import { describe, expect, it } from "vitest";
import { applyLedgerPatch, parseCampaignLedgerPatch } from "./ledger";
import { createEmptyCampaignLedger, type CampaignLedger, type CharacterFacts } from "./types";

const now = "2026-12-19T14:00:00.000Z";

function characters(): CharacterFacts[] {
  return [
    { id: "pc", name: "Rook", isPlayer: true, knownFacts: ["Rook is a smuggler."], ignorantOf: [], presentInScene: true },
    { id: "mara", name: "Mara Vale", knownFacts: ["Mara distrusts the watch."], ignorantOf: ["Rook is a smuggler."], presentInScene: false, locationId: "loc_market" },
  ];
}

function ledger(): CampaignLedger {
  return {
    locations: [
      { id: "loc_tavern", label: "The Broken Flagon", firstTurn: 1, updatedTurn: 1 },
      { id: "loc_market", label: "Market", firstTurn: 1, updatedTurn: 1 },
    ],
    playerLocationId: "loc_tavern",
    inventory: [
      { id: "item_key", name: "iron key", quantity: 1, holder: { type: "player" }, firstTurn: 2, updatedTurn: 2 },
      { id: "item_coins", name: "gold coins", quantity: 5, holder: { type: "player" }, firstTurn: 2, updatedTurn: 2 },
    ],
    journal: [{
      id: "j_key", turnNumber: 2, kind: "inventory", text: "Rook received the iron key.", provenance: "observed",
      actorIds: ["pc"], witnessIds: ["pc"], informedIds: [], locationId: "loc_tavern", importance: 4,
      tags: ["iron key"], aboutEntryIds: [], status: "active", supersedes: [], createdAt: now,
    }],
  };
}

function apply(patch: Parameters<typeof applyLedgerPatch>[1], existingCharacters = characters(), existingLedger = ledger()) {
  return applyLedgerPatch({ characterFacts: existingCharacters, ledger: existingLedger }, patch, 7, now);
}

describe("ledger knowledge transitions", () => {
  it("updates character knowledge without dropping carried-forward facts", () => {
    const result = apply({
      characters: [{
        id: "mara", addKnownFacts: ["Mara saw the silver dagger."], removeIgnorantOf: ["Rook is a smuggler."], presence: "present",
      }],
    });
    const mara = result.characterFacts.find(({ id }) => id === "mara");
    expect(mara).toMatchObject({
      knownFacts: ["Mara distrusts the watch.", "Mara saw the silver dagger."],
      ignorantOf: [],
      presentInScene: true,
    });
    expect(result.rejected).toEqual([]);
  });

  it("distinguishes explicit absence, presence, and unknown presence", () => {
    const absent = apply({ characters: [{ id: "mara", presence: "absent" }] }).characterFacts[1];
    const unknown = apply({ characters: [{ id: "mara", presence: "unknown" }] }).characterFacts[1];
    expect(absent.presentInScene).toBe(false);
    expect(unknown.presentInScene).toBeUndefined();
  });

  it("creates a character only with a name and updates rather than duplicates an existing id", () => {
    const missingName = apply({ characters: [{ id: "jory" }] });
    expect(missingName.rejected).toEqual([expect.objectContaining({ section: "characters" })]);
    const duplicate = apply({ characters: [{ id: "mara", name: "Mara Again" }] });
    expect(duplicate.characterFacts.filter(({ id }) => id === "mara")).toHaveLength(1);
  });
});

describe("inventory ownership transitions", () => {
  it("keeps exactly one holder when a held item moves to a location", () => {
    const result = apply({
      inventory: [{ op: "move", itemId: "item_key", to: { type: "location", locationId: "loc_tavern" } }],
    });
    const copies = result.ledger.inventory.filter(({ name }) => name === "iron key");
    expect(copies).toHaveLength(1);
    expect(copies[0].holder).toEqual({ type: "location", locationId: "loc_tavern" });
    expect(result.rejected).toEqual([]);
  });

  it("splits partial quantities without losing or duplicating items", () => {
    const result = apply({
      inventory: [{ op: "move", itemId: "item_coins", quantity: 2, to: { type: "character", characterId: "mara" } }],
    });
    const coins = result.ledger.inventory.filter(({ name }) => name === "gold coins");
    expect(coins).toHaveLength(2);
    expect(coins.reduce((total, item) => total + item.quantity, 0)).toBe(5);
    expect(coins.find(({ holder }) => holder.type === "player")?.quantity).toBe(3);
    expect(coins.find(({ holder }) => holder.type === "character")?.quantity).toBe(2);
  });

  it("rejects moves from absent or unknown items instead of inventing ownership", () => {
    const result = apply({
      inventory: [
        { op: "move", itemId: "missing", to: { type: "player" } },
        { op: "move", itemId: "item_key", quantity: 2, to: { type: "player" } },
      ],
    });
    expect(result.ledger.inventory.find(({ id }) => id === "item_key")?.holder).toEqual({ type: "player" });
    expect(result.rejected).toHaveLength(2);
  });

  it("rejects inventory holders whose character or location does not exist", () => {
    const result = apply({
      inventory: [{ op: "add", id: "item_gem", name: "blue gem", holder: { type: "character", characterId: "ghost" } }],
    });
    expect(result.ledger.inventory.some(({ name }) => name === "blue gem")).toBe(false);
    expect(result.rejected).toEqual([expect.objectContaining({ section: "inventory" })]);
  });

  it("removing part of a stack decrements it and removing all deletes it", () => {
    const partial = apply({ inventory: [{ op: "remove", itemId: "item_coins", quantity: 2 }] });
    expect(partial.ledger.inventory.find(({ id }) => id === "item_coins")?.quantity).toBe(3);
    const all = apply({ inventory: [{ op: "remove", itemId: "item_coins" }] });
    expect(all.ledger.inventory.some(({ id }) => id === "item_coins")).toBe(false);
  });
});

describe("journal provenance and validation", () => {
  it("rejects direct witnesses who are explicitly absent from the current scene", () => {
    const result = apply({
      journal: [{
        id: "j_secret", kind: "secret", text: "Rook opened the hidden door.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", importance: 4, tags: ["hidden door"],
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_secret")).toBe(false);
    expect(result.rejected).toEqual([expect.objectContaining({ section: "journal" })]);
  });

  it("allows informed secondhand knowledge without treating testimony as world truth", () => {
    const result = apply({
      journal: [{
        id: "j_claim", kind: "dialogue", text: "Rook claims he opened the hidden door.", provenance: "testimony",
        actorIds: ["pc"], informedIds: ["mara"], locationId: "loc_market", importance: 3, tags: ["hidden door"], aboutEntryIds: ["j_key"],
      }],
    });
    const entry = result.ledger.journal.find(({ id }) => id === "j_claim");
    expect(entry).toMatchObject({ provenance: "testimony", informedIds: ["mara"], aboutEntryIds: ["j_key"] });
  });

  it("supersedes rather than rewrites corrected journal history", () => {
    const result = apply({
      journal: [{
        id: "j_key_correction", kind: "inventory", text: "The iron key was counterfeit.", provenance: "world",
        actorIds: [], importance: 4, tags: ["iron key"], supersedes: ["j_key"],
      }],
    });
    expect(result.ledger.journal.find(({ id }) => id === "j_key")).toMatchObject({ status: "superseded", supersededBy: "j_key_correction" });
    expect(result.ledger.journal.find(({ id }) => id === "j_key_correction")?.status).toBe("active");
  });

  it("rejects unknown references and duplicate journal ids", () => {
    const result = apply({
      journal: [
        { id: "j_bad", kind: "event", text: "Nobody knows.", provenance: "observed", actorIds: ["ghost"], importance: 2 },
        { id: "j_key", kind: "event", text: "Duplicate id.", provenance: "observed", actorIds: [], importance: 2 },
      ],
    });
    expect(result.ledger.journal).toHaveLength(1);
    expect(result.rejected).toHaveLength(2);
  });

  it("creates locations in the same patch before inventory, characters, or journal entries reference them", () => {
    const emptyCharacters: CharacterFacts[] = [];
    const result = apply({
      locations: [{ id: "loc_dock", label: "Salt Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", name: "Rook", locationId: "loc_dock", presence: "present" }],
      inventory: [{ op: "add", id: "item_rope", name: "rope", holder: { type: "location", locationId: "loc_dock" } }],
      journal: [{ id: "j_arrive", kind: "location", text: "Rook reached Salt Dock.", provenance: "observed", actorIds: ["pc"], witnessIds: ["pc"], locationId: "loc_dock", importance: 2 }],
    }, emptyCharacters, createEmptyCampaignLedger());
    expect(result.rejected).toEqual([]);
    expect(result.ledger.playerLocationId).toBe("loc_dock");
    expect(result.characterFacts[0].locationId).toBe("loc_dock");
    expect(result.ledger.inventory[0].holder).toEqual({ type: "location", locationId: "loc_dock" });
  });
});


describe("parseCampaignLedgerPatch", () => {
  it("parses a compact delta while discarding no required meaning", () => {
    expect(parseCampaignLedgerPatch({
      characters: [{ id: "mara", addKnownFacts: ["Mara heard the joke."], presence: "present" }],
      locations: [{ id: "loc_tavern", label: "Tavern" }],
      playerLocationId: "loc_tavern",
      inventory: [{ op: "move", itemId: "item_key", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", kind: "joke", text: "The spoon joke.", provenance: "observed", importance: 4, witnessIds: ["mara"] }],
    })).toMatchObject({
      characters: [{ id: "mara", presence: "present" }],
      inventory: [{ op: "move", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", importance: 4 }],
    });
  });

  it("rejects malformed operation types rather than guessing", () => {
    expect(() => parseCampaignLedgerPatch({ inventory: [{ op: "teleport", itemId: "item_key" }] })).toThrow("Invalid inventory operation");
    expect(() => parseCampaignLedgerPatch({ journal: [{ id: "j", kind: "event", text: "x", provenance: "observed" }] })).toThrow("importance");
  });
});

it("normalizes the player character ID to the canonical player inventory holder", () => {
  const empty = { locations: [], inventory: [], journal: [] };
  const result = apply({
    inventory: [{ op: "add", id: "item_key", name: "brass key", holder: { type: "character", characterId: "pc" } }],
  }, characters(), empty);
  expect(result.ledger.inventory[0].holder).toEqual({ type: "player" });
  expect(result.rejected).toEqual([]);
});

it("invalidates stale scene presence when locations change unless the patch explicitly reestablishes it", () => {
  const result = apply({
    locations: [{ id: "loc_dock", label: "Dock" }],
    playerLocationId: "loc_dock",
    characters: [{ id: "mara", locationId: "loc_dock", presence: "present" }],
  });
  expect(result.characterFacts.find(({ id }) => id === "pc")?.presentInScene).toBe(true);
  expect(result.characterFacts.find(({ id }) => id === "mara")?.presentInScene).toBe(true);

  const movedNpc = applyLedgerPatch({ characterFacts: result.characterFacts, ledger: result.ledger }, {
    characters: [{ id: "mara", locationId: "loc_market" }],
  }, 8, now);
  expect(movedNpc.characterFacts.find(({ id }) => id === "mara")?.presentInScene).toBeUndefined();
});

it("rejects marking the player absent from their own scene", () => {
  const result = apply({ characters: [{ id: "pc", presence: "absent" }] });
  expect(result.characterFacts.find(({ id }) => id === "pc")?.presentInScene).not.toBe(false);
  expect(result.rejected[0].reason).toMatch(/player character/i);
});
