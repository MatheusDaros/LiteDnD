import { appendGenerationCost, generationCostDraft, type GenerationCostMeasurement, type GenerationCostReporter } from "./generationCosts";
import type { GameSession } from "./types";

type SessionUpdate = (transform: (current: GameSession) => GameSession | null, options?: { touchUpdatedAt?: boolean }) => GameSession | null;
type PendingGenerationCost = {
  measurement: GenerationCostMeasurement;
  turnNumber?: number;
  reportedAt: string;
};

const pendingBySession = new Map<string, PendingGenerationCost[]>();
const pendingLimit = 100;

export function sessionGenerationCostReporter(sessionId: string, update: SessionUpdate, turnNumber?: number): GenerationCostReporter {
  return (measurement) => {
    const reportedAt = new Date().toISOString();
    const saved = update((current) => appendGenerationCost(current, generationCostDraft(measurement, turnNumber), reportedAt), { touchUpdatedAt: false });
    if (saved) return;
    const pending = pendingBySession.get(sessionId) ?? [];
    if (pending.length < pendingLimit) {
      pending.push({ measurement, turnNumber, reportedAt });
      pendingBySession.set(sessionId, pending);
    }
  };
}

export function queuedGenerationCostSessionIds(): string[] {
  return [...pendingBySession.keys()];
}

export function flushQueuedGenerationCosts(sessionId: string, update: SessionUpdate, sessionExists = true): void {
  const pending = pendingBySession.get(sessionId);
  if (!pending?.length) return;
  if (!sessionExists) {
    pendingBySession.delete(sessionId);
    return;
  }
  const saved = update((current) => pending.reduce(
    (next, entry) => appendGenerationCost(next, generationCostDraft(entry.measurement, entry.turnNumber), entry.reportedAt),
    current,
  ), { touchUpdatedAt: false });
  if (saved) pendingBySession.delete(sessionId);
}

export function clearQueuedGenerationCosts(): void {
  pendingBySession.clear();
}
