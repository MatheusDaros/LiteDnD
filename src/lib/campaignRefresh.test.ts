import { describe, expect, it } from "vitest";
import { mergeRefreshedCampaigns } from "./campaignRefresh";
import { createEmptyCampaignLedger, type GameSession } from "./types";

function campaign(id: string, title: string, updatedAt: string): GameSession {
  return {
    id,
    title,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt,
    worldPrompt: "A coastal city.",
    characterPrompt: "A courier.",
    difficulty: "normal",
    chapters: [],
    activeMessages: [],
    characterFacts: [],
    ledger: createEmptyCampaignLedger(),
    visualContinuityLedger: "",
    currentSceneLabel: "",
    pendingCompression: null,
    turnCount: 0,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function withCostEntry(session: GameSession): GameSession {
  return {
    ...session,
    generationCosts: [{
      id: "cost-1",
      kind: "speech-audio",
      model: "voice-model",
      inputTokens: 1,
      outputTokens: 1,
      thinkingTokens: 0,
      totalTokens: 2,
      costBasis: "unmetered",
      createdAt: "2026-12-01T00:01:00Z",
    }],
  };
}

describe("mergeRefreshedCampaigns", () => {
  it("keeps a campaign that changed in memory while storage was read", () => {
    const before = campaign("one", "Before", "2026-12-01T00:00:00Z");
    const narrated = { ...before, title: "After", turnCount: 1, updatedAt: "2026-12-01T00:01:00Z" };
    const baseline = new Map([[before.id, before]]);

    expect(mergeRefreshedCampaigns([before], [narrated], baseline)).toEqual([narrated]);
  });

  it("adopts stored remote updates for campaigns this tab did not change", () => {
    const before = campaign("one", "Before", "2026-12-01T00:00:00Z");
    const remote = { ...before, title: "Remote", updatedAt: "2026-12-01T00:02:00Z" };
    const baseline = new Map([[before.id, before]]);

    expect(mergeRefreshedCampaigns([remote], [before], baseline)).toEqual([remote]);
  });

  it("does not resurrect a campaign deleted locally during the read", () => {
    const before = campaign("one", "Before", "2026-12-01T00:00:00Z");
    const baseline = new Map([[before.id, before]]);

    expect(mergeRefreshedCampaigns([before], [], baseline)).toEqual([]);
  });

  it("keeps a campaign created locally during the read", () => {
    const created = campaign("new", "Created", "2026-12-01T00:01:00Z");

    expect(mergeRefreshedCampaigns([], [created], new Map())).toEqual([created]);
  });

  it("keeps cost-only local additions when storage holds the same revision", () => {
    const before = campaign("one", "Before", "2026-12-01T00:00:00Z");
    const withCost = withCostEntry(before);
    const baseline = new Map([[before.id, before]]);

    expect(mergeRefreshedCampaigns([before], [withCost], baseline)).toEqual([withCost]);
  });

  it("adopts a newer stored revision over a stale cost-only update", () => {
    const before = campaign("one", "Before", "2026-12-01T00:00:00Z");
    const withCost = withCostEntry(before);
    const remote = { ...before, title: "Remote turn", turnCount: 2, updatedAt: "2026-12-01T00:02:00Z" };
    const baseline = new Map([[before.id, before]]);

    expect(mergeRefreshedCampaigns([remote], [withCost], baseline)).toEqual([{ ...remote, generationCosts: withCost.generationCosts }]);
  });

  it("does not preserve a cost-only local object when its record is missing remotely", () => {
    const before = campaign("one", "Before", "2026-12-01T00:00:00Z");
    const withCost = withCostEntry(before);
    const baseline = new Map([[before.id, before]]);

    expect(mergeRefreshedCampaigns([], [withCost], baseline)).toEqual([]);
  });
});
