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

function maraAt(locationId: string | undefined, presentInScene: boolean | undefined): CharacterFacts[] {
  return characters().map((character) => character.id === "mara" ? { ...character, locationId, presentInScene } : character);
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

  it("creates characters only with names and updates rather than duplicates existing ids", () => {
    const missingName = apply({ characters: [{ id: "jory" }] });
    expect(missingName.rejected).toEqual([expect.objectContaining({ section: "characters" })]);
    const duplicate = apply({ characters: [{ id: "mara", name: "Mara Again" }] });
    expect(duplicate.characterFacts.filter(({ id }) => id === "mara")).toHaveLength(1);
  });
});

describe("npc agenda evolution", () => {
  it("creates and partially merges agenda progress without resetting other fields", () => {
    const first = apply({
      characters: [{ id: "mara", agenda: { want: "own the pawnshop free of debt", scheme: "skimming fenced goods", leverage: "her ledger of secrets", progress: "just starting" } }],
    });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      characters: [{ id: "mara", agenda: { progress: "half the debt paid off" } }],
    }, 8, now);
    expect(second.characterFacts.find(({ id }) => id === "mara")?.agenda).toMatchObject({
      want: "own the pawnshop free of debt",
      scheme: "skimming fenced goods",
      leverage: "her ledger of secrets",
      progress: "half the debt paid off",
    });
  });

  it("keeps agendas off the player and rejects orphan progress", () => {
    const player = apply({ characters: [{ id: "pc", agenda: { want: "power", scheme: "cheating", leverage: "none", progress: "x" } }] });
    expect(player.characterFacts.find(({ id }) => id === "pc")?.agenda).toBeUndefined();

    const orphan = apply({ characters: [{ id: "mara", agenda: { progress: "orphan progress" } }] });
    expect(orphan.characterFacts.find(({ id }) => id === "mara")?.agenda).toBeUndefined();
  });
});

