import { describe, expect, it } from "vitest";
import { visibleTurnChanges } from "./turnChanges";
import type { ChatMessage, GameSession } from "./types";

const item = (name: string, holder: object) => ({ id: name, name, quantity: 1, holder, firstTurn: 1, updatedTurn: 1 });
const session = {
  characterFacts: [{ id: "pc", name: "Rook", isPlayer: true }, { id: "serah", name: "Serah" }, { id: "orsin", name: "Orsin" }],
  ledger: { journal: [
    { turnNumber: 4, status: "active", witnessIds: ["pc"], informedIds: [], socialImpact: { targets: [{ id: "serah", trust: 1, warmth: -2 }] } },
    { turnNumber: 4, status: "active", witnessIds: ["orsin"], informedIds: [], socialImpact: { targets: [{ id: "orsin", trust: -3 }] } },
    { turnNumber: 3, status: "active", witnessIds: ["pc"], informedIds: [], socialImpact: { targets: [{ id: "orsin", trust: 2 }] } },
  ] },
} as unknown as GameSession;
const message = (delta: unknown[], inventory: unknown[] = []) => ({
  turnNumber: 4, inventoryDelta: delta, memoryBefore: { ledger: { inventory } },
}) as unknown as ChatMessage;

describe("visible turn changes", () => {
  it("shows what the player gained and lost", () => {
    const changes = visibleTurnChanges(session, message([
      { kind: "added", name: "Brass key", quantity: 2, holder: { type: "player" } },
      { kind: "moved", name: "Satchel", holder: { type: "character", characterId: "serah" } },
    ], [item("Satchel", { type: "player" })]));
    expect(changes.map(({ text }) => text)).toEqual(["+ Brass key ×2", "− Satchel", "Serah cools toward you"]);
  });

  it("keeps unseen changes hidden", () => {
    const changes = visibleTurnChanges(session, message([
      { kind: "added", name: "Poison", quantity: 1, holder: { type: "character", characterId: "orsin" } },
      { kind: "removed", name: "Hidden will", quantity: 1 },
    ], [item("Hidden will", { type: "character", characterId: "orsin" })]));
    expect(changes.map(({ text }) => text)).toEqual(["Serah cools toward you"]);
  });
});
