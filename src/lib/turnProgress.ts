export const TURN_PROGRESS_PHASES = ["reading", "remembering", "planning", "writing", "saving"] as const;

export type TurnProgressPhase = (typeof TURN_PROGRESS_PHASES)[number];

export interface CompletedTurnProgressPhase {
  phase: TurnProgressPhase;
  durationMs: number;
}

export interface TurnProgressState {
  phase: TurnProgressPhase;
  startedAt: number;
  phaseStartedAt: number;
  completedPhases: CompletedTurnProgressPhase[];
}

export function createTurnProgress(initialPhase: TurnProgressPhase = "reading", now = Date.now()): TurnProgressState {
  return {
    phase: initialPhase,
    startedAt: now,
    phaseStartedAt: now,
    completedPhases: [],
  };
}

export function advanceTurnProgress(current: TurnProgressState, nextPhase: TurnProgressPhase, now = Date.now()): TurnProgressState {
  if (current.phase === nextPhase) return current;
  return {
    ...current,
    phase: nextPhase,
    phaseStartedAt: now,
    completedPhases: [
      ...current.completedPhases,
      { phase: current.phase, durationMs: Math.max(0, now - current.phaseStartedAt) },
    ],
  };
}

export const TURN_PROGRESS_COPY: Readonly<Record<TurnProgressPhase, { label: string; shortLabel: string; hint: string }>> = {
  reading: {
    label: "Reading your action",
    shortLabel: "Action",
    hint: "Checking whether the action needs dice and preparing any required roll.",
  },
  remembering: {
    label: "Recalling story memory",
    shortLabel: "Memory",
    hint: "Finding older promises, rumors, events, and knowledge boundaries that still matter.",
  },
  planning: {
    label: "Planning the scene",
    shortLabel: "Scene plan",
    hint: "The GM is setting the outcome, pacing, and knowledge boundaries before any visible prose.",
  },
  writing: {
    label: "Writing the narration",
    shortLabel: "Narration",
    hint: "The scene plan is complete; visible prose streams in as it is written.",
  },
  saving: {
    label: "Updating campaign memory",
    shortLabel: "Memory save",
    hint: "Validating memory, scene boundaries, and chapter state before the next turn.",
  },
};

export function formatProgressDuration(durationMs: number): string {
  const clamped = Math.max(0, durationMs);
  if (clamped < 1000) return "<1s";
  const totalSeconds = Math.floor(clamped / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}
