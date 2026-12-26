import { describe, expect, it } from "vitest";
import { advanceTurnProgress, createTurnProgress, formatProgressDuration } from "./turnProgress";

describe("turn progress", () => {
  it("keeps one running clock while the phase changes", () => {
    const writing = advanceTurnProgress(createTurnProgress("reading", 1_000), "writing");
    expect(writing).toEqual({ phase: "writing", startedAt: 1_000 });
  });

  it("keeps the same state object when the phase has not changed", () => {
    const progress = createTurnProgress("planning", 500);
    expect(advanceTurnProgress(progress, "planning")).toBe(progress);
  });

  it("formats compact elapsed durations", () => {
    expect(formatProgressDuration(999)).toBe("<1s");
    expect(formatProgressDuration(59_999)).toBe("59s");
    expect(formatProgressDuration(61_000)).toBe("1:01");
  });
});
