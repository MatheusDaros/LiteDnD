import { appendGenerationCost, generationCostDraft, generationCostLogLimit, type GenerationCostMeasurement, type GenerationCostReporter } from "./generationCosts";
import type { GameSession } from "./types";

type SessionUpdate = (transform: (current: GameSession) => GameSession | null, options?: { touchUpdatedAt?: boolean }) => GameSession | null;
type PendingGenerationCost = {
  measurement: GenerationCostMeasurement;
  turnNumber?: number;
  reportedAt: string;
};

const pendingBySession = new Map<string, PendingGenerationCost[]>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function cancelFlush(sessionId: string): void {
  const timer = timers.get(sessionId);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(sessionId);
}

function appendPending(current: GameSession, pending: readonly PendingGenerationCost[]): GameSession {
  return pending.reduce(
    (next, entry) => appendGenerationCost(next, generationCostDraft(entry.measurement, entry.turnNumber), entry.reportedAt),
    current,
  );
}

export function sessionGenerationCostReporter(sessionId: string, update: SessionUpdate, turnNumber?: number): GenerationCostReporter {
  return (measurement) => {
    const pending = pendingBySession.get(sessionId) ?? [];
    pending.push({ measurement, turnNumber, reportedAt: new Date().toISOString() });
    if (pending.length > generationCostLogLimit) pending.shift();
    pendingBySession.set(sessionId, pending);
    cancelFlush(sessionId);
    timers.set(sessionId, setTimeout(() => flushQueuedGenerationCosts(sessionId, update), 250));
  };
}

export function queuedGenerationCostSessionIds(): string[] {
  return [...pendingBySession.keys()];
}

export function flushQueuedGenerationCosts(sessionId: string, update: SessionUpdate, sessionExists = true): void {
  cancelFlush(sessionId);
  const pending = pendingBySession.get(sessionId);
  if (!pending?.length) return;
  if (!sessionExists) {
    pendingBySession.delete(sessionId);
    return;
  }
  const saved = update((current) => appendPending(current, pending), { touchUpdatedAt: false });
  if (saved) pendingBySession.delete(sessionId);
}

export function drainQueuedGenerationCosts(sessionId: string, current: GameSession): GameSession {
  const pending = pendingBySession.get(sessionId);
  if (!pending?.length) return current;
  const next = appendPending(current, pending);
  cancelFlush(sessionId);
  pendingBySession.delete(sessionId);
  return next;
}

export function clearQueuedGenerationCosts(): void {
  for (const id of timers.keys()) cancelFlush(id);
  pendingBySession.clear();
}
