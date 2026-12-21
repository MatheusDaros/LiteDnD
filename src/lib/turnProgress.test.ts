import { describe, expect, it } from "vitest";
import { advanceTurnProgress, createTurnProgress, formatProgressDuration } from "./turnProgress";

describe("turn progress", () => {
  it("records the completed phase duration when advancing", () => {
    const started = createTurnProgress("reading", 1_000);
    const remembering = advanceTurnProgress(started, "remembering", 2_400);
    const writing = advanceTurnProgress(remembering, "writing", 4_900);

    expect(writing).toMatchObject({
      phase: "writing",
      startedAt: 1_000,
      phaseStartedAt: 4_900,
      completedPhases: [
        { phase: "reading", durationMs: 1_400 },
        { phase: "remembering", durationMs: 2_500 },
      ],
    });
  });

  it("keeps the same state object when the phase has not changed", () => {
    const progress = createTurnProgress("planning", 500);
    expect(advanceTurnProgress(progress, "planning", 900)).toBe(progress);
  });

  it("formats compact elapsed durations", () => {
    expect(formatProgressDuration(999)).toBe("<1s");
    expect(formatProgressDuration(59_999)).toBe("59s");
    expect(formatProgressDuration(61_000)).toBe("1:01");
  });
});
