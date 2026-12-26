import { appendGenerationCost, generationCostDraft, generationCostLogLimit, type GenerationCostMeasurement, type GenerationCostReporter } from "./generationCosts";
import type { GameSession } from "./types";

type SessionUpdate = (transform: (current: GameSession) => GameSession | null, options?: { touchUpdatedAt?: boolean }) => GameSession | null;
type PendingGenerationCost = {
  measurement: GenerationCostMeasurement;
  turnNumber?: number;
  reportedAt: string;
};

const pendingBySession = new Map<string, PendingGenerationCost[]>();
const timers = new Map<string, { timer: ReturnType<typeof setTimeout>; update: SessionUpdate }>();
let removeLifecycleListeners: (() => void) | undefined;

function watchPageLifecycle(): void {
  if (removeLifecycleListeners || typeof window === "undefined" || typeof document === "undefined") return;
  const page = window;
  const doc = document;
  const flush = () => {
    for (const [id, { update }] of [...timers]) flushQueuedGenerationCosts(id, update);
  };
  const onVisibilityChange = () => {
    if (doc.visibilityState === "hidden") flush();
  };
  page.addEventListener("pagehide", flush);
  doc.addEventListener("visibilitychange", onVisibilityChange);
  removeLifecycleListeners = () => {
    page.removeEventListener("pagehide", flush);
    doc.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

function cancelFlush(sessionId: string): void {
  const scheduled = timers.get(sessionId);
  if (scheduled) clearTimeout(scheduled.timer);
  timers.delete(sessionId);
  if (!timers.size && removeLifecycleListeners) {
    removeLifecycleListeners();
    removeLifecycleListeners = undefined;
  }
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
    const previous = timers.get(sessionId);
    if (previous) clearTimeout(previous.timer);
    const timer = setTimeout(() => flushQueuedGenerationCosts(sessionId, update), 250);
    timers.set(sessionId, { timer, update });
    watchPageLifecycle();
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
