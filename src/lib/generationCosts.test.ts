import { describe, expect, it } from "vitest";
import {
  appendGenerationCost,
  calculateGenerationCostUsd,
  estimatePresetTurnCost,
  fixedGenerationCostUsd,
  formatGenerationCost,
  generationCostDraft,
  generationCostLogLimit,
  generationCostTokenCount,
  generationCostUnknownCount,
  generationUsageFromInteraction,
  generationUsageFromMetadata,
  measuredGenerationCost,
} from "./generationCosts";
import { CONFIGURATION_PRESETS, createEmptyCampaignLedger, type GameSession } from "./types";

const session: GameSession = {
  id: "s", title: "Test", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
  worldPrompt: "World", characterPrompt: "Character", difficulty: "normal", chapters: [], activeMessages: [],
  characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
  pendingCompression: null, turnCount: 0, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
};

describe("generation cost pricing", () => {
  it("uses response tokens as billable output and includes thinking tokens", () => {
    const usage = generationUsageFromMetadata({ promptTokenCount: 1_000, responseTokenCount: 100, thoughtsTokenCount: 50, totalTokenCount: 1_150 });
    expect(usage.outputTokens).toBe(100);
    expect(calculateGenerationCostUsd("gemini-helium", usage)).toBeCloseTo((1000 * 1.5 + 150 * 7.5) / 1_000_000, 10);
  });

  it("keeps decision calls input-priced with zero output charge", () => {
    const usage = generationUsageFromInteraction({ total_input_tokens: 20_000, total_output_tokens: 0, total_thought_tokens: 0, total_tokens: 20_000 });
    expect(calculateGenerationCostUsd("gemini-decision-2", usage)).toBeCloseTo(0.002, 10);
  });

  it("separates image output tokens from text output when pricing image generation", () => {
    const usage = generationUsageFromInteraction({
      total_input_tokens: 2_000,
      total_output_tokens: 1_140,
      total_thought_tokens: 20,
      total_tokens: 3_160,
      output_tokens_by_modality: [{ modality: "image", tokens: 1_120 }, { modality: "text", tokens: 20 }],
    });
    expect(calculateGenerationCostUsd("gemini-nano-banana-3", usage)).toBeCloseTo((2000 * 1.5 + 40 * 7.5 + 1120 * 30) / 1_000_000, 10);
  });

  it("treats a total-only token count as unmetered instead of a false zero price", () => {
    const measurement = measuredGenerationCost("narration", "gemini-helium", {
      inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 900,
    });
    expect(measurement.costBasis).toBe("unmetered");
    expect(measurement.costUsd).toBeUndefined();
  });

  it("uses fixed published request prices for music and leaves unknown custom models unpriced", () => {
    expect(fixedGenerationCostUsd("lyria-4")).toBe(0.10);
    expect(calculateGenerationCostUsd("custom-model", generationUsageFromMetadata({ promptTokenCount: 10 }))).toBeUndefined();
    expect(measuredGenerationCost("other", "custom-model", generationUsageFromMetadata({ promptTokenCount: 10 })).costBasis).toBe("unpriced");
  });
});

describe("generation cost entries", () => {
  it("flattens measured usage into a stored draft with its turn number", () => {
    const measurement = measuredGenerationCost("narration", "models/gemini-helium", generationUsageFromMetadata({
      promptTokenCount: 10, responseTokenCount: 2, thoughtsTokenCount: 1, totalTokenCount: 13,
    }), "opening");
    expect(generationCostDraft(measurement, 4)).toMatchObject({
      kind: "narration", model: "gemini-helium", inputTokens: 10, outputTokens: 2, thinkingTokens: 1,
      totalTokens: 13, turnNumber: 4, detail: "opening", costBasis: "token-usage",
    });
  });

  it("appends entries newest-last and caps the local log at the newest entries", () => {
    let next = session;
    for (let index = 0; index < generationCostLogLimit + 5; index += 1) {
      next = appendGenerationCost(next, {
        kind: "gm-chat", model: "gemini-helium", inputTokens: index, outputTokens: 0, thinkingTokens: 0,
        totalTokens: index, costUsd: 0, costBasis: "token-usage",
      });
    }
    expect(next.generationCosts).toHaveLength(generationCostLogLimit);
    expect(next.generationCosts?.[0].inputTokens).toBe(5);
    expect(next.generationCosts?.at(-1)?.inputTokens).toBe(generationCostLogLimit + 4);
  });

  it("counts entries whose cost is unknown instead of treating them as zero", () => {
    expect(generationCostUnknownCount([{ costUsd: 0.1 }, { costUsd: undefined }, { costUsd: undefined }])).toBe(2);
  });

  it("uses aggregate token totals when the API omits the input/output breakdown", () => {
    expect(generationCostTokenCount({ inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 900 })).toBe(900);
    expect(generationCostTokenCount({ inputTokens: 100, outputTokens: 20, thinkingTokens: 5, totalTokens: 125 })).toBe(125);
    expect(generationCostTokenCount({ inputTokens: 100, outputTokens: 20, thinkingTokens: 5, totalTokens: 0 })).toBe(125);
  });

  it("formats small costs without hiding them behind two-decimal rounding", () => {
    expect(formatGenerationCost(0.000004)).toBe("<$0.00001");
    expect(formatGenerationCost(0.00087)).toBe("$0.00087");
    expect(formatGenerationCost(0.017)).toBe("$0.017");
    expect(formatGenerationCost(0.1)).toBe("$0.10");
    expect(formatGenerationCost(1)).toBe("$1");
    expect(formatGenerationCost(undefined)).toBe("unpriced");
  });
});

describe("preset turn estimates", () => {
  it("orders cheapest, standard, and quality estimates without collapsing media-enabled ranges", () => {
    const estimates = Object.fromEntries(CONFIGURATION_PRESETS.map((preset) => [preset.id, estimatePresetTurnCost(preset.models, preset.ui)]));
    expect(estimates.cheapest.lowerUsd).toBeLessThan(estimates.standard.lowerUsd);
    expect(estimates.standard.lowerUsd).toBeLessThan(estimates.quality.lowerUsd);
    expect(estimates.cheapest.upperUsd).toBe(estimates.cheapest.lowerUsd);
    expect(estimates.standard.upperUsd).toBeGreaterThan(estimates.standard.lowerUsd);
    expect(estimates.quality.upperUsd).toBeGreaterThan(estimates.standard.upperUsd);
    expect(estimates.cheapest.label).toBe("~$0.017/turn");
    expect(estimates.standard.label).toBe("~$0.028–$0.063/turn");
    expect(estimates.quality.label).toBe("~$0.049–$0.199/turn");
  });
});
