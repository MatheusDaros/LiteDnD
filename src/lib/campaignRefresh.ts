import type { GameSession } from "./types";

// A refresh can overlap an optimistic local mutation: object identity marks which
// in-memory records changed while IndexedDB was being read. Those local versions win
// in memory; the serialized IndexedDB merge still decides the durable winner by time.
export function mergeRefreshedCampaigns(
  storedSessions: readonly GameSession[],
  currentSessions: readonly GameSession[],
  refreshBaseline: ReadonlyMap<string, GameSession>,
): GameSession[] {
  const currentById = new Map(currentSessions.map((session) => [session.id, session]));
  const storedIds = new Set<string>();
  const merged: GameSession[] = [];

  for (const stored of storedSessions) {
    storedIds.add(stored.id);
    const before = refreshBaseline.get(stored.id);
    const current = currentById.get(stored.id);
    if (!current) {
      // Present when the read began but absent now: this tab deleted it during the read.
      if (!before) merged.push(stored);
      continue;
    }
    merged.push(before === current ? stored : current);
  }

  for (const current of currentSessions) {
    if (!storedIds.has(current.id) && refreshBaseline.get(current.id) !== current) merged.push(current);
  }
  return merged;
}
