import { generationCostLogLimit } from "./generationCosts";
import type { GameSession } from "./types";

function campaignTime(session: GameSession): number {
  const time = Date.parse(session.updatedAt ?? "");
  return Number.isFinite(time) ? time : 0;
}

function withAdditiveGenerationCosts(stored: GameSession, current: GameSession): GameSession {
  const localEntries = current.generationCosts ?? [];
  if (!localEntries.length) return stored;
  const entries = [...stored.generationCosts ?? []];
  const known = new Set(entries.map(({ id }) => id));
  for (const entry of localEntries) {
    if (!known.has(entry.id)) entries.push(entry);
  }
  return entries.length === (stored.generationCosts?.length ?? 0)
    ? stored
    : {
      ...stored,
      generationCosts: entries
        .sort((first, second) => Date.parse(first.createdAt) - Date.parse(second.createdAt))
        .slice(-generationCostLogLimit),
    };
}

// A refresh can overlap an optimistic local mutation: object identity marks which
// in-memory records changed while IndexedDB was being read, and updatedAt decides
// whether that local change or the stored row represents the newer campaign revision.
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
    if (before === current) merged.push(stored);
    else if (campaignTime(stored) > campaignTime(current)) merged.push(withAdditiveGenerationCosts(stored, current));
    else merged.push(current);
  }

  for (const current of currentSessions) {
    if (storedIds.has(current.id)) continue;
    const before = refreshBaseline.get(current.id);
    if (!before || (before !== current && campaignTime(current) > campaignTime(before))) merged.push(current);
  }
  return merged;
}
