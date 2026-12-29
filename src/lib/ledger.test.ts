import { describe, expect, it } from "vitest";
import { applyLedgerPatch, derivePlayerKnowledge, diffInventory, parseCampaignLedgerPatch } from "./ledger";
import { deriveRelationship } from "./relationships";
import { createEmptyCampaignLedger, type CampaignLedger, type CharacterFacts, type InventoryItem } from "./types";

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

it("marks who left, stayed, and re-entered when the player changes locations", () => {
  const cast = [
    ...characters(),
    { id: "orsin", name: "Orsin", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_tavern" },
  ];
  const result = apply({
    playerLocationId: "loc_market",
    characters: [
      { id: "mara", locationId: "loc_tavern", presence: "absent" },
      { id: "orsin", locationId: "loc_market", presence: "present" },
    ],
  }, cast);
  expect(result.characterFacts.find(({ id }) => id === "mara")).toMatchObject({ presentInScene: false, locationId: "loc_tavern" });
  expect(result.characterFacts.find(({ id }) => id === "orsin")).toMatchObject({ presentInScene: true, locationId: "loc_market" });
  expect(apply({ characters: [{ id: "mara", locationId: "loc_market", presence: "present" }] }, result.characterFacts, result.ledger)
    .characterFacts.find(({ id }) => id === "mara")).toMatchObject({ presentInScene: true, locationId: "loc_market" });
});

function maraAt(locationId: string | undefined, presentInScene: boolean | undefined): CharacterFacts[] {
  return characters().map((character) => character.id === "mara" ? { ...character, locationId, presentInScene } : character);
}

describe("journal tag parsing", () => {
  const entry = {
    id: "j_new", kind: "event", text: "Rook finds a note.", provenance: "observed", importance: 3,
    locationResolution: "exact", locationId: "loc_tavern", actorIds: ["pc"], witnessIds: ["pc"],
  };

  it("saves usable tags lowercase", () => {
    const patch = parseCampaignLedgerPatch({ journal: [{ ...entry, tags: [" Bronze Key ", "Night Watch"] }] });
    expect(apply(patch).ledger.journal.find(({ id }) => id === "j_new")?.tags).toEqual(["bronze key", "night watch"]);
  });

  it("keeps the journal entry when tags are missing", () => {
    const patch = parseCampaignLedgerPatch({ journal: [entry] });
    expect(apply(patch).ledger.journal.find(({ id }) => id === "j_new")?.tags).toEqual([]);
  });
});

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

  it("renames a lowercase descriptive NPC by id without losing relationship or knowledge", () => {
    const created = apply({
      characters: [{
        id: "new:chandler",
        name: "the chandler",
        addKnownFacts: [{ text: "The copper kettle is hers." }],
        addIgnorantOf: ["Rook is a smuggler."],
      }],
      journal: [{
        id: "j_chandler_fair_price",
        kind: "relationship",
        text: "The chandler offered Rook a fair price.",
        provenance: "observed",
        actorIds: ["pc", "new:chandler"],
        witnessIds: ["pc", "new:chandler"],
        locationId: "loc_tavern",
        locationResolution: "exact",
        importance: 3,
        tags: ["the chandler", "fair price"],
        socialImpact: { targets: [{ id: "new:chandler", trust: 1, warmth: 0.5 }] },
      }],
    });
    const beforeRename = created.characterFacts.find(({ id }) => id === "new:chandler")!;
    const beforeRelationship = deriveRelationship({ ledger: created.ledger }, "new:chandler");
    const renamed = applyLedgerPatch({ characterFacts: created.characterFacts, ledger: created.ledger }, {
      characters: [{ id: "new:chandler", name: "Mirela" }],
    }, 8, now);
    const afterRename = renamed.characterFacts.find(({ id }) => id === "new:chandler")!;

    expect(created.rejected).toEqual([]);
    expect(renamed.rejected).toEqual([]);
    expect(beforeRename.name).toBe("the chandler");
    expect(renamed.characterFacts.filter(({ id }) => id === "new:chandler")).toHaveLength(1);
    expect(afterRename).toMatchObject({
      id: "new:chandler",
      name: "Mirela",
      knownFacts: ["The copper kettle is hers."],
      ignorantOf: ["Rook is a smuggler."],
    });
    expect(deriveRelationship({ ledger: renamed.ledger }, "new:chandler")).toEqual(beforeRelationship);
    expect(renamed.ledger.journal.find(({ id }) => id === "j_chandler_fair_price")?.socialImpact?.targets)
      .toContainEqual({ id: "new:chandler", trust: 1, warmth: 0.5 });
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

  it("accepts a new item whose holder was given as its destination, and only for someone who exists", () => {
    const result = apply({ inventory: [
      { op: "add", id: "item_purse", name: "stolen purse", to: { type: "character", characterId: "mara" } },
      { op: "add", id: "item_knife", name: "knife", to: { type: "character", characterId: "ghost" } },
      { op: "add", id: "item_hat", name: "hat" },
    ] });
    expect(result.ledger.inventory.find(({ id }) => id === "item_purse")?.holder).toEqual({ type: "character", characterId: "mara" });
    expect(result.rejected).toHaveLength(2);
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

describe("trades", () => {
  const mara = { type: "character" as const, characterId: "mara" };
  const goods = { op: "add" as const, id: "item_rope", name: "rope", quantity: 1, holder: { type: "player" as const }, tradeId: "rope-sale" };
  const pay = (quantity: number) => ({ op: "move" as const, itemId: "item_coins", quantity, to: mara, tradeId: "rope-sale" });
  const held = (result: ReturnType<typeof apply>) => result.ledger.inventory.map(({ name, quantity, holder }) => `${quantity} ${name} ${holder.type}`).sort();

  it("records goods and payment together", () => {
    const result = apply({ inventory: [goods, pay(3)] });
    expect(result.rejected).toEqual([]);
    expect(held(result)).toEqual(["1 iron key player", "1 rope player", "2 gold coins player", "3 gold coins character"]);
  });

  it.each([["payment last", [goods, pay(9)]], ["payment first", [pay(9), goods]]])("records neither when the payment fails: %s", (_name, inventory) => {
    const result = apply({ inventory });
    expect(held(result)).toEqual(held(apply({})));
    expect(result.rejected).toHaveLength(2);
  });

  it("runs a trade in the order given, so coins credited in between can pay for it", () => {
    const wage = { op: "add" as const, name: "gold coins", quantity: 4, holder: { type: "player" as const } };
    const result = apply({ inventory: [goods, wage, pay(9)] });
    expect(result.rejected).toEqual([]);
    expect(held(result)).toEqual(["1 iron key player", "1 rope player", "9 gold coins character"]);
  });

  it("keeps a sound trade when another one fails", () => {
    const lamp = [{ op: "add" as const, id: "item_lamp", name: "lamp", holder: { type: "player" as const }, tradeId: "lamp" }, { op: "move" as const, itemId: "item_coins", quantity: 4, to: mara, tradeId: "lamp" }];
    const result = apply({ inventory: [goods, pay(9), ...lamp] });
    expect(held(result)).toEqual(["1 gold coins player", "1 iron key player", "1 lamp player", "4 gold coins character"]);
    expect(result.rejected.map(({ index }) => index).sort()).toEqual([0, 1]);
  });

  it("does not hold other changes to a failed trade, wherever they sit", () => {
    const key = { op: "move" as const, itemId: "item_key", to: mara };
    const result = apply({ inventory: [goods, key, pay(9), { op: "add", id: "item_bun", name: "bun", holder: { type: "player" } }] });
    expect(held(result)).toEqual(["1 bun player", "1 iron key character", "5 gold coins player"]);
    expect(result.rejected.map(({ index }) => index).sort()).toEqual([0, 2]);
  });
});

describe("journal provenance and audience validation", () => {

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










  it("preserves a present hearer in both witness and recipient audiences", () => {
    const result = apply({
      playerLocationId: "loc_tavern",
      journal: [{
        id: "j_retell", kind: "dialogue", text: "Mara tells Rook the watch found the silver dagger.", provenance: "testimony",
        actorIds: ["mara"], witnessIds: ["pc", "mara"], informedIds: ["pc"], locationId: "loc_tavern", importance: 3,
      }],
    });
    expect(result.rejected).toEqual([]);
    expect(result.ledger.journal.find(({ id }) => id === "j_retell")).toMatchObject({
      witnessIds: ["pc", "mara"],
      informedIds: ["pc"],
    });
  });

  it("rejects colliding journal ids and ambiguous references instead of retargeting corrections", () => {
    const result = apply({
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
    expect(result.rejected.length).toBeGreaterThanOrEqual(2);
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
      characters: [{ id: "pc", locationId: "loc_dock" }],
    });
    expect(result.rejected).toEqual([]);
    expect(result.ledger.playerLocationId).toBe("loc_dock");
    expect(result.characterFacts.find(({ id }) => id === "pc")?.presentInScene).toBe(true);
  });

  it("keeps the player's death when the same entry calls them absent and clears the old health", () => {
    const player: CharacterFacts = { id: "pc", name: "Ansel", isPlayer: true, knownFacts: [], ignorantOf: [], healthState: "critically wounded", presentInScene: true };
    const result = applyLedgerPatch({ characterFacts: [player], ledger: createEmptyCampaignLedger() }, {
      characters: [{ id: "pc", healthState: "dead", clearHealthState: true, addConditions: ["severed spine"], presence: "absent" }],
    }, 5);
    expect(result.rejected).toEqual([]);
    expect(result.characterFacts[0]).toMatchObject({ healthState: "dead", conditions: ["severed spine"], presentInScene: true });
  });

  it("keeps a death until the story names what brought them back, and keeps the rest of the entry", () => {
    const player: CharacterFacts = { id: "pc", name: "Ansel", isPlayer: true, knownFacts: [], ignorantOf: [], healthState: "dead", presentInScene: true };
    const apply = (entry: object) => applyLedgerPatch({ characterFacts: [player], ledger: createEmptyCampaignLedger() }, { characters: [{ id: "pc", ...entry }] }, 5);
    for (const entry of [{ healthState: "critically wounded" }, { clearHealthState: true }]) {
      const result = apply({ ...entry, addConditions: ["mud-caked"] });
      expect(result.rejected).toHaveLength(1);
      expect(result.characterFacts[0]).toMatchObject({ healthState: "dead", conditions: ["mud-caked"] });
    }
    expect(apply({ healthState: "Dead" }).rejected).toEqual([]);
    expect(apply({ healthState: "weak", broughtBackBy: "the healer's rite" })).toMatchObject({ rejected: [], characterFacts: [{ healthState: "weak" }] });
    expect(apply({ clearHealthState: true, broughtBackBy: "the healer's rite" }).characterFacts[0].healthState).toBeUndefined();
  });

  it("still clears health when no new state is named", () => {
    const player: CharacterFacts = { id: "pc", name: "Ansel", isPlayer: true, knownFacts: [], ignorantOf: [], healthState: "wounded" };
    const result = applyLedgerPatch({ characterFacts: [player], ledger: createEmptyCampaignLedger() }, { characters: [{ id: "pc", clearHealthState: true }] }, 5);
    expect(result.characterFacts[0].healthState).toBeUndefined();
  });

  it("moves an item to its holder when the model names no other destination", () => {
    const ledger = { ...createEmptyCampaignLedger(), playerLocationId: "bridge", locations: [{ id: "bridge", label: "Bridge", firstTurn: 1, updatedTurn: 1 }],
      inventory: [{ id: "pike", name: "pike", quantity: 1, holder: { type: "character" as const, characterId: "pc" }, firstTurn: 1, updatedTurn: 1 }] };
    const player: CharacterFacts = { id: "pc", name: "Ansel", isPlayer: true, knownFacts: [], ignorantOf: [] };
    const result = applyLedgerPatch({ characterFacts: [player], ledger }, { inventory: [{ op: "move", itemId: "pike", holder: { type: "location", locationId: "bridge" } }] } as never, 5);
    expect(result.rejected).toEqual([]);
    expect(result.ledger.inventory[0].holder).toEqual({ type: "location", locationId: "bridge" });
  });

  it("does not overwrite the player-chosen canonical name with an alias", () => {
    const result = apply({ characters: [{ id: "pc", name: "Captain Silver" }] });
    expect(result.characterFacts.find(({ id }) => id === "pc")?.name).toBe("Rook");
  });
});

describe("parseCampaignLedgerPatch", () => {
  const storeSocialMemory = (socialImpact?: unknown) => {
    const journalEntry = {
      id: "j_social", kind: "dialogue", text: "Rook thanks Mara.", provenance: "observed",
      importance: 2, locationResolution: "final-scene", tags: ["mara"],
      ...(socialImpact === undefined ? {} : { socialImpact }),
    };
    const patch = parseCampaignLedgerPatch({ journal: [journalEntry] });
    const result = applyLedgerPatch({ characterFacts: characters(), ledger: ledger() }, patch, 3);
    return result.ledger.journal.find(({ id }) => id === "j_social")!;
  };

  it("parses a compact delta while preserving required meaning", () => {
    expect(parseCampaignLedgerPatch({
      characters: [{ id: "mara", addKnownFacts: [{ text: "Mara heard the joke." }], presence: "present" }],
      locations: [{ id: "loc_tavern", label: "Tavern" }],
      playerLocationId: "loc_tavern",
      inventory: [{ op: "move", itemId: "item_key", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", kind: "joke", text: "The spoon joke.", provenance: "observed", importance: 4, witnessIds: ["mara"], locationResolution: "final-scene" }],
    })).toMatchObject({
      characters: [{ id: "mara", presence: "present" }],
      inventory: [{ op: "move", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", importance: 4 }],
    });
  });

  it("still parses and stores replies without socialImpact", () => {
    expect(storeSocialMemory()).not.toHaveProperty("socialImpact");
  });

  it("stores no socialImpact when extraction returns an empty target list", () => {
    expect(storeSocialMemory({ targets: [] })).not.toHaveProperty("socialImpact");
  });

  it("stores socialImpact when extraction returns a target", () => {
    expect(storeSocialMemory({ targets: [{ id: "mara", warmth: 0.5 }] })).toMatchObject({
      socialImpact: { targets: [{ id: "mara", warmth: 0.5 }] },
    });
  });

  it("clamps socialImpact axes to ±4", () => {
    expect(storeSocialMemory({ targets: [{ id: "mara", trust: 5, warmth: -5 }] })).toMatchObject({
      socialImpact: { targets: [{ id: "mara", trust: 4, warmth: -4 }] },
    });
  });

  it("finds a place under its new: id, its bare id or its label, and adds one the story only named", () => {
    const place = (reference: string, locations: { id: string; label: string }[] = []) =>
      applyLedgerPatch({ characterFacts: characters(), ledger: ledger() }, parseCampaignLedgerPatch({ locations, playerLocationId: reference }), 3);
    const street = [{ id: "street", label: "Rope Street" }];
    for (const reference of ["street", "new:street", "Rope Street"]) expect(place(reference, street).ledger.playerLocationId).toBe("street");
    // the same place defined twice resolves to the one already known
    expect(place("new:market", [{ id: "new:market", label: "Market" }]).ledger.playerLocationId).toBe("loc_market");
    const coined = place("new:tide-gate");
    expect(coined.rejected).toEqual([]);
    expect(coined.ledger.locations.at(-1)).toMatchObject({ id: "new:tide-gate", label: "Tide gate" });
    expect(place("tide-gate").rejected).toMatchObject([{ reason: "Player location does not exist." }]);
  });

  it("loses only the item whose holder it cannot place, and reports it", () => {
    const patch = parseCampaignLedgerPatch({
      inventory: [{ op: "move", itemId: "item_key", to: { type: "environment" } }, { op: "move", itemId: "item_coins", to: { type: "character", characterId: "mara" } }],
      journal: [{ id: "j1", kind: "event", text: "The key fell into the shadows.", provenance: "observed", importance: 3, locationResolution: "final-scene" }],
    });
    const result = applyLedgerPatch({ characterFacts: characters(), ledger: ledger() }, patch, 3);
    expect(result.rejected).toMatchObject([{ section: "inventory", index: 0, reason: "Inventory holder does not exist." }]);
    expect(result.ledger.inventory.map(({ id, holder }) => [id, holder.type])).toEqual([["item_key", "player"], ["item_coins", "character"]]);
    expect(result.ledger.journal.map(({ id }) => id)).toContain("j1");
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

describe("diffInventory", () => {
  const item = (id: string, name: string, quantity: number, holder: InventoryItem["holder"]): InventoryItem => ({
    id, name, quantity, holder, firstTurn: 1, updatedTurn: 1,
  });
  const player = { type: "player" } as const;
  const maren = { type: "character", characterId: "char-maren" } as const;

  it("captures additions, removals, quantity changes, and moves", () => {
    const before = [
      item("a", "rope", 1, player),
      item("b", "arrows", 20, player),
      item("c", "lantern", 1, player),
    ];
    const after = [
      item("a", "rope", 1, maren),
      item("b", "arrows", 12, maren),
      item("d", "key", 1, player),
    ];
    const lines = diffInventory(before, after);
    expect(lines).toContainEqual({ kind: "moved", name: "rope", holder: maren, fromPlayer: true });
    expect(lines).toContainEqual({ kind: "quantity", name: "arrows", before: 20, after: 12, fromPlayer: true });
    expect(lines).toContainEqual({ kind: "moved", name: "arrows", holder: maren, fromPlayer: true });
    expect(lines).toContainEqual({ kind: "added", name: "key", quantity: 1, holder: player });
    expect(lines).toContainEqual({ kind: "removed", name: "lantern", quantity: 1, fromPlayer: true });
  });

  it("reports nothing when inventory is unchanged", () => {
    const inv = [item("a", "rope", 1, player)];
    expect(diffInventory(inv, inv.map((entry) => ({ ...entry })))).toEqual([]);
  });
});

describe("derivePlayerKnowledge", () => {
  const player: CharacterFacts = { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] };
  const entry = (id: string, turnNumber: number, witnessIds: string[], informedIds: string[] = []) => ({
    id, turnNumber, kind: "event" as const, text: `memory ${id}`, provenance: "observed" as const,
    actorIds: [], witnessIds, informedIds, locationId: "loc_tavern", importance: 3,
    tags: [], aboutEntryIds: [], status: "active" as const, supersedes: [], createdAt: "2026-01-01T00:00:00Z",
  });
  const session = {
    characterFacts: [player],
    ledger: { ...createEmptyCampaignLedger(), journal: [
      entry("j_seen", 3, ["pc", "mara"]),
      entry("j_told", 5, [], ["pc"]),
      entry("j_hidden", 4, ["mara"]),
      entry("j_first", 1, ["pc"]),
    ] },
  } as unknown as Parameters<typeof derivePlayerKnowledge>[0];

  it("derives witnessed and informed memories in turn order, excluding unwitnessed", () => {
    expect(derivePlayerKnowledge(session)).toEqual(["memory j_first", "memory j_seen", "memory j_told"]);
  });

  it("returns empty without a player character", () => {
    expect(derivePlayerKnowledge({ ...session, characterFacts: [] })).toEqual([]);
  });

  it("excludes revoked memories, and superseded ones whose correction the player also perceived", () => {
    const rumor = { ...entry("j_rumor", 2, ["pc"]), status: "superseded" as const, supersededBy: "j_truth" };
    const truth = { ...entry("j_truth", 6, ["pc"]), supersedes: ["j_rumor"] };
    const revoked = { ...entry("j_revoked", 3, ["pc"]), status: "revoked" as const };
    const uncorrected = { ...entry("j_uncorrected", 4, ["pc"]), status: "superseded" as const, supersededBy: "j_private_truth" };
    const privateTruth = { ...entry("j_private_truth", 7, ["mara"]), supersedes: ["j_uncorrected"] };
    const s = { ...session, ledger: { ...session.ledger, journal: [rumor, truth, revoked, uncorrected, privateTruth] } };
    // correction witnessed: only the truth remains; correction NOT witnessed: the belief remains
    expect(derivePlayerKnowledge(s)).toEqual(["memory j_uncorrected", "memory j_truth"]);
  });
});