describe("inventory ownership transitions", () => {
  it("keeps exactly one holder when a held item moves to a location", () => {
    const result = apply({ inventory: [{ op: "move", itemId: "item_key", to: { type: "location", locationId: "loc_tavern" } }] });
    const copies = result.ledger.inventory.filter(({ name }) => name === "iron key");
    expect(copies).toHaveLength(1);
    expect(copies[0].holder).toEqual({ type: "location", locationId: "loc_tavern" });
    expect(result.rejected).toEqual([]);
  });

  it("splits partial quantities without losing or duplicating items", () => {
    const result = apply({ inventory: [{ op: "move", itemId: "item_coins", quantity: 2, to: { type: "character", characterId: "mara" } }] });
    const coins = result.ledger.inventory.filter(({ name }) => name === "gold coins");
    expect(coins.reduce((total, item) => total + item.quantity, 0)).toBe(5);
    expect(coins.find(({ holder }) => holder.type === "player")?.quantity).toBe(3);
    expect(coins.find(({ holder }) => holder.type === "character")?.quantity).toBe(2);
  });

  it("applies state changes carried by inventory moves to the moved stack", () => {
    const result = apply({ inventory: [{ op: "move", itemId: "item_key", to: { type: "character", characterId: "mara" }, state: "hidden beneath the counter" }] });
    expect(result.ledger.inventory.find(({ id }) => id === "item_key")).toMatchObject({
      holder: { type: "character", characterId: "mara" },
      state: "hidden beneath the counter",
    });
  });

  it("rejects missing items, impossible quantities, and nonexistent holders", () => {
    const result = apply({
      inventory: [
        { op: "move", itemId: "missing", to: { type: "player" } },
        { op: "move", itemId: "item_key", quantity: 2, to: { type: "player" } },
        { op: "add", id: "item_gem", name: "blue gem", holder: { type: "character", characterId: "ghost" } },
      ],
    });
    expect(result.ledger.inventory.find(({ id }) => id === "item_key")?.holder).toEqual({ type: "player" });
    expect(result.ledger.inventory.some(({ name }) => name === "blue gem")).toBe(false);
    expect(result.rejected).toHaveLength(3);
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

describe("journal provenance and audience validation", () => {
  it("rejects direct witnesses who are explicitly absent from the current scene", () => {
    const result = apply({
      journal: [{
        id: "j_secret", kind: "secret", text: "Rook opened the hidden door.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", importance: 4,
      }],
    });
    expect(result.ledger.journal.some(({ id }) => id === "j_secret")).toBe(false);
    expect(result.rejected).toEqual([expect.objectContaining({ section: "journal" })]);
  });

  it("allows informed testimony at the speaker's location but keeps it distinct from world truth", () => {
    const result = apply({
      playerLocationId: "loc_market",
      journal: [{
        id: "j_claim", kind: "dialogue", text: "Rook claims he opened the hidden door.", provenance: "testimony",
        actorIds: ["pc"], informedIds: ["mara"], locationId: "loc_market", importance: 3, aboutEntryIds: ["j_key"],
      }],
    });
    expect(result.ledger.journal.find(({ id }) => id === "j_claim")).toMatchObject({
      provenance: "testimony",
      informedIds: ["mara"],
      aboutEntryIds: ["j_key"],
    });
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

  it("uses explicit travel paths for intermediate stops and rejects events off the path", () => {
    const accepted = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", pathLocationIds: ["loc_tavern", "loc_market", "loc_dock"] }],
      journal: [{
        id: "j_intermediate", kind: "event", text: "Rook sees the watch searching carts in the market while passing through.", provenance: "observed",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(accepted.ledger.journal.some(({ id }) => id === "j_intermediate")).toBe(true);

    const rejected = apply({
      characters: [{ id: "pc", pathLocationIds: ["loc_tavern", "loc_tavern"] }],
      journal: [{
        id: "j_off_path", kind: "event", text: "Rook hears the crier in the market.", provenance: "observed",
        actorIds: [], witnessIds: ["pc"], locationId: "loc_market", importance: 3,
      }],
    });
    expect(rejected.ledger.journal.some(({ id }) => id === "j_off_path")).toBe(false);
  });

  it("keeps origin memories for departing witnesses but rejects secrets at a destination they never reached", () => {
    const presentMara = maraAt("loc_tavern", true);
    const origin = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      journal: [{
        id: "j_origin_password", kind: "dialogue", text: "Rook whispers the password before leaving.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, presentMara);
    expect(origin.ledger.journal.some(({ id }) => id === "j_origin_password")).toBe(true);

    const destination = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      journal: [{
        id: "j_final_password", kind: "dialogue", text: "Rook whispers the password at the dock.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationResolution: "final-scene", importance: 4,
      }],
    }, presentMara);
    expect(destination.ledger.journal.some(({ id }) => id === "j_final_password")).toBe(false);
  });

  it("uses extraction overlap to distinguish brief participation from impossible perception", () => {
    const briefMara = maraAt("loc_tavern", false);
    const partial = apply({
      characters: [{ id: "mara", playerSceneOverlap: "partial" }],
      journal: [{
        id: "j_exact_brief", kind: "dialogue", text: "Mara catches Rook's whisper in passing.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, briefMara);
    expect(partial.ledger.journal.some(({ id }) => id === "j_exact_brief")).toBe(true);

    const none = apply({
      characters: [{ id: "mara", playerSceneOverlap: "none" }],
      journal: [{
        id: "j_exact_private", kind: "dialogue", text: "Rook whispers the password.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 4,
      }],
    }, briefMara);
    expect(none.ledger.journal.some(({ id }) => id === "j_exact_private")).toBe(false);
  });

  it("does not reject actors merely because they could not perceive the scene", () => {
    const blindfolded = maraAt("loc_tavern", false);
    const result = apply({
      characters: [{ id: "mara", playerSceneOverlap: "partial", finalSceneOverlap: "partial" }],
      journal: [{
        id: "j_blindfolded_action", kind: "event", text: "Blindfolded Mara knocks over the tavern lantern.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    }, blindfolded);
    const entry = result.ledger.journal.find(({ id }) => id === "j_blindfolded_action");
    expect(entry).toBeTruthy();
    expect(entry?.witnessIds).not.toContain("mara");
    expect(entry?.informedIds).not.toContain("mara");
  });

  it("does not let a participant source knowledge from a memory they could not perceive", () => {
    const result = apply({
      characters: [{
        id: "mara", playerSceneOverlap: "partial", finalSceneOverlap: "partial",
        addKnownFacts: [{ text: "Mara knows why the lantern fell.", sourceEntryId: "j_blindfolded_source" }],
      }],
      journal: [{
        id: "j_blindfolded_source", kind: "event", text: "Blindfolded Mara knocks over the lantern while Rook signals Sal.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationResolution: "final-scene", importance: 3,
      }],
    }, maraAt("loc_tavern", false));
    expect(result.ledger.journal.some(({ id }) => id === "j_blindfolded_source")).toBe(true);
    expect(result.characterFacts.find(({ id }) => id === "mara")?.knownFacts).not.toContain("Mara knows why the lantern fell.");
    expect(result.rejected.some(({ reason }) => reason.includes("not accessible"))).toBe(true);
  });

  it("fails closed on contradictory overlap and endpoint presence combinations", () => {
    const cases = [
      [{ id: "mara", playerSceneOverlap: "throughout" as const, sceneOverlaps: [{ locationId: "loc_tavern", overlap: "none" as const }] }],
      [{ id: "mara", playerSceneOverlap: "none" as const, finalSceneOverlap: "partial" as const }],
      [{ id: "mara", presence: "present" as const, finalSceneOverlap: "none" as const }],
    ];
    for (const charactersPatch of cases) {
      const result = apply({ characters: charactersPatch });
      expect(result.rejected.some(({ reason }) => reason.toLowerCase().includes("contradictory overlap"))).toBe(true);
    }
  });

  it("rejects unsupported actors and witnesses in exact player-scene memories", () => {
    const unknownMara = maraAt(undefined, undefined);
    const actor = apply({
      characters: [{ id: "mara", clearLocation: true, presence: "unknown" }],
      journal: [{
        id: "j_unsupported_exact_actor", kind: "event", text: "Mara knocks over a crate beside Rook in the tavern.", provenance: "observed",
        actorIds: ["mara"], witnessIds: ["pc"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, unknownMara);
    expect(actor.ledger.journal.some((entry) => entry.id === "j_unsupported_exact_actor")).toBe(false);

    const witness = apply({
      characters: [{ id: "mara", clearLocation: true, presence: "unknown" }],
      journal: [{
        id: "j_unsupported_exact_witness", kind: "event", text: "Rook whispers the password in the tavern.", provenance: "observed",
        actorIds: ["pc"], witnessIds: ["mara"], locationId: "loc_tavern", locationResolution: "exact", importance: 3,
      }],
    }, unknownMara);
    expect(witness.ledger.journal.some((entry) => entry.id === "j_unsupported_exact_witness")).toBe(false);
  });

  it("accepts companion memories at intermediate stops when both paths include them", () => {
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
        actorIds: [], locationResolution: "unknown", importance: 4, supersedes: ["j_key"],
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
    const result = apply({
      locations: [{ id: "loc_dock", label: "Salt Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", name: "Rook", locationId: "loc_dock", presence: "present" }],
      inventory: [{ op: "add", id: "item_rope", name: "rope", holder: { type: "location", locationId: "loc_dock" } }],
      journal: [{ id: "j_arrive", kind: "location", text: "Rook reached Salt Dock.", provenance: "observed", actorIds: ["pc"], witnessIds: ["pc"], locationId: "loc_dock", importance: 2 }],
    }, [], createEmptyCampaignLedger());
    expect(result.rejected).toEqual([]);
    expect(result.ledger.playerLocationId).toBe("loc_dock");
    expect(result.characterFacts[0].locationId).toBe("loc_dock");
    expect(result.ledger.inventory[0].holder).toEqual({ type: "location", locationId: "loc_dock" });
  });
});

describe("location and presence consistency", () => {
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

  it("invalidates stale scene presence when locations change unless the patch explicitly reestablishes it", () => {
    const initialCharacters = characters().map((character) => character.id === "pc"
      ? { ...character, locationId: "loc_tavern", presentInScene: true }
      : { ...character, locationId: "loc_market", presentInScene: false });
    const result = applyLedgerPatch({ characterFacts: initialCharacters, ledger: ledger() }, {
      characters: [{ id: "mara", locationId: "loc_tavern" }],
    }, 7, now);
    expect(result.characterFacts.find(({ id }) => id === "mara")?.locationId).toBe("loc_tavern");
    expect(result.characterFacts.find(({ id }) => id === "mara")?.presentInScene).toBeUndefined();
  });

  it("treats a redundant player location echo as a no-op", () => {
    const result = apply({
      locations: [{ id: "loc_dock", label: "Dock" }],
      playerLocationId: "loc_dock",
      characters: [{ id: "pc", locationId: "loc_dock", pathLocationIds: ["loc_tavern", "loc_dock"] }],
    });
    expect(result.rejected).toEqual([]);
    expect(result.ledger.playerLocationId).toBe("loc_dock");
    expect(result.characterFacts.find(({ id }) => id === "pc")?.presentInScene).toBe(true);
  });

  it("rejects marking the player absent from their own scene", () => {
    const result = apply({ characters: [{ id: "pc", presence: "absent" }] });
    expect(result.characterFacts.find(({ id }) => id === "pc")?.presentInScene).not.toBe(false);
    expect(result.rejected[0].reason).toMatch(/player character/i);
  });

  it("does not overwrite the player-chosen canonical name with an alias", () => {
    const result = apply({ characters: [{ id: "pc", name: "Captain Silver" }] });
    expect(result.characterFacts.find(({ id }) => id === "pc")?.name).toBe("Rook");
  });
});

describe("parseCampaignLedgerPatch", () => {
  it("parses a compact delta while preserving required meaning", () => {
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

describe("inventory canonicalization and holder repair", () => {
  it("normalizes the player character ID to the canonical player inventory holder", () => {
    const result = apply({
      inventory: [{ op: "add", id: "item_key", name: "brass key", holder: { type: "character", characterId: "pc" } }],
    }, characters(), { locations: [], inventory: [], journal: [] });
    expect(result.ledger.inventory[0].holder).toEqual({ type: "player" });
    expect(result.rejected).toEqual([]);
  });

  it("merges currency provenance variants into one stack", () => {
    const first = apply({ inventory: [{ op: "add", name: "Silver Coins", quantity: 2, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Silver Coins (Reimbursement)", quantity: 3, holder: { type: "player" } }],
    }, 7, now);
    const stacks = second.ledger.inventory.filter((item) => /silver/i.test(item.name));
    expect(stacks).toHaveLength(1);
    expect(stacks[0].quantity).toBe(5);
  });

  it("does not canonicalize parentheticals on non-currency items", () => {
    const first = apply({ inventory: [{ op: "add", name: "Healing Potion", quantity: 1, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Healing Potion (Greater)", quantity: 1, holder: { type: "player" } }],
    }, 7, now);
    expect(second.ledger.inventory.filter((item) => /healing/i.test(item.name))).toHaveLength(2);
  });

  it("keeps state-qualified currency distinct and normalizes strong conditions into state", () => {
    const first = apply({ inventory: [{ op: "add", name: "Gold Coins (Counterfeit)", quantity: 5, holder: { type: "player" } }] });
    const second = applyLedgerPatch({ characterFacts: first.characterFacts, ledger: first.ledger }, {
      inventory: [{ op: "add", name: "Gold Coins", quantity: 7, holder: { type: "player" }, state: "counterfeit" }],
    }, 7, now);
    const fakes = second.ledger.inventory.filter((item) => item.state === "counterfeit");
    expect(fakes).toHaveLength(1);
    expect(fakes[0].quantity).toBe(12);
    expect(second.ledger.inventory.some((item) => /^gold coins$/i.test(item.name) && !item.state)).toBe(true);
  });

  it("drops provenance prose while preserving real currency conditions", () => {
    const first = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 4, holder: { type: "player" }, state: "earned as tips from tavern patrons for playing the lute." },
    ] });
    const second = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 6, holder: { type: "player" }, state: "earned as tips from tavern patrons for playing a second tune." },
    ] }, undefined, first.ledger);
    const copper = second.ledger.inventory.filter((item) => item.name.toLowerCase().includes("copper"));
    expect(copper).toHaveLength(1);
    expect(copper[0].quantity).toBe(10);

    const condition = apply({ inventory: [
      { op: "add", name: "Silver Coins", quantity: 3, holder: { type: "player" }, state: "won at dice, slightly bent and clipped" },
    ] });
    expect(condition.ledger.inventory.find((item) => item.name.toLowerCase().includes("silver"))?.state).toBe("bent, clipped");
  });

  it("repairs unique name-as-id holders and rejects genuinely ambiguous aliases", () => {
    const uniqueCast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram", name: "Bram", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram-cole", name: "Bram Cole", knownFacts: [], ignorantOf: [], presentInScene: true },
    ];
    const unique = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 5, holder: { type: "character", characterId: "bram" } },
    ] }, uniqueCast as never);
    expect(unique.ledger.inventory.find((item) => item.name.toLowerCase().includes("copper"))?.holder).toEqual({ type: "character", characterId: "bram" });

    const ambiguousCast = [
      { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram-cole", name: "Bram Cole", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram-ash", name: "Bram Ash", knownFacts: [], ignorantOf: [], presentInScene: true },
    ];
    const ambiguous = apply({ inventory: [
      { op: "add", name: "Copper Coins", quantity: 5, holder: { type: "character", characterId: "bram" } },
    ] }, ambiguousCast as never);
    expect(ambiguous.ledger.inventory.filter((item) => item.holder.type === "character")).toHaveLength(0);
    expect(ambiguous.rejected.length).toBeGreaterThan(0);
  });

  it("merges a colliding currency add instead of rejecting it", () => {
    // models repeat natural ids across turns — the second 'copper-coins' add must merge
    // into the stack with that id, not vanish as an id collision
    const first = apply({ inventory: [
      { op: "add", id: "copper-coins", name: "Copper Coins", quantity: 4, holder: { type: "player" } },
    ] });
    const second = apply({ inventory: [
      { op: "add", id: "copper-coins", name: "Copper Coins", quantity: 5, holder: { type: "player" } },
    ] }, undefined, first.ledger);
    const stacks = second.ledger.inventory.filter((item) => item.name.toLowerCase().includes("copper"));
    expect(stacks).toHaveLength(1);
    expect(stacks[0]?.quantity).toBe(9);
    expect(second.rejected).toEqual([]);
  });

  it("folds a stack made identical by update instead of coexisting", () => {
    // clearing the bent condition makes two silver stacks canonical twins — they must
    // merge or the survivor pair confuses every later id-based move and add lookup
    const first = apply({ inventory: [
      { op: "add", id: "silver-plain", name: "Silver Coins", quantity: 3, holder: { type: "player" } },
      { op: "add", id: "silver-bent", name: "Silver Coins", quantity: 2, holder: { type: "player" }, state: "bent" },
    ] });
    expect(first.ledger.inventory.filter((item) => item.name.toLowerCase().includes("silver"))).toHaveLength(2);
    const second = apply({ inventory: [
      { op: "update", itemId: "silver-bent", clearState: true },
    ] }, undefined, first.ledger);
    const silver = second.ledger.inventory.filter((item) => item.name.toLowerCase().includes("silver"));
    expect(silver).toHaveLength(1);
    expect(silver[0]?.quantity).toBe(5);
  });

  it("keeps intra-patch id references valid when an update triggers a fold", () => {
    const first = apply({ inventory: [
      { op: "add", id: "silver-plain", name: "Silver Coins", quantity: 3, holder: { type: "player" } },
      { op: "add", id: "silver-bent", name: "Silver Coins", quantity: 2, holder: { type: "player" }, state: "bent" },
    ] });
    // one patch: clear the bent state (creating twins) then move the bent stack away —
    // extraction wrote both operations against the pre-patch state, so the move must land
    const cast = characters().concat([{ id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_tavern" }]) as never;
    const second = apply({ inventory: [
      { op: "update", itemId: "silver-bent", clearState: true },
      { op: "move", itemId: "silver-bent", to: { type: "character", characterId: "mara" } },
    ] }, cast, first.ledger);
    expect(second.rejected).toEqual([]);
    const maraStack = second.ledger.inventory.find((item) => item.holder.type === "character");
    expect(maraStack?.quantity).toBe(2);
    // the fold still happens after the patch: exactly one plain silver stack with the player
    const playerSilver = second.ledger.inventory.filter((item) => item.holder.type === "player" && item.name.toLowerCase().includes("silver"));
    expect(playerSilver).toHaveLength(1);
    expect(playerSilver[0]?.quantity).toBe(3);
  });

  it("rejects when the colliding id belongs to a different stack than the merge target", () => {
    // add of copper naming silver's id: merging silently would let a later move of that
    // id drain the silver stack the model believes is copper
    const first = apply({ inventory: [
      { op: "add", id: "silver-coins", name: "Silver Coins", quantity: 3, holder: { type: "player" } },
      { op: "add", id: "copper-coins", name: "Copper Coins", quantity: 4, holder: { type: "player" } },
    ] });
    const second = apply({ inventory: [
      { op: "add", id: "silver-coins", name: "Copper Coins", quantity: 5, holder: { type: "player" } },
    ] }, undefined, first.ledger);
    expect(second.rejected.length).toBeGreaterThan(0);
    expect(second.ledger.inventory.find((item) => item.id === "copper-coins")?.quantity).toBe(4);
  });

  it("still rejects a colliding id for a genuinely different item", () => {
    const first = apply({ inventory: [
      { op: "add", id: "item-1", name: "Copper Coins", quantity: 4, holder: { type: "player" } },
    ] });
    const second = apply({ inventory: [
      { op: "add", id: "item-1", name: "Healing Potion", quantity: 1, holder: { type: "player" } },
    ] }, undefined, first.ledger);
    expect(second.rejected.length).toBeGreaterThan(0);
    expect(second.ledger.inventory.some((item) => item.name === "Healing Potion")).toBe(false);
  });
});

describe("journal social impact validation", () => {
  it("drops social impact targets who could not perceive or learn the event", () => {
    const result = apply({ journal: [{
      id: "j_hidden_gift", kind: "event", text: "Rook secretly slipped a gift into Mara's saddlebag across town",
      provenance: "observed", importance: 2, locationResolution: "exact", locationId: "loc_tavern",
      actorIds: ["pc"], witnessIds: ["pc"], informedIds: [],
      socialImpact: { targets: [{ id: "mara", warmth: 1.5 }] },
    }] });
    // a target who could not perceive the event is sanitized out entirely — their
    // disposition cannot shift over something they never learned. witness reactions are
    // extraction's judgment: it targets moved witnesses explicitly with their own magnitudes
    const entry = result.ledger.journal.find(({ id }) => id === "j_hidden_gift");
    expect(entry?.socialImpact).toBeUndefined();
  });

  it("keeps social impact targets who experienced the event as actors", () => {
    const result = apply({ journal: [{
      id: "j_punch", kind: "event", text: "Rook punched Mara in the tavern",
      provenance: "observed", importance: 2, locationResolution: "exact", locationId: "loc_tavern",
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], informedIds: [],
      socialImpact: { targets: [{ id: "mara", warmth: -1.5, respectFear: 1 }] },
    }] }, maraAt("loc_tavern", true));
    expect(result.ledger.journal.find(({ id }) => id === "j_punch")?.socialImpact?.targets).toEqual([{ id: "mara", warmth: -1.5, respectFear: 1 }]);
  });

  it("repairs padded and first-name participant references instead of dropping the memory", () => {
    const result = apply({ journal: [{
      id: "j_repair", kind: "event", text: "Rook punched Mara in the tavern",
      provenance: "observed", importance: 2, locationResolution: "exact", locationId: "loc_tavern",
      actorIds: ["pc", "  mara  "], witnessIds: ["pc", "Mara"], informedIds: [],
    }] }, maraAt("loc_tavern", true));
    const entry = result.ledger.journal.find(({ id }) => id === "j_repair");
    // whitespace padding and the bare first name are trivially repairable — losing the
    // memory over them would be memory loss, not validation
    expect(entry).toBeDefined();
    expect(entry?.actorIds).toContain("mara");
    expect(entry?.witnessIds).toContain("mara");
  });

  it("repairs first-name social impact targets", () => {
    const result = apply({ journal: [{
      id: "j_impact_repair", kind: "event", text: "Rook punched Mara in the tavern",
      provenance: "observed", importance: 2, locationResolution: "exact", locationId: "loc_tavern",
      actorIds: ["pc", "mara"], witnessIds: ["pc", "mara"], informedIds: [],
      socialImpact: { targets: [{ id: "Mara", warmth: -1 }] },
    }] }, maraAt("loc_tavern", true));
    expect(result.ledger.journal.find(({ id }) => id === "j_impact_repair")?.socialImpact?.targets).toEqual([{ id: "mara", warmth: -1 }]);
  });
});
