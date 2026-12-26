export const TURN_PROGRESS_PHASES = ["reading", "remembering", "planning", "writing", "saving"] as const;

export type TurnProgressPhase = (typeof TURN_PROGRESS_PHASES)[number];

export interface TurnProgressState {
  phase: TurnProgressPhase;
  startedAt: number;
  slow?: boolean;
}

export function createTurnProgress(initialPhase: TurnProgressPhase = "reading", now = Date.now()): TurnProgressState {
  return {
    phase: initialPhase,
    startedAt: now,
  };
}

export function advanceTurnProgress(current: TurnProgressState, nextPhase: TurnProgressPhase): TurnProgressState {
  return current.phase === nextPhase ? current : { ...current, phase: nextPhase };
}

export const TURN_PROGRESS_LABELS: Readonly<Record<TurnProgressPhase, string>> = {
  reading: "Reading your action",
  remembering: "Recalling the story so far",
  planning: "Planning the scene",
  writing: "Writing the story",
  saving: "Saving the turn",
};

export function formatProgressDuration(durationMs: number): string {
  const clamped = Math.max(0, durationMs);
  if (clamped < 1000) return "<1s";
  const totalSeconds = Math.floor(clamped / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}
