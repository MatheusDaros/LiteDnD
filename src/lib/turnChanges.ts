import type { ChatMessage, GameSession } from "./types";

export type TurnChange = { key: string; text: string; tone: "gain" | "loss"; characterId?: string };

const axes = [
  { key: "trust", up: "trusts you more", down: "trusts you less" },
  { key: "warmth", up: "warms to you", down: "cools toward you" },
  { key: "respectFear", up: "respects you more", down: "respects you less" },
] as const;

const amount = (quantity: number) => quantity > 1 ? ` ×${quantity}` : "";

/** What this turn changed, limited to what the player character owns, saw or was told. */
export function visibleTurnChanges(session: GameSession, message: ChatMessage): TurnChange[] {
  const changes: TurnChange[] = [];
  const before = message.memoryBefore?.ledger.inventory;
  const owned = (name: string) => before?.some((item) => item.name === name && item.holder.type === "player");
  for (const [index, line] of (message.inventoryDelta ?? []).entries()) {
    const key = `item-${index}`;
    if ((line.kind === "added" || line.kind === "moved") && line.holder.type === "player") {
      changes.push({ key, text: `+ ${line.name}${line.kind === "added" ? amount(line.quantity) : ""}`, tone: "gain" });
    } else if ((line.kind === "removed" || line.kind === "moved") && owned(line.name)) {
      changes.push({ key, text: `− ${line.name}${line.kind === "removed" ? amount(line.quantity) : ""}`, tone: "loss" });
    } else if (line.kind === "quantity" && owned(line.name)) {
      changes.push({ key, text: `${line.name}: ${line.before} → ${line.after}`, tone: line.after > line.before ? "gain" : "loss" });
    }
  }

  const playerId = session.characterFacts.find(({ isPlayer }) => isPlayer)?.id;
  const shifts = new Map<string, { trust: number; warmth: number; respectFear: number }>();
  for (const entry of session.ledger.journal) {
    if (entry.turnNumber !== message.turnNumber || entry.status !== "active" || !playerId) continue;
    if (!entry.witnessIds.includes(playerId) && !entry.informedIds.includes(playerId)) continue;
    for (const target of entry.socialImpact?.targets ?? []) {
      const total = shifts.get(target.id) ?? { trust: 0, warmth: 0, respectFear: 0 };
      for (const { key } of axes) total[key] += target[key] ?? 0;
      shifts.set(target.id, total);
    }
  }
  for (const [id, total] of shifts) {
    const character = session.characterFacts.find((candidate) => candidate.id === id && !candidate.isPlayer);
    const strongest = axes.toSorted((a, b) => Math.abs(total[b.key]) - Math.abs(total[a.key]))[0];
    const value = total[strongest.key];
    if (!character || !value) continue;
    changes.push({ key: `bond-${id}`, text: `${character.name} ${value > 0 ? strongest.up : strongest.down}`, tone: value > 0 ? "gain" : "loss", characterId: id });
  }
  return changes;
}
