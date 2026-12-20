import { beforeEach, describe, expect, it, vi } from "vitest";
import { measuredGenerationCost } from "./generationCosts";
import { clearQueuedGenerationCosts, flushQueuedGenerationCosts, queuedGenerationCostSessionIds, sessionGenerationCostReporter } from "./generationCostQueue";
import { createEmptyCampaignLedger, type GameSession } from "./types";

const session: GameSession = {
  id: "s", title: "Test", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
  worldPrompt: "World", characterPrompt: "Character", difficulty: "normal", chapters: [], activeMessages: [],
  characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
  pendingCompression: null, turnCount: 0, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
};

function measurement(model = "gemini-helium") {
  return measuredGenerationCost("speech-audio", model, {
    inputTokens: 10, outputTokens: 20, thinkingTokens: 0, totalTokens: 30,
  });
}

describe("generation cost queue", () => {
  beforeEach(() => clearQueuedGenerationCosts());

  it("writes immediately when the campaign update succeeds", () => {
    const update = vi.fn((transform: (current: GameSession) => GameSession | null, _options?: { touchUpdatedAt?: boolean }) => {
      void _options;
      return transform(session);
    });
    sessionGenerationCostReporter("s", update, 3)(measurement());
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][1]).toEqual({ touchUpdatedAt: false });
    expect(queuedGenerationCostSessionIds()).toEqual([]);
  });

  it("retains costs blocked by sync and flushes them once with the original report time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    const blocked = vi.fn(() => null);
    sessionGenerationCostReporter("s", blocked, 3)(measurement());
    expect(queuedGenerationCostSessionIds()).toEqual(["s"]);

    const update = vi.fn((transform: (current: GameSession) => GameSession | null) => transform(session));
    flushQueuedGenerationCosts("s", update);
    const written = update.mock.calls[0][0](session);
    expect(written?.generationCosts).toHaveLength(1);
    expect(written?.generationCosts?.[0]).toMatchObject({
      turnNumber: 3, inputTokens: 10, outputTokens: 20, createdAt: "2026-12-20T12:00:00.000Z",
    });
    expect(queuedGenerationCostSessionIds()).toEqual([]);
    vi.useRealTimers();
  });

  it("inserts a delayed cost before newer entries that were written first", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    sessionGenerationCostReporter("s", () => null, 2)(measurement());
    vi.setSystemTime(new Date("2026-12-20T12:01:00Z"));
    const current = {
      ...session,
      generationCosts: [{
        id: "newer", kind: "narration" as const, model: "gemini-helium", turnNumber: 3,
        inputTokens: 1, outputTokens: 1, thinkingTokens: 0, totalTokens: 2,
        costBasis: "unmetered" as const, createdAt: "2026-12-20T12:00:30.000Z",
      }],
    };
    let written: GameSession | null = null;
    flushQueuedGenerationCosts("s", (transform) => {
      written = transform(current);
      return written;
    });
    expect((written as GameSession | null)?.generationCosts?.map(({ turnNumber }) => turnNumber)).toEqual([2, 3]);
    vi.useRealTimers();
  });

  it("keeps queued costs when flushing is still blocked and clears them for missing campaigns", () => {
    sessionGenerationCostReporter("s", () => null)(measurement());
    flushQueuedGenerationCosts("s", () => null);
    expect(queuedGenerationCostSessionIds()).toEqual(["s"]);
    flushQueuedGenerationCosts("s", () => null, false);
    expect(queuedGenerationCostSessionIds()).toEqual([]);
  });
});
