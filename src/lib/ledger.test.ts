import { describe, expect, it } from "vitest";
import { applyLedgerPatch, parseCampaignLedgerPatch, type CharacterLedgerPatch } from "./ledger";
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
        id: "mara", addKnownFacts: [{ text: "Mara saw the silver dagger." }], removeIgnorantOf: [{ text: "Rook is a smuggler." }], presence: "present",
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



  it("does not let an absent character gain unsourced knowledge or shed ignorance", () => {
    const result = apply({
      characters: [{
        id: "mara",
        addKnownFacts: [{ text: "Mara heard the hidden-door password." }],
        removeIgnorantOf: [{ text: "Rook is a smuggler." }],
      }],
      journal: [{
        id: "j_rejected_password", kind: "dialogue", text: "Rook says the hidden-door password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", importance: 4,
      }],
    });
    const mara = result.characterFacts.find(({ id }) => id === "mara");
    expect(mara?.knownFacts).not.toContain("Mara heard the hidden-door password.");
    expect(mara?.ignorantOf).toContain("Rook is a smuggler.");
    expect(result.rejected.length).toBeGreaterThan(0);
  });



  it("rejects unsourced knowledge when extraction says the character had no scene overlap", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{
        id: "mara", playerSceneOverlap: "none", finalSceneOverlap: "none",
        addKnownFacts: [{ text: "Mara knows the whispered password." }],
      }],
    }, presentMara);
    const mara = result.characterFacts.find(({ id }) => id === "mara");
    expect(mara?.knownFacts).not.toContain("Mara knows the whispered password.");
    expect(result.rejected.some(({ reason }) => reason.includes("Unsourced knowledge"))).toBe(true);
  });

  it("allows sourced knowledge when the accepted memory is accessible to the learner", () => {
    const result = apply({
      playerLocationId: "loc_market",
      characters: [{
        id: "mara",
        addKnownFacts: [{ text: "Mara heard the spoon joke.", sourceEntryId: "j_spoon" }],
        removeIgnorantOf: [{ text: "Rook is a smuggler.", sourceEntryId: "j_smuggler_claim" }],
      }],
      journal: [
        {
          id: "j_spoon", kind: "joke", text: "Rook calls the spoon a very small ladle.", provenance: "observed",
          actorIds: ["pc"], informedIds: ["mara"], locationId: "loc_market", importance: 3,
        },
        {
          id: "j_smuggler_claim", kind: "secret", text: "Rook admits he is a smuggler.", provenance: "testimony",
          actorIds: ["pc"], informedIds: ["mara"], locationId: "loc_market", importance: 4,
        },
      ],
    });
    const mara = result.characterFacts.find(({ id }) => id === "mara");
    expect(mara?.knownFacts).toContain("Mara heard the spoon joke.");
    expect(mara?.ignorantOf).not.toContain("Rook is a smuggler.");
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

describe("npc agenda evolution", () => {
  it("creates and then partially merges agenda progress without resetting other fields", () => {
    const first = apply({
      characters: [{ id: "mara", agenda: { want: "own the pawnshop free of debt", scheme: "skimming fenced goods", leverage: "her ledger of secrets", progress: "just starting" } }],
    });
    const mara = first.characterFacts.find(({ id }) => id === "mara");
    expect(mara?.agenda).toMatchObject({ want: "own the pawnshop free of debt", scheme: "skimming fenced goods" });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      characters: [{ id: "mara", agenda: { progress: "half the debt paid off" } }],
    }, 8, now);
    const updated = second.characterFacts.find(({ id }) => id === "mara");
    expect(updated?.agenda).toMatchObject({
      want: "own the pawnshop free of debt",
      scheme: "skimming fenced goods",
      leverage: "her ledger of secrets",
      progress: "half the debt paid off",
    });
    expect(second.rejected).toEqual([]);
  });

  it("never writes an agenda onto the player character", () => {
    const result = apply({
      characters: [{ id: "pc", agenda: { want: "power", scheme: "cheating", leverage: "none", progress: "x" } }],
    });
    expect(result.characterFacts.find(({ id }) => id === "pc")?.agenda).toBeUndefined();
  });

  it("does not create an agenda when only progress is provided for a character without one", () => {
    const bare = characters().map((c) => c.id === "mara" ? { ...c, agenda: undefined } : c);
    const result = applyLedgerPatch({ characterFacts: bare, ledger: ledger() }, {
      characters: [{ id: "mara", agenda: { progress: "orphan progress" } }],
    }, 7, now);
    expect(result.characterFacts.find(({ id }) => id === "mara")?.agenda).toBeUndefined();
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



  it("applies state changes carried by inventory moves to the moved stack", () => {
    const result = apply({
      inventory: [{ op: "move", itemId: "item_key", to: { type: "character", characterId: "mara" }, state: "hidden beneath the counter" }],
    });
    const key = result.ledger.inventory.find(({ id }) => id === "item_key");
    expect(key).toMatchObject({ holder: { type: "character", characterId: "mara" }, state: "hidden beneath the counter" });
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


  it("rejects inventory id collisions after trimming boundary whitespace", () => {
    const result = apply({
      inventory: [
        { op: "add", id: "item_key", name: "Cellar key", holder: { type: "player" } },
        { op: "add", id: " item_key ", name: "Duplicate key", holder: { type: "player" } },
      ],
    });
    expect(result.ledger.inventory.filter(({ id }) => id === "item_key")).toHaveLength(1);
    expect(result.ledger.inventory.some(({ name }) => name === "Duplicate key")).toBe(false);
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



  it("rejects testimony informed by a character who was not close enough to hear it", () => {
    const result = apply({
      journal: [{
        id: "j_distant_claim", kind: "dialogue", text: "Rook claims he opened the hidden door.", provenance: "testimony",
        actorIds: ["pc"], informedIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_distant_claim")).toBe(false);
  });

  it("allows informed secondhand knowledge without treating testimony as world truth", () => {
    const result = apply({
      playerLocationId: "loc_market",
      journal: [{
        id: "j_claim", kind: "dialogue", text: "Rook claims he opened the hidden door.", provenance: "testimony",
        actorIds: ["pc"], informedIds: ["mara"], locationId: "loc_market", importance: 3, tags: ["hidden door"], aboutEntryIds: ["j_key"],
      }],
    });
    const entry = result.ledger.journal.find(({ id }) => id === "j_claim");
    expect(entry).toMatchObject({ provenance: "testimony", informedIds: ["mara"], aboutEntryIds: ["j_key"] });
  });



  it("rejects witnesses whose established location differs from an off-screen event location", () => {
    const result = apply({
      journal: [{
        id: "j_market_event", kind: "event", text: "A cart crashes in the market.", provenance: "world",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_market_event")).toBe(false);
    expect(result.rejected[0].reason).toMatch(/different established location|cannot directly witness/i);
  });



  it("accepts a newly introduced departing witness when their path includes the event", () => {
    const result = apply({
      characters: [{ id: "watchtower_scout", name: "Watchtower Scout", locationId: "loc_market", presence: "absent", pathLocationIds: ["loc_tavern", "loc_market"] }],
      journal: [{
        id: "j_new_absent", kind: "dialogue", text: "Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["watchtower_scout"], locationId: "loc_tavern", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_new_absent")).toBe(true);
  });





  it("allows the player to witness an intermediate stop during a continuous travel turn", () => {
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_dock"] }],
      journal: [{
        id: "j_intermediate", kind: "event", text: "Rook sees the watch searching carts in the market while passing through.", provenance: "observed",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_intermediate")).toBe(true);
  });





  it("rejects even the player as a witness when their stationary established location contradicts the event", () => {
    const result = apply({
      journal: [{
        id: "j_impossible_player", kind: "dialogue", text: "A market crier reveals the password.", provenance: "observed",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_impossible_player")).toBe(false);
  });



  it("uses an explicit travel path to accept an intermediate stop on a round trip", () => {
    const result = apply({
      characters: [{ id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] }],
      journal: [{
        id: "j_round_trip", kind: "event", text: "Rook hears the crier while passing through the market.", provenance: "observed",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_round_trip")).toBe(true);
  });

  it("rejects an event outside an explicit travel path", () => {
    const result = apply({
      characters: [{ id: "pc", pathLocationIds: ["loc_tavern", "loc_tavern"] }],
      journal: [{
        id: "j_off_path", kind: "event", text: "Rook hears the crier in the market.", provenance: "observed",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_off_path")).toBe(false);
  });



  it("rejects a stationary witness after a player scene change clears presence", () => {
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      journal: [{
        id: "j_dock_password", kind: "dialogue", text: "Rook whispers the password at the dock.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_dock", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_dock_password")).toBe(false);
  });

  it("accepts an explicit origin memory that happened before the scene change", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      journal: [{
        id: "j_origin_password", kind: "dialogue", text: "Rook whispers the password before leaving.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_origin_password")).toBe(true);
  });



  it("accepts an exact off-screen memory at the player destination when a stationary NPC was already there", () => {
    const dockWitnesses = [
      ...characters(),
      { id: "harbormaster", name: "Harbormaster", knownFacts: [], ignorantOf: [], presentInScene: false, locationId: "loc_dock" },
    ];
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", pathLocationIds: ["loc_tavern", "loc_dock"] }],
      journal: [{
        id: "j_before_arrival", kind: "event", text: "The harbormaster sees a crate fall before Rook arrives.", provenance: "world",
        actorIds: [], witnessIds: ["harbormaster"], locationId: "loc_dock", locationResolution: "exact", importance: 3,
      }],
    }, dockWitnesses);
    expect(result.ledger.journal.some(({ id }) => id === "j_before_arrival")).toBe(true);
  });

  it("accepts a final-scene witness who heard the scene before departing", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", locationId: "loc_market", presence: "absent", finalSceneOverlap: "partial" }],
      journal: [{
        id: "j_before_departure_final", kind: "dialogue", text: "Mara hears the password before leaving.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_before_departure_final")).toBe(true);
  });



  it("rejects a final-scene participant who remains in the location but out of earshot throughout", () => {
    const outOfEarshot = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "none" }],
      journal: [{
        id: "j_private_final", kind: "dialogue", text: "Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    }, outOfEarshot);
    expect(result.ledger.journal.some(({ id }) => id === "j_private_final")).toBe(false);
  });





  it("does not treat endpoint absence as proof that brief participation was impossible", () => {
    const ambiguous = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      journal: [{
        id: "j_ambiguous_brief", kind: "dialogue", text: "Mara may have caught part of the exchange.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 3,
      }],
    }, ambiguous);
    expect(result.ledger.journal.some(({ id }) => id === "j_ambiguous_brief")).toBe(true);
  });

  it("accepts a briefly participating stationary NPC when extraction declares partial scene overlap", () => {
    const brief = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "partial" }],
      journal: [{
        id: "j_brief_exchange", kind: "dialogue", text: "Mara hears Rook whisper the password before stepping away.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    }, brief);
    expect(result.ledger.journal.some(({ id }) => id === "j_brief_exchange")).toBe(true);
  });







  it("accepts exact origin dialogue heard nearby when location-specific overlap is explicit", () => {
    const adjacent = [
      ...characters(),
      { id: "cellar_guard", name: "Cellar Guard", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_cellar" },
    ];
    const result = apply({
      locations: [{ id: "loc_cellar", label: "Tavern Cellar" }, { id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "cellar_guard", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }, { locationId: "loc_dock", overlap: "none" }] }],
      journal: [{
        id: "j_origin_adjacent_listener", kind: "dialogue", text: "The cellar guard hears Rook before the party leaves.", provenance: "observed",
        actorIds: ["pc", "cellar_guard"], witnessIds: ["cellar_guard"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, adjacent);
    expect(result.ledger.journal.some(({ id }) => id === "j_origin_adjacent_listener")).toBe(true);
  });

  it("rejects exact destination dialogue for a witness whose overlap was only at the origin", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "mara", locationId: "loc_tavern", presence: "absent", playerSceneOverlap: "partial", finalSceneOverlap: "none" }],
      journal: [{
        id: "j_destination_secret", kind: "secret", text: "Rook whispers the password after reaching the dock.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_dock", locationResolution: "exact", importance: 4,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_destination_secret")).toBe(false);
  });

  it("accepts exact player-scene dialogue heard from an adjacent distinct location", () => {
    const adjacent = [
      ...characters(),
      { id: "cellar_guard", name: "Cellar Guard", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_cellar" },
    ];
    const result = apply({
      locations: [{ id: "loc_cellar", label: "Tavern Cellar" }],
      journal: [{
        id: "j_exact_adjacent_listener", kind: "dialogue", text: "The cellar guard hears Rook through the open door.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["cellar_guard"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, adjacent);
    expect(result.ledger.journal.some(({ id }) => id === "j_exact_adjacent_listener")).toBe(true);
  });

  it("rejects exact player-scene dialogue for an NPC explicitly out of earshot throughout", () => {
    const outOfEarshot = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "none" }],
      journal: [{
        id: "j_exact_private", kind: "dialogue", text: "Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, outOfEarshot);
    expect(result.ledger.journal.some(({ id }) => id === "j_exact_private")).toBe(false);
  });

  it("accepts exact player-scene dialogue when extraction declares partial overlap despite endpoint absence", () => {
    const brief = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "partial" }],
      journal: [{
        id: "j_exact_brief", kind: "dialogue", text: "Mara catches Rook's whisper in passing.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, brief);
    expect(result.ledger.journal.some(({ id }) => id === "j_exact_brief")).toBe(true);
  });



  it("accepts a final-scene witness who joins with their exact destination unknown", () => {
    const result = apply({
      characters: [{ id: "mara", clearLocation: true, presence: "present" }],
      journal: [{
        id: "j_joined_unknown_destination", kind: "dialogue", text: "Mara arrives and answers Rook.", provenance: "observed",
        actorIds: ["pc", "mara"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_joined_unknown_destination")).toBe(true);
  });



  it("accepts brief final-scene participation with an unknown destination when the player scene is stable", () => {
    const result = apply({
      characters: [{ id: "mara", clearLocation: true, presence: "absent", playerSceneOverlap: "partial" }],
      journal: [{
        id: "j_brief_unknown_destination", kind: "dialogue", text: "Mara steps in long enough to answer Rook.", provenance: "observed",
        actorIds: ["pc", "mara"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_brief_unknown_destination")).toBe(true);
  });

  it("uses final presence as scene evidence when physical location is unknown", () => {
    const presentUnknown = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: undefined } : character);
    const result = apply({
      journal: [{
        id: "j_present_unknown", kind: "dialogue", text: "Mara answers Rook in the tavern.", provenance: "observed",
        actorIds: ["pc", "mara"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 3,
      }],
    }, presentUnknown);
    expect(result.ledger.journal.some(({ id }) => id === "j_present_unknown")).toBe(true);
  });



  it("rejects final-scene witnesses whose partial overlap happened at an intermediate round-trip stop", () => {
    const result = apply({
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] },
        { id: "mara", locationId: "loc_market", presence: "absent", playerSceneOverlap: "partial" },
      ],
      journal: [{
        id: "j_after_return_secret", kind: "secret", text: "After returning to the tavern, Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_after_return_secret")).toBe(false);
  });





  it("does not treat an earlier visit in a travel path as final-scene overlap", () => {
    const result = apply({
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] },
        { id: "mara", locationId: "loc_market", pathLocationIds: ["loc_market", "loc_tavern", "loc_market"], presence: "absent" },
      ],
      journal: [{
        id: "j_after_paths_cross", kind: "secret", text: "After returning to the tavern, Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_after_paths_cross")).toBe(false);
  });



  it("lets an explicit final-scene exclusion override earlier overlap in a stable scene", () => {
    const result = apply({
      characters: [{ id: "mara", locationId: "loc_market", presence: "absent", playerSceneOverlap: "partial", finalSceneOverlap: "none" }],
      journal: [{
        id: "j_after_mara_left", kind: "secret", text: "After Mara leaves, Rook whispers the password in the tavern.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_after_mara_left")).toBe(false);
  });



  it("does not let an unaware actor source knowledge from a memory they only participated in", () => {
    const result = apply({
      characters: [{
        id: "mara", playerSceneOverlap: "partial", finalSceneOverlap: "partial",
        addKnownFacts: [{ text: "Mara knows why the lantern fell.", sourceEntryId: "j_blindfolded_source" }],
      }],
      journal: [{
        id: "j_blindfolded_source", kind: "event", text: "Blindfolded Mara knocks over the lantern while Rook signals Sal.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    }, characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character));
    const mara = result.characterFacts.find(({ id }) => id === "mara");
    expect(result.ledger.journal.some(({ id }) => id === "j_blindfolded_source")).toBe(true);
    expect(mara?.knownFacts).not.toContain("Mara knows why the lantern fell.");
    expect(result.rejected.some(({ reason }) => reason.includes("not accessible"))).toBe(true);
  });



  it("does not let first-visit overlap override final-scene exclusion on a round trip", () => {
    const result = apply({
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] },
        { id: "mara", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }], finalSceneOverlap: "none" },
      ],
      journal: [{
        id: "j_roundtrip_return_secret", kind: "secret", text: "After returning to the tavern, Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_roundtrip_return_secret")).toBe(false);
  });







  it("does not reject a physically present actor merely because perceptual overlap is none", () => {
    const result = apply({
      playerLocationId: "loc_market",
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market"] },
        { id: "mara", sceneOverlaps: [{ locationId: "loc_market", overlap: "none" }] },
      ],
      journal: [{
        id: "j_market_public_shove", kind: "event", text: "After arriving at the market, Rook sees Mara knock over a crate.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_market_public_shove")).toBe(true);
  });







  it("accepts exact travel memories for companions overlapping throughout", () => {
    const unknownMara = characters().map((character) => character.id === "mara" ? { ...character, locationId: undefined, presentInScene: undefined } : character);
    const result = apply({
      playerLocationId: "loc_market",
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market"] },
        { id: "mara", playerSceneOverlap: "throughout" },
      ],
      journal: [{
        id: "j_travel_companion_warning", kind: "dialogue", text: "While leaving the tavern, Mara warns Rook about the watch.", provenance: "observed",
        actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, unknownMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_travel_companion_warning")).toBe(true);
  });

  it("rejects unsupported actors in exact player-scene memories", () => {
    const unknownMara = characters().map((character) => character.id === "mara" ? { ...character, locationId: undefined, presentInScene: undefined } : character);
    const result = apply({
      characters: [{ id: "mara", clearLocation: true, presence: "unknown" }],
      journal: [{
        id: "j_unsupported_exact_actor", kind: "event", text: "Mara knocks over a crate beside Rook in the tavern.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, unknownMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_unsupported_exact_actor")).toBe(false);
  });

  it("rejects unsupported witnesses in exact player-scene memories", () => {
    const unknownMara = characters().map((character) => character.id === "mara" ? { ...character, locationId: undefined, presentInScene: undefined } : character);
    const result = apply({
      characters: [{ id: "mara", clearLocation: true, presence: "unknown" }],
      journal: [{
        id: "j_unsupported_exact_witness", kind: "secret", text: "Rook whispers the password in the tavern.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, unknownMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_unsupported_exact_witness")).toBe(false);
  });

  it("uses stable-scene overlap as possible participation evidence for adjacent actors", () => {
    const adjacent = [
      ...characters(),
      { id: "cellar_guard", name: "Cellar Guard", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_cellar" },
    ];
    const result = apply({
      locations: [{ id: "loc_cellar", label: "Tavern Cellar" }],
      characters: [{ id: "cellar_guard", playerSceneOverlap: "partial" }],
      journal: [{
        id: "j_exact_adjacent_actor", kind: "dialogue", text: "Rook and the cellar guard exchange a warning through the open door.", provenance: "observed",
        actorIds: ["pc", "cellar_guard"], witnessIds: ["pc", "cellar_guard"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, adjacent);
    expect(result.ledger.journal.some(({ id }) => id === "j_exact_adjacent_actor")).toBe(true);
  });

  it("does not use perceptual overlap to reject actors in exact-location events", () => {
    const result = apply({
      playerLocationId: "loc_market",
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market"] },
        { id: "mara", sceneOverlaps: [{ locationId: "loc_market", overlap: "none" }] },
      ],
      journal: [{
        id: "j_exact_market_public_shove", kind: "event", text: "In the market, Rook sees Mara knock over a crate.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationId: "loc_market", locationResolution: "exact", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_exact_market_public_shove")).toBe(true);
  });





  it("keeps separately located off-screen actions despite player-scene overlap contradictions", () => {
    const result = apply({
      playerLocationId: "loc_tavern",
      characters: [{ id: "mara", presence: "present", playerSceneOverlap: "none" }],
      journal: [{
        id: "j_offscreen_mara_action", kind: "event", text: "In the market, Mara knocks over a crate while Rook is elsewhere.", provenance: "world",
        actorIds: ["mara"], witnessIds: [], locationId: "loc_market", locationResolution: "exact", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_offscreen_mara_action")).toBe(true);
  });

  it("fails closed when contradictory presence and overlap state affect a witness", () => {
    const result = apply({
      playerLocationId: "loc_market",
      characters: [{ id: "mara", presence: "present", sceneOverlaps: [{ locationId: "loc_market", overlap: "none" }] }],
      journal: [{
        id: "j_contradictory_excluded_secret", kind: "secret", text: "After arriving at the market, Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_contradictory_excluded_secret")).toBe(false);
  });

  it("rejects final-scene witnesses explicitly excluded at a first-visit destination", () => {
    const result = apply({
      playerLocationId: "loc_market",
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market"] },
        { id: "mara", sceneOverlaps: [{ locationId: "loc_market", overlap: "none" }] },
      ],
      journal: [{
        id: "j_excluded_arrival_secret", kind: "secret", text: "After arriving at the market, Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_excluded_arrival_secret")).toBe(false);
  });



  it("preserves first-visit round-trip memories through location-specific overlap", () => {
    const result = apply({
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] },
        { id: "mara", playerSceneOverlap: "partial", finalSceneOverlap: "none", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }] },
      ],
      journal: [{
        id: "j_first_visit_roundtrip_memory", kind: "dialogue", text: "During the first tavern visit, Mara hears Rook mention the watch.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_first_visit_roundtrip_memory")).toBe(true);
  });

  it("does not treat location-only round-trip overlap as final-scene evidence", () => {
    const result = apply({
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] },
        { id: "mara", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }] },
      ],
      journal: [{
        id: "j_roundtrip_ambiguous_secret", kind: "secret", text: "After returning to the tavern, Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_roundtrip_ambiguous_secret")).toBe(false);
  });

  it("accepts a round-trip final-scene witness when extraction explicitly marks final overlap", () => {
    const result = apply({
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_tavern"] },
        { id: "mara", clearLocation: true, presence: "unknown", playerSceneOverlap: "partial", finalSceneOverlap: "partial" },
      ],
      journal: [{
        id: "j_final_overlap_secret", kind: "secret", text: "After returning to the tavern, Rook whispers the password while Mara is close.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_final_overlap_secret")).toBe(true);
  });

  it("does not reject an actor merely because they cannot perceive the scene", () => {
    const blindfolded = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "partial", finalSceneOverlap: "partial" }],
      journal: [{
        id: "j_blindfolded_action", kind: "event", text: "Blindfolded Mara knocks over the tavern lantern.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    }, blindfolded);
    expect(result.ledger.journal.some(({ id }) => id === "j_blindfolded_action")).toBe(true);
    const entry = result.ledger.journal.find(({ id }) => id === "j_blindfolded_action");
    expect(entry && !entry.witnessIds.includes("mara") && !entry.informedIds.includes("mara")).toBe(true);
  });





  it("does not drop a stable-scene event when an unaware actor acts before departing", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", locationId: "loc_market", presence: "absent", pathLocationIds: ["loc_tavern", "loc_market"], playerSceneOverlap: "partial", finalSceneOverlap: "partial" }],
      journal: [{
        id: "j_departing_blindfolded_action", kind: "event", text: "Blindfolded Mara knocks over the lantern before leaving.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_departing_blindfolded_action")).toBe(true);
  });



  it("does not reject actors solely because perceptual scene overlap is none", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: false, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "none", finalSceneOverlap: "none" }],
      journal: [{
        id: "j_impossible_unaware_action", kind: "event", text: "Mara knocks over the tavern lantern.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_impossible_unaware_action")).toBe(true);
  });

  it("accepts final-scene perception from an adjacent but distinct established location", () => {
    const adjacent = [
      ...characters(),
      { id: "cellar_guard", name: "Cellar Guard", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_cellar" },
    ];
    const result = apply({
      locations: [{ id: "loc_cellar", label: "Tavern Cellar" }],
      journal: [{
        id: "j_adjacent_listener", kind: "dialogue", text: "The cellar guard hears Rook through the open door.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["cellar_guard"], locationResolution: "final-scene", importance: 3,
      }],
    }, adjacent);
    expect(result.ledger.journal.some(({ id }) => id === "j_adjacent_listener")).toBe(true);
  });

  it("rejects final-scene participation when extraction says perception was impossible", () => {
    const distantPresent = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_market" } : character);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "none", finalSceneOverlap: "none" }],
      journal: [{
        id: "j_distant_present", kind: "dialogue", text: "Mara answers Rook in the tavern.", provenance: "observed",
        actorIds: ["pc", "mara"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 3,
      }],
    }, distantPresent);
    expect(result.ledger.journal.some(({ id }) => id === "j_distant_present")).toBe(false);
  });

  it("rejects distant witnesses even on objective world memories", () => {
    const result = apply({
      journal: [{
        id: "j_world_witness", kind: "event", text: "A glass shatters in the tavern.", provenance: "world",
        actorIds: [], witnessIds: ["mara"], locationResolution: "final-scene", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_world_witness")).toBe(false);
  });

  it("rejects a final-scene memory for a stationary witness who stayed behind", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      journal: [{
        id: "j_final_password", kind: "dialogue", text: "Rook whispers the password at the dock.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_final_password")).toBe(false);
  });



  it("accepts a final-scene memory with a redundant matching location but rejects a contradictory one", () => {
    const accepted = apply({
      journal: [{
        id: "j_final_exact", kind: "joke", text: "Rook laughs in the tavern.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["pc"], locationId: "loc_tavern", locationResolution: "final-scene", importance: 2,
      }],
    });
    expect(accepted.ledger.journal.some(({ id }) => id === "j_final_exact")).toBe(true);
    const rejected = apply({
      journal: [{
        id: "j_final_wrong", kind: "joke", text: "Rook laughs in the market.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["pc"], locationId: "loc_market", locationResolution: "final-scene", importance: 2,
      }],
    });
    expect(rejected.ledger.journal.some(({ id }) => id === "j_final_wrong")).toBe(false);
  });

  it("does not treat an unknown-location memory as direct NPC perception", () => {
    const result = apply({
      journal: [{
        id: "j_unknown_password", kind: "dialogue", text: "The password is spoken somewhere.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "unknown", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_unknown_password")).toBe(false);
  });

  it("accepts an off-screen world action even when its actor is absent from the player scene", () => {
    const result = apply({
      journal: [{
        id: "j_offscreen_mara", kind: "event", text: "Mara bribes a harbor clerk across town.", provenance: "world",
        actorIds: ["mara"], locationResolution: "unknown", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_offscreen_mara")).toBe(true);
  });

  it("accepts a companion action at an intermediate stop when their location changes during travel", () => {
    const companions = [
      ...characters(),
      { id: "venn", name: "Venn", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_tavern" },
    ];
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [
        { id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_dock"] },
        { id: "venn", locationId: "loc_dock", presence: "present", pathLocationIds: ["loc_tavern", "loc_market", "loc_dock"] },
      ],
      journal: [{
        id: "j_companion_stop", kind: "event", text: "Venn palms a token while passing through the market.", provenance: "observed",
        actorIds: ["venn"], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    }, companions);
    expect(result.ledger.journal.some(({ id }) => id === "j_companion_stop")).toBe(true);
  });





  it("treats a redundant player location echo as a no-op instead of dropping the player patch", () => {
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", locationId: "loc_dock", pathLocationIds: ["loc_tavern", "loc_dock"] }],
    });
    expect(result.rejected).toEqual([]);
    expect(result.ledger.playerLocationId).toBe("loc_dock");
    expect(result.characterFacts.find(({ id }) => id === "pc")?.presentInScene).toBe(true);
  });

  it("rejects contradictory or missing location-specific overlap state", () => {
    const contradictory = apply({
      characters: [{ id: "mara", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }, { locationId: "loc_tavern", overlap: "none" }] }],
    });
    expect(contradictory.rejected.some(({ reason }) => reason.includes("contradictory"))).toBe(true);

    const missing = apply({
      characters: [{ id: "mara", sceneOverlaps: [{ locationId: "loc_missing", overlap: "partial" }] }],
    });
    expect(missing.rejected.some(({ reason }) => reason.includes("missing location"))).toBe(true);
  });



  it("rejects contradictory overlap and endpoint presence combinations", () => {
    const cases: CharacterLedgerPatch[][] = [
      [{ id: "mara", playerSceneOverlap: "throughout", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "none" }] }],
      [{ id: "mara", playerSceneOverlap: "none", finalSceneOverlap: "partial" }],
      [{ id: "mara", presence: "present", finalSceneOverlap: "none" }],
      [{ id: "mara", presence: "absent", playerSceneOverlap: "throughout" }],
      [{ id: "mara", finalSceneOverlap: "partial", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "none" }] }],
    ];
    for (const charactersPatch of cases) {
      const result = apply({ characters: charactersPatch });
      expect(result.rejected.some(({ reason }) => reason.toLowerCase().includes("contradictory overlap"))).toBe(true);
    }
  });

  it("rejects actors whose established location is inconsistent throughout the turn", () => {
    const result = apply({
      journal: [{
        id: "j_impossible_actor", kind: "dialogue", text: "Mara speaks beside the tavern cellar.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationId: "loc_tavern", importance: 3,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_impossible_actor")).toBe(false);
    expect(result.rejected[0].reason).toMatch(/different established location|absent throughout/i);
  });

  it("uses pre-turn presence so a departing witness keeps a valid memory", () => {
    const presentMara = characters().map((character) => character.id === "mara" ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const result = apply({
      characters: [{ id: "mara", locationId: "loc_market", presence: "absent" }],
      journal: [{
        id: "j_before_leaving", kind: "secret", text: "Mara hears the password before leaving.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", importance: 4,
      }],
    }, presentMara);
    expect(result.ledger.journal.some(({ id }) => id === "j_before_leaving")).toBe(true);
  });



  it("rejects colliding journal ids and ambiguous references instead of retargeting corrections", () => {
    const result = apply({
      characters: [{ id: "pc", addKnownFacts: [{ text: "Rook learned the new password.", sourceEntryId: "j_key" }] }],
      journal: [
        {
          id: "j_key", kind: "secret", text: "Rook hears the new password.", provenance: "observed",
          actorIds: [], witnessIds: ["pc"], locationId: "loc_tavern", importance: 4,
        },
        {
          id: "j_key_correction", kind: "secret", text: "The old password memory was wrong.", provenance: "world",
          actorIds: [], locationResolution: "unknown", importance: 4, supersedes: ["j_key"],
        },
      ],
    });
    expect(result.ledger.journal.filter(({ text }) => text === "Rook hears the new password.")).toHaveLength(0);
    expect(result.ledger.journal.find(({ id }) => id === "j_key")?.status).toBe("active");
    expect(result.characterFacts.find(({ id }) => id === "pc")?.knownFacts).not.toContain("Rook learned the new password.");
    expect(result.rejected.length).toBeGreaterThanOrEqual(3);
  });



  it("does not retract an existing memory through an ambiguous colliding id", () => {
    const result = apply({
      journal: [{
        id: "j_key", kind: "secret", text: "A different secret.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["pc"], locationId: "loc_tavern", importance: 3,
      }],
      retractJournalIds: ["j_key"],
    });
    expect(result.ledger.journal.find(({ id }) => id === "j_key")?.status).toBe("active");
    expect(result.rejected.length).toBeGreaterThanOrEqual(2);
  });

  it("supersedes rather than rewrites corrected journal history", () => {
    const result = apply({
      journal: [{
        id: "j_key_correction", kind: "inventory", text: "The iron key was counterfeit.", provenance: "world",
        actorIds: [], locationResolution: "unknown", importance: 4, tags: ["iron key"], supersedes: ["j_key"],
      }],
    });
    expect(result.ledger.journal.find(({ id }) => id === "j_key")).toMatchObject({ status: "superseded", supersededBy: "j_key_correction" });
    expect(result.ledger.journal.find(({ id }) => id === "j_key_correction")?.status).toBe("active");
  });

  it("rejects unknown references and repeated journal ids within one patch", () => {
    const result = apply({
      journal: [
        { id: "j_bad", kind: "event", text: "Nobody knows.", provenance: "observed", actorIds: ["ghost"], locationResolution: "unknown", importance: 2 },
        { id: "j_repeat", kind: "event", text: "First repeated id.", provenance: "observed", actorIds: [], locationResolution: "unknown", importance: 2 },
        { id: "j_repeat", kind: "event", text: "Second repeated id.", provenance: "observed", actorIds: [], locationResolution: "unknown", importance: 2 },
      ],
    });
    expect(result.ledger.journal).toHaveLength(2);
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
      characters: [{ id: "mara", addKnownFacts: [{ text: "Mara heard the joke.", sourceEntryId: "j1" }], playerSceneOverlap: "throughout", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }], finalSceneOverlap: "throughout", presence: "present" }],
      locations: [{ id: "loc_tavern", label: "Tavern" }],
      playerLocationId: "loc_tavern",
      inventory: [{ op: "move", itemId: "item_key", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", kind: "joke", text: "The spoon joke.", provenance: "observed", importance: 4, witnessIds: ["mara"], locationResolution: "final-scene" }],
    })).toMatchObject({
      characters: [{ id: "mara", playerSceneOverlap: "throughout", sceneOverlaps: [{ locationId: "loc_tavern", overlap: "partial" }], finalSceneOverlap: "throughout", presence: "present" }],
      inventory: [{ op: "move", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", importance: 4 }],
    });
  });

  it("rejects malformed operation types rather than guessing", () => {
    expect(() => parseCampaignLedgerPatch({ inventory: [{ op: "teleport", itemId: "item_key" }] })).toThrow("Invalid inventory operation");
    expect(() => parseCampaignLedgerPatch({ journal: [{ id: "j", kind: "event", text: "x", provenance: "observed" }] })).toThrow("importance");
    expect(() => parseCampaignLedgerPatch({ journal: [{ id: "j", kind: "event", text: "x", provenance: "observed", importance: 2 }] })).toThrow("locationResolution");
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




it("invalidates stale presence when an NPC relocates to the player's location", () => {
  const initialLedger = ledger();
  initialLedger.locations.push({ id: "loc_cellar", label: "Cellar", firstTurn: 1, updatedTurn: 1 });
  const initialCharacters = characters().map((character) => character.id === "pc"
    ? { ...character, locationId: "loc_tavern", presentInScene: true }
    : { ...character, locationId: "loc_cellar", presentInScene: false });
  const result = applyLedgerPatch({ characterFacts: initialCharacters, ledger: initialLedger }, { characters: [{ id: "mara", locationId: "loc_tavern" }] }, 2, now);
  expect(result.rejected).toEqual([]);
  expect(result.characterFacts.find(({ id }) => id === "mara")?.locationId).toBe("loc_tavern");
  expect(result.characterFacts.find(({ id }) => id === "mara")?.presentInScene).toBeUndefined();
});

it("mirrors canonical player location into the player character and rejects direct player location patches", () => {
  const result = apply({
    locations: [{ id: "loc_gate", label: "North Gate" }],
    playerLocationId: "loc_gate",
  });
  expect(result.ledger.playerLocationId).toBe("loc_gate");
  expect(result.characterFacts.find(({ id }) => id === "pc")?.locationId).toBe("loc_gate");

  const direct = applyLedgerPatch({ characterFacts: result.characterFacts, ledger: result.ledger }, {
    characters: [{ id: "pc", locationId: "loc_market" }],
  }, 8, now);
  expect(direct.characterFacts.find(({ id }) => id === "pc")?.locationId).toBe("loc_gate");
  expect(direct.ledger.playerLocationId).toBe("loc_gate");
  expect(direct.rejected[0].reason).toMatch(/playerLocationId/i);
});

it("does not overwrite the player-chosen canonical name with an alias", () => {
  const result = apply({ characters: [{ id: "pc", name: "Captain Silver" }] });
  expect(result.characterFacts.find(({ id }) => id === "pc")?.name).toBe("Rook");
});

describe("currency stack canonicalization", () => {
  it("merges currency provenance variants into one stack", () => {
    const first = apply({ inventory: [{ op: "add", name: "Silver Coins", quantity: 2, holder: { type: "player" } }] });
    expect(first.rejected).toEqual([]);
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Silver Coins (Loan)", quantity: 3, holder: { type: "player" } }],
    }, 7, now);
    expect(second.rejected).toEqual([]);
    const stacks = second.ledger.inventory.filter((item) => /silver/i.test(item.name));
    expect(stacks).toHaveLength(1);
    expect(stacks[0].quantity).toBe(5);
  });

  it("does not canonicalize non-currency parentheticals", () => {
    const first = apply({ inventory: [{ op: "add", name: "Healing Potion", quantity: 1, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Healing Potion (Greater)", quantity: 1, holder: { type: "player" } }],
    }, 7, now);
    const stacks = second.ledger.inventory.filter((item) => /healing/i.test(item.name));
    expect(stacks).toHaveLength(2);
  });
});

describe("currency canonicalization edge cases", () => {
  it("never strips parentheticals from non-currency items sharing a currency word", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Ring", quantity: 1, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Ring (Cursed)", quantity: 1, holder: { type: "player" } }],
    }, 7, now);
    const stacks = second.ledger.inventory.filter((item) => /gold ring/i.test(item.name));
    expect(stacks).toHaveLength(2);
  });
});

describe("bare metal denominations", () => {
  it("merges provenance variants of bare metal currency", () => {
    const first = apply({ inventory: [{ op: "add", name: "Platinum", quantity: 2, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Platinum (Loan)", quantity: 1, holder: { type: "player" } }],
    }, 7, now);
    const stacks = second.ledger.inventory.filter((item) => /platinum/i.test(item.name));
    expect(stacks).toHaveLength(1);
    expect(stacks[0].quantity).toBe(3);
  });
});

describe("currency provenance vs state qualifiers", () => {
  it("keeps state-qualified currency distinct", () => {
    const first = apply({ inventory: [{ op: "add", name: "Silver Coins", quantity: 2, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Silver Coins (Cursed)", quantity: 1, holder: { type: "player" } }],
    }, 7, now);
    expect(second.ledger.inventory.filter((item) => /silver/i.test(item.name))).toHaveLength(2);
  });

  it("keeps form-qualified metals distinct", () => {
    const first = apply({ inventory: [{ op: "add", name: "Bronze (Scrap)", quantity: 4, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Bronze (Coins)", quantity: 6, holder: { type: "player" } }],
    }, 7, now);
    expect(second.ledger.inventory.filter((item) => /bronze/i.test(item.name))).toHaveLength(2);
  });
});

describe("open-ended provenance vocabulary", () => {
  it("merges reimbursement and other unlisted provenance notes", () => {
    const first = apply({ inventory: [{ op: "add", name: "Silver Coins", quantity: 2, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Silver Coins (Reimbursement)", quantity: 4, holder: { type: "player" } }],
    }, 7, now);
    const stacks = second.ledger.inventory.filter((item) => /silver/i.test(item.name));
    expect(stacks).toHaveLength(1);
    expect(stacks[0].quantity).toBe(6);
  });
});

describe("metal forms are not coin", () => {
  it("keeps dust, nuggets and ingots distinct from coins", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold (Coins)", quantity: 5, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold (Dust)", quantity: 2, holder: { type: "player" } }],
    }, 7, now);
    // dust keeps its own stack rather than being absorbed into coin gold
    expect(second.ledger.inventory.some((item) => /\(dust\)/i.test(item.name) && item.quantity === 2)).toBe(true);
  });
});

describe("multi-word provenance notes", () => {
  it("merges coin stacks whose parenthetical is a provenance phrase", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Coins", quantity: 5, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins (Ore Sale)", quantity: 8, holder: { type: "player" } }],
    }, 7, now);
    // fixture starts with 5 gold coins; +5 more and +8 ore-sale proceeds pool into one stack of 18
    expect(second.ledger.inventory.some((item) => /\(ore sale\)/i.test(item.name))).toBe(false);
    const goldStacks = second.ledger.inventory.filter((item) => /gold/i.test(item.name));
    expect(goldStacks).toHaveLength(1);
    expect(goldStacks[0].quantity).toBe(18);
  });
});

describe("multi-word state qualifiers", () => {
  it("keeps strong-state coin variants distinct even when multi-word", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Coins", quantity: 5, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins (Counterfeit Replicas)", quantity: 20, holder: { type: "player" } }],
    }, 7, now);
    // the qualifier normalizes into the state field: distinct stack, unified with state-qualified representations
    const counterfeit = second.ledger.inventory.find((item) => item.state === "counterfeit");
    expect(counterfeit?.quantity).toBe(20);
    expect(counterfeit?.name).toBe("Gold Coins");
  });
  it("unifies name-qualified and state-qualified counterfeit coins", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Coins (Counterfeit)", quantity: 5, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins", quantity: 7, holder: { type: "player" }, state: "counterfeit" }],
    }, 7, now);
    const fakes = second.ledger.inventory.filter((item) => item.state === "counterfeit");
    expect(fakes).toHaveLength(1);
    expect(fakes[0].quantity).toBe(12);
  });
  it("counterfeit-in-name updates never merge into the genuine stack", () => {
    const start = apply({ inventory: [
      { op: "add", name: "Gold Coins", quantity: 10, holder: { type: "player" } },
      { op: "add", name: "Gold Coins (Counterfeit)", quantity: 5, holder: { type: "player" } },
    ] });
    const fakeId = start.ledger.inventory.find((item) => item.state === "counterfeit")?.id;
    expect(fakeId).toBeTruthy();
    const spent = applyLedgerPatch({ characterFacts: start.characterFacts, ledger: start.ledger }, {
      inventory: [{ op: "remove", itemId: fakeId, quantity: 3 }],
    }, 7, now);
    const genuine = spent.ledger.inventory.find((item) => /^gold coins$/i.test(item.name) && !item.state);
    const fakes = spent.ledger.inventory.find((item) => item.state === "counterfeit");
    expect(genuine?.quantity).toBe(15);
    expect(fakes?.quantity).toBe(2);
    // renaming genuine coins into counterfeit-in-name canonicalizes instead of merging
    const genuineId = genuine?.id;
    const renamed = applyLedgerPatch({ characterFacts: spent.characterFacts, ledger: spent.ledger }, {
      inventory: [{ op: "update", itemId: genuineId, name: "Gold Coins (Counterfeit)" }],
    }, 8, now);
    const renamedItem = renamed.ledger.inventory.find((item) => item.id === genuineId);
    expect(renamedItem?.state).toBe("counterfeit");
    expect(renamedItem?.name).toBe("Gold Coins");
  });

  it("keeps cursed counterfeits distinct from uncursed counterfeits", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Gold Coins (Cursed) (Counterfeit)", quantity: 5, holder: { type: "player" } },
      { op: "add", name: "Gold Coins (Counterfeit)", quantity: 5, holder: { type: "player" } },
    ] });
    const states = first.ledger.inventory.filter((item) => item.state).map((item) => item.state).sort();
    expect(states).toEqual(["counterfeit", "counterfeit, cursed"]);
  });
  it("clearing a cursed coin's state lifts the condition for good", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Coins (Cursed)", quantity: 5, holder: { type: "player" } }] });
    const cursed = first.ledger.inventory.find((item) => item.state === "cursed");
    expect(cursed).toBeTruthy();
    const lifted = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "update", itemId: cursed?.id, clearState: true }],
    }, 7, now);
    const item = lifted.ledger.inventory.find((entry) => entry.id === cursed?.id);
    expect(item?.state).toBeUndefined();
    // and the purified coins merge with the genuine stack on the next add
    const merged = applyLedgerPatch({ characterFacts: lifted.characterFacts, ledger: lifted.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins", quantity: 5, holder: { type: "player" } }],
    }, 8, now);
    const plain = merged.ledger.inventory.filter((entry) => /^gold coins$/i.test(entry.name) && !entry.state);
    expect(plain.reduce((sum, entry) => sum + entry.quantity, 0)).toBe(15);
  });

  it("repeating one condition of a compound state does not split the stack", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Coins (Cursed) (Counterfeit)", quantity: 5, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins (Counterfeit)", quantity: 3, holder: { type: "player" }, state: "cursed" }],
    }, 7, now);
    const compound = second.ledger.inventory.filter((item) => item.state === "counterfeit, cursed");
    expect(compound).toHaveLength(1);
    expect(compound[0].quantity).toBe(8);
  });
  it("never rewrites freeform state descriptions on non-currency items", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Zora's Locket", quantity: 1, holder: { type: "player" }, state: 'inscribed "Zora, Ada"' },
    ] });
    const locket = first.ledger.inventory.find((item) => /locket/i.test(item.name));
    expect(locket?.state).toBe('inscribed "Zora, Ada"');
  });
  it("repairs name-as-id holders to the real character id", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 3, holder: { type: "character", characterId: "mara-vale" } },
    ] });
    const maraStack = first.ledger.inventory.find((item) => item.holder.type === "character");
    expect(maraStack?.holder).toEqual({ type: "character", characterId: "mara" });
    expect(first.rejected).toEqual([]);
  });
  it("never repairs an alias shared by three same-named characters", () => {
    const cast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "mara1", name: "Mara", knownFacts: [], ignorantOf: [] },
      { id: "mara2", name: "Mara", knownFacts: [], ignorantOf: [] },
      { id: "mara3", name: "Mara", knownFacts: [], ignorantOf: [] },
    ];
    const first = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 3, holder: { type: "character", characterId: "mara" } },
    ] }, cast as never);
    // ambiguous alias must not resolve to anyone — the op is rejected, not misrouted
    expect(first.ledger.inventory.filter((item) => item.holder.type === "character")).toHaveLength(0);
    expect(first.rejected.length).toBeGreaterThan(0);
  });

  it("drops social impact targets who could not perceive or learn the event", () => {
    const first = apply({ journal: [{
      id: "j1", kind: "event", text: "Rook secretly slipped a gift into Mara's saddlebag across town",
      provenance: "observed", importance: 2, locationResolution: "exact", locationId: "loc_tavern",
      actorIds: ["pc"], witnessIds: ["pc"], informedIds: [],
      socialImpact: { targetIds: ["mara"], warmth: 1.5 },
    }] });
    const entry = first.ledger.journal.find((candidate) => candidate.id === "j1");
    // Mara neither witnessed nor was informed — she drops out of the targets, but the
    // axes survive so witnesses of the event still derive their reduced-weight reactions
    expect(entry?.socialImpact?.targetIds).toEqual([]);
    expect(entry?.socialImpact?.warmth).toBe(1.5);
  });


  it("merges currency stacks whose states are provenance prose, not conditions", () => {
    // exact real-play failure: two tip awards whose states were flavor sentences
    const first = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 4, holder: { type: "player" }, state: "earned as tips from tavern patrons for playing the lute." },
    ] });
    const second = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 6, holder: { type: "player" }, state: "earned as tips from tavern patrons for playing a second tune." },
    ] }, undefined, first.ledger);
    const stacks = second.ledger.inventory.filter((item) => item.name.toLowerCase().includes("copper"));
    expect(stacks).toHaveLength(1);
    expect(stacks[0]?.quantity).toBe(10);
  });

  it("keeps real conditions while dropping provenance prose around them", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 3, holder: { type: "player" }, state: "won at dice, slightly bent and clipped" },
    ] });
    const stack = first.ledger.inventory.find((item) => item.name.toLowerCase().includes("silver"));
    expect(stack?.state).toBe("bent, clipped");
  });

  it("repairs a first-name-only holder reference to the player", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 3, holder: { type: "character", characterId: "rook" } },
    ] });
    const stack = first.ledger.inventory.find((item) => item.name.toLowerCase().includes("silver"));
    expect(stack?.holder).toEqual({ type: "player" });
    expect(first.rejected).toEqual([]);
  });

  it("keeps marked coins out of the ordinary stack", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 10, holder: { type: "player" } },
    ] });
    const second = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 3, holder: { type: "player" }, state: "marked" },
    ] }, undefined, first.ledger);
    const silver = second.ledger.inventory.filter((item) => item.name.toLowerCase().includes("silver"));
    expect(silver).toHaveLength(2);
    expect(silver.find((item) => item.state === "marked")?.quantity).toBe(3);
    expect(silver.find((item) => !item.state)?.quantity).toBe(10);
  });

  it("resolves an exact full name even when a longer name shares the first name", () => {
    const cast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram", name: "Bram", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram-cole", name: "Bram Cole", knownFacts: [], ignorantOf: [], presentInScene: true },
    ];
    const first = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 5, holder: { type: "character", characterId: "bram" } },
    ] }, cast as never);
    // Bram exists with that exact full name — the reference resolves to him, never ambiguous
    const stack = first.ledger.inventory.find((item) => item.name.toLowerCase().includes("copper"));
    expect(stack?.holder).toEqual({ type: "character", characterId: "bram" });
    expect(first.rejected).toEqual([]);
  });

  it("keeps a shared first name ambiguous when no exact full name matches", () => {
    const cast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram-cole", name: "Bram Cole", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram-ash", name: "Bram Ash", knownFacts: [], ignorantOf: [], presentInScene: true },
    ];
    const first = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 5, holder: { type: "character", characterId: "bram" } },
    ] }, cast as never);
    expect(first.ledger.inventory.filter((item) => item.holder.type === "character")).toHaveLength(0);
    expect(first.rejected.length).toBeGreaterThan(0);
  });

  it("rejects a bare form that collides with another character's first name", () => {
    const cast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "jo-ann", name: "Jo Ann", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "joann-smith", name: "Joann Smith", knownFacts: [], ignorantOf: [], presentInScene: true },
    ];
    const first = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 5, holder: { type: "character", characterId: "joann" } },
    ] }, cast as never);
    // genuinely ambiguous — Jo Ann's bare form and Joann Smith's first name — reject, never misroute
    expect(first.ledger.inventory.filter((item) => item.holder.type === "character")).toHaveLength(0);
    expect(first.rejected.length).toBeGreaterThan(0);
  });

  it("still resolves a unique bare form", () => {
    const cast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "jo-ann", name: "Jo Ann", knownFacts: [], ignorantOf: [], presentInScene: true },
    ];
    const first = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 5, holder: { type: "character", characterId: "joann" } },
    ] }, cast as never);
    const stack = first.ledger.inventory.find((item) => item.name.toLowerCase().includes("copper"));
    expect(stack?.holder).toEqual({ type: "character", characterId: "jo-ann" });
  });
  it("keeps social impact targets who experienced the event as actors", () => {
    const present = characters().map((character) => character.id === "mara"
      ? { ...character, presentInScene: true, locationId: "loc_tavern" } : character);
    const first = apply({ journal: [{
      id: "j1", kind: "event", text: "Rook punched Mara in the tavern",
      provenance: "observed", importance: 2, locationResolution: "exact", locationId: "loc_tavern",
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], informedIds: [],
      socialImpact: { targetIds: ["mara"], warmth: -1.5, respectFear: 1 },
    }] }, present);
    const entry = first.ledger.journal.find((candidate) => candidate.id === "j1");
    expect(entry?.socialImpact?.targetIds).toEqual(["mara"]);
  });
  it("comma-joined conditions inside one note all survive", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Gold Coins (Foreign) (Cursed, Counterfeit)", quantity: 5, holder: { type: "player" } },
    ] });
    const item = first.ledger.inventory.find((entry) => entry.quantity === 5 && entry.state);
    expect(item?.state).toBe("counterfeit, cursed");
    expect(item?.name).toBe("Gold Coins (Foreign)");
    // genuine cursed foreign coins stay distinct
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins (Foreign)", quantity: 4, holder: { type: "player" }, state: "cursed" }],
    }, 7, now);
    expect(second.ledger.inventory.filter((entry) => /foreign/i.test(entry.name))).toHaveLength(2);
  });

  it("state field ordering never splits identical stacks", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Gold Coins (Loan)", quantity: 5, holder: { type: "player" }, state: "cursed, counterfeit" },
    ] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins", quantity: 3, holder: { type: "player" }, state: "counterfeit, cursed" }],
    }, 7, now);
    const compound = second.ledger.inventory.filter((item) => item.state === "counterfeit, cursed" && /^gold coins$/i.test(item.name));
    expect(compound).toHaveLength(1);
    expect(compound[0].quantity).toBe(8);
  });
});
