import { describe, expect, it } from "vitest";
import { visibleTurnChanges } from "./turnChanges";
import { diffInventory } from "./ledger";
import type { ChatMessage, GameSession, InventoryItem } from "./types";

const item = (id: string, name: string, quantity: number, holder: InventoryItem["holder"]): InventoryItem => ({ id, name, quantity, holder, state: "", firstTurn: 1, updatedTurn: 1 });
const rook = { type: "player" } as const;
const orsin = { type: "character", characterId: "orsin" } as const;
const session = {
  characterFacts: [{ id: "pc", name: "Rook", isPlayer: true }, { id: "serah", name: "Serah" }, { id: "orsin", name: "Orsin" }],
  ledger: { journal: [
    { turnNumber: 4, status: "active", witnessIds: ["pc"], informedIds: [], socialImpact: { targets: [{ id: "serah", trust: 1, warmth: -2 }] } },
    { turnNumber: 4, status: "active", witnessIds: ["orsin"], informedIds: [], socialImpact: { targets: [{ id: "orsin", trust: -3 }] } },
    { turnNumber: 3, status: "active", witnessIds: ["pc"], informedIds: [], socialImpact: { targets: [{ id: "orsin", trust: 2 }] } },
  ] },
} as unknown as GameSession;
const message = (before: InventoryItem[], after: InventoryItem[]) => ({ turnNumber: 4, inventoryDelta: diffInventory(before, after) }) as unknown as ChatMessage;

describe("visible turn changes", () => {
  it("shows what the player gained and lost", () => {
    const changes = visibleTurnChanges(session, message(
      [item("a", "Satchel", 1, rook)], [item("b", "Brass key", 2, rook), item("a", "Satchel", 1, orsin)],
    ));
    expect(changes.map(({ text }) => text)).toEqual(["+ Brass key ×2", "− Satchel", "Serah cools toward you"]);
  });

  it("keeps unseen changes hidden", () => {
    const changes = visibleTurnChanges(session, message(
      [item("a", "Hidden will", 1, orsin)], [item("b", "Poison", 1, orsin)],
    ));
    expect(changes.map(({ text }) => text)).toEqual(["Serah cools toward you"]);
  });

  it("does not mistake someone else's stack for the player's", () => {
    const mine = item("a", "Arrows", 20, rook);
    const spent = visibleTurnChanges(session, message([mine, item("b", "Arrows", 12, orsin)], [mine, item("b", "Arrows", 3, orsin)]));
    const lost = visibleTurnChanges(session, message([mine, item("b", "Arrows", 12, orsin)], [mine]));
    expect([...spent, ...lost].filter(({ key }) => key.startsWith("item"))).toEqual([]);
  });
});
