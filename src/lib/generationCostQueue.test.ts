import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { measuredGenerationCost } from "./generationCosts";
import { drainQueuedGenerationCosts, flushQueuedGenerationCosts, queuedGenerationCostSessionIds, sessionGenerationCostReporter } from "./generationCostQueue";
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
  const emptyQueue = () => queuedGenerationCostSessionIds().forEach((id) => drainQueuedGenerationCosts(id, session));
  beforeEach(emptyQueue);
  afterEach(() => { emptyQueue(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("batches three reports into one update in arrival order", () => {
    vi.useFakeTimers();
    const update = vi.fn((transform: (current: GameSession) => GameSession | null, _options?: { touchUpdatedAt?: boolean }) => {
      void _options;
      return transform(session);
    });
    const report = sessionGenerationCostReporter("s", update, 3);
    report(measurement("first"));
    vi.advanceTimersByTime(150);
    report(measurement("second"));
    report(measurement("third"));
    vi.advanceTimersByTime(249);
    expect(update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][1]).toEqual({ touchUpdatedAt: false });
    const saved = update.mock.results[0].value as GameSession | null;
    expect(saved?.generationCosts?.map(({ model }) => model)).toEqual(["first", "second", "third"]);
    expect(queuedGenerationCostSessionIds()).toEqual([]);
  });

  it("drains costs into a substantive commit and cancels the standalone write", () => {
    vi.useFakeTimers();
    const update = vi.fn();
    const report = sessionGenerationCostReporter("s", update, 3);
    report(measurement("first"));
    report(measurement("second"));
    const committed = drainQueuedGenerationCosts("s", { ...session, turnCount: 3 });
    expect(committed.turnCount).toBe(3);
    expect(committed.generationCosts?.map(({ model }) => model)).toEqual(["first", "second"]);
    expect(drainQueuedGenerationCosts("s", committed)).toBe(committed);
    vi.runAllTimers();
    expect(update).not.toHaveBeenCalled();
  });

  it("retains costs blocked by sync and flushes them once with the original report time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
    const blocked = vi.fn(() => null);
    sessionGenerationCostReporter("s", blocked, 3)(measurement());
    vi.advanceTimersByTime(250);
    expect(blocked).toHaveBeenCalledTimes(1);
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

  it("flushes each pending session on pagehide or when the document becomes hidden", () => {
    vi.useFakeTimers();
    const browser = new EventTarget();
    const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    vi.stubGlobal("window", browser);
    vi.stubGlobal("document", page);
    const add = vi.spyOn(browser, "addEventListener");
    const remove = vi.spyOn(browser, "removeEventListener");
    const update = vi.fn((transform: (current: GameSession) => GameSession | null) => transform(session));
    const other = vi.fn((transform: (current: GameSession) => GameSession | null) => transform({ ...session, id: "other" }));
    const report = sessionGenerationCostReporter("s", update);
    report(measurement("first"));
    report(measurement("second"));
    sessionGenerationCostReporter("other", other)(measurement());
    expect(add).toHaveBeenCalledTimes(1);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(update).not.toHaveBeenCalled();
    browser.dispatchEvent(new Event("pagehide"));
    expect(update).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    expect(queuedGenerationCostSessionIds()).toEqual([]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    report(measurement());
    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    expect(update).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
