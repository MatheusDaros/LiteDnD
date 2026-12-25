// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { buildFeedbackReport } from "./feedbackReport";
import { clearErrorLog, installErrorLog, recentErrors, recordError } from "./errorLog";
import { benchmarkSession } from "../../scripts/model-eval/fixtures";

describe("errorLog", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("records and reads bounded entries", () => {
    recordError("something broke", "test");
    const entries = recentErrors();
    expect(entries).toHaveLength(1);
    expect(entries[0].message).toBe("something broke");
    expect(entries[0].source).toBe("test");
  });

  it("caps the ring buffer", () => {
    for (let index = 0; index < 60; index += 1) recordError(`error ${index}`);
    expect(recentErrors(100).length).toBeLessThanOrEqual(50);
    expect(recentErrors(1)[0].message).toBe("error 59");
  });

  it("captures console.error after install without throwing", () => {
    installErrorLog();
    console.error("captured failure");
    expect(recentErrors().some((entry) => entry.message.includes("captured failure"))).toBe(true);
  });

  it("survives corrupted storage", () => {
    localStorage.setItem("litednd:errorLog", "{not json");
    expect(recentErrors()).toEqual([]);
  });
});

describe("buildFeedbackReport", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("includes feedback, environment, and session metadata", () => {
    const session = benchmarkSession("small");
    const report = buildFeedbackReport({ feedback: "the dice rolled twice", session, includeTranscript: false, userAgent: "test-browser" });
    expect(report).toContain("the dice rolled twice");
    expect(report).toContain("test-browser");
    expect(report).toContain(session.title);
    expect(report).toContain(`difficulty: ${session.difficulty}`);
    expect(report).not.toContain("Recent transcript excerpt");
  });

  it("includes transcript excerpts when requested", () => {
    const session = benchmarkSession("small");
    const report = buildFeedbackReport({ feedback: "x", session, includeTranscript: true, userAgent: "ua" });
    expect(report).toContain("Recent transcript excerpt");
  });

  it("includes recent generation costs when present", () => {
    const session = benchmarkSession("small");
    session.generationCosts = [{
      id: "c1", kind: "narration", model: "gemini-helium", turnNumber: 3,
      inputTokens: 1000, outputTokens: 200, thinkingTokens: 0, totalTokens: 1200,
      costUsd: 0.0123, costBasis: "token-usage", detail: "test", createdAt: new Date().toISOString(),
    }];
    const report = buildFeedbackReport({ feedback: "x", session, includeTranscript: false, userAgent: "ua" });
    expect(report).toContain("| 3 | narration | gemini-helium | 1000/200 | $0.0123 |");
  });

  it("handles the no-session menu case", () => {
    const report = buildFeedbackReport({ feedback: "menu feedback", session: null, includeTranscript: true, userAgent: "ua" });
    expect(report).toContain("no active campaign");
    expect(report).not.toContain("Recent generations");
  });

  it("exports the voiced prose line for player messages, not the raw input", () => {
    const session = benchmarkSession("small");
    session.activeMessages = [{ id: "m1", role: "player", turnNumber: 2, rawText: "hit him", prose: "I swing my fist at the guard.", createdAt: new Date().toISOString() }];
    const report = buildFeedbackReport({ feedback: "x", session, includeTranscript: true, userAgent: "ua" });
    expect(report).toContain("I swing my fist at the guard.");
    expect(report).not.toContain("hit him");
  });

  it("never attributes the voiced player line to the GM in silent dialogue beats", () => {
    const session = benchmarkSession("small");
    session.activeMessages = [
      { id: "p1", role: "player", turnNumber: 2, rawText: "hi", prose: "I say hello.", dialogue: true, createdAt: new Date().toISOString() },
      { id: "g1", role: "gm", turnNumber: 2, rawText: "YOU: I say hello.\n", prose: "", dialogue: true, createdAt: new Date().toISOString() },
    ];
    const report = buildFeedbackReport({ feedback: "x", session, includeTranscript: true, userAgent: "ua" });
    const gmLine = report.split("\n").find((line) => line.startsWith("**gm**"));
    expect(gmLine).toBeDefined();
    expect(gmLine).not.toContain("I say hello");
    expect(gmLine).toContain("no NPC speech");
  });

  it("trims long transcript text", () => {
    const session = benchmarkSession("small");
    session.activeMessages = [{ id: "m1", role: "gm", turnNumber: 1, rawText: "x".repeat(600), prose: "y".repeat(600), createdAt: new Date().toISOString() }];
    const report = buildFeedbackReport({ feedback: "x", session, includeTranscript: true, userAgent: "ua" });
    expect(report.length).toBeLessThan(3000);
    expect(report).toContain("…");
  });
});
