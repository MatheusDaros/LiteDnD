import type { GameSession, GenerationCostEntry, GenerationCostKind, ModelConfig, UiConfig } from "./types";

export interface GenerationTokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  inputTokensByModality?: Record<string, number>;
  outputTokensByModality?: Record<string, number>;
  audioSeconds?: number;
}

export interface GenerationCostMeasurement {
  kind: GenerationCostKind;
  model: string;
  usage: GenerationTokenUsage;
  costUsd?: number;
  costBasis: GenerationCostEntry["costBasis"];
  detail?: string;
}

export type GenerationCostDraft = Omit<GenerationCostEntry, "id" | "createdAt">;
export type GenerationCostReporter = (measurement: GenerationCostMeasurement) => void;

export const generationCostLogLimit = 300;

const textPrices: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.30, output: 2.50 },
  "gemini-helium": { input: 1.50, output: 7.50 },
  "gemini-4-neon": { input: 3.00, output: 15.00 },
  "gemini-4-carbon": { input: 4.00, output: 20.00 },
};

const imagePrices: Record<string, { input: number; outputText: number; outputImage: number }> = {
  "gemini-nano-banana-3": { input: 1.50, outputText: 7.50, outputImage: 30 },
  "gemini-3.1-flash-image": { input: 0.50, outputText: 3.00, outputImage: 60 },
  "gemini-3.1-flash-lite-image": { input: 0.25, outputText: 1.50, outputImage: 30 },
  "gemini-3-pro-image": { input: 2.00, outputText: 12.00, outputImage: 120 },
};

const ttsOutputPrices: Record<string, { input: number; outputAudio2026: number }> = {
  "gemini-3.8-flash-tts": { input: 0.50, outputAudio2026: 9.00 },
  "gemini-3.8-flash-lite-tts": { input: 0.50, outputAudio2026: 6.00 },
};

const transcribePrice = { inputAudio: 1.25, outputText: 7.50 };
const decisionInputPrice = 0.10;

const musicRequestPrices: Record<string, number> = {
  "lyria-4": 0.10,
  "lyria-3.5": 0.08,
  "lyria-3-clip-preview": 0.04,
};

export function canonicalModel(model: string): string {
  return model.trim().replace(/^models\//, "");
}

export function zeroGenerationUsage(): GenerationTokenUsage {
  return { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 };
}

export function generationUsageFromMetadata(usage: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  responseTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
} | undefined): GenerationTokenUsage {
  return {
    inputTokens: usage?.promptTokenCount ?? 0,
    outputTokens: usage?.candidatesTokenCount ?? usage?.responseTokenCount ?? 0,
    thinkingTokens: usage?.thoughtsTokenCount ?? 0,
    totalTokens: usage?.totalTokenCount ?? 0,
  };
}

function modalityBreakdown(entries: readonly { modality?: string; tokens?: number }[] | undefined): Record<string, number> | undefined {
  if (!entries?.length) return undefined;
  const result: Record<string, number> = {};
  for (const entry of entries) {
    if (!entry.modality || typeof entry.tokens !== "number") continue;
    result[entry.modality] = (result[entry.modality] ?? 0) + entry.tokens;
  }
  return Object.keys(result).length ? result : undefined;
}

export function generationUsageFromInteraction(usage: {
  total_input_tokens?: number;
  total_output_tokens?: number;
  total_thought_tokens?: number;
  total_tokens?: number;
  total_audio_seconds?: number;
  input_tokens_by_modality?: readonly { modality?: string; tokens?: number }[];
  output_tokens_by_modality?: readonly { modality?: string; tokens?: number }[];
} | undefined): GenerationTokenUsage {
  return {
    inputTokens: usage?.total_input_tokens ?? 0,
    outputTokens: usage?.total_output_tokens ?? 0,
    thinkingTokens: usage?.total_thought_tokens ?? 0,
    totalTokens: usage?.total_tokens ?? 0,
    inputTokensByModality: modalityBreakdown(usage?.input_tokens_by_modality),
    outputTokensByModality: modalityBreakdown(usage?.output_tokens_by_modality),
    ...(usage?.total_audio_seconds ? { audioSeconds: usage.total_audio_seconds } : {}),
  };
}

function perMillion(tokens: number, price: number): number {
  return tokens * price / 1_000_000;
}

function ttsOutputPrice(model: string, at = new Date()): number {
  const price = ttsOutputPrices[model];
  if (!price) return 0;
  return at <= new Date("2026-12-31T23:59:59Z") ? price.outputAudio2026 : price.outputAudio2026 * 2;
}

export function calculateGenerationCostUsd(modelInput: string, usage: GenerationTokenUsage): number | undefined {
  const model = canonicalModel(modelInput);
  if (model.startsWith("gemini-decision-")) return perMillion(usage.inputTokens, decisionInputPrice);
  const text = textPrices[model];
  if (text) return perMillion(usage.inputTokens, text.input) + perMillion(usage.outputTokens + usage.thinkingTokens, text.output);
  const image = imagePrices[model];
  if (image) {
    const imageOutput = usage.outputTokensByModality?.image ?? usage.outputTokens;
    const textOutput = Math.max(0, usage.outputTokens - imageOutput);
    return perMillion(usage.inputTokens, image.input)
      + perMillion(textOutput + usage.thinkingTokens, image.outputText)
      + perMillion(imageOutput, image.outputImage);
  }
  if (ttsOutputPrices[model]) {
    return perMillion(usage.inputTokens, ttsOutputPrices[model].input)
      + perMillion(usage.outputTokens + usage.thinkingTokens, ttsOutputPrice(model));
  }
  if (model === "gemini-transcribe-1") {
    return perMillion(usage.inputTokens, transcribePrice.inputAudio) + perMillion(usage.outputTokens, transcribePrice.outputText);
  }
  return undefined;
}

export function fixedGenerationCostUsd(modelInput: string): number | undefined {
  return musicRequestPrices[canonicalModel(modelInput)];
}

export function measuredGenerationCost(kind: GenerationCostKind, model: string, usage: GenerationTokenUsage, detail?: string): GenerationCostMeasurement {
  const metered = usage.inputTokens > 0 || usage.outputTokens > 0 || usage.thinkingTokens > 0;
  const costUsd = metered ? calculateGenerationCostUsd(model, usage) : undefined;
  return {
    kind, model: canonicalModel(model), usage, costUsd,
    costBasis: !metered ? "unmetered" : costUsd === undefined ? "unpriced" : "token-usage",
    ...(detail ? { detail } : {}),
  };
}

export function fixedGenerationCost(kind: GenerationCostKind, model: string, detail?: string): GenerationCostMeasurement {
  const costUsd = fixedGenerationCostUsd(model);
  return {
    kind, model: canonicalModel(model), usage: zeroGenerationUsage(), costUsd,
    costBasis: costUsd === undefined ? "unpriced" : "fixed-rate",
    ...(detail ? { detail } : {}),
  };
}


export function generationCostDraft(measurement: GenerationCostMeasurement, turnNumber?: number): GenerationCostDraft {
  return {
    kind: measurement.kind,
    model: measurement.model,
    inputTokens: measurement.usage.inputTokens,
    outputTokens: measurement.usage.outputTokens,
    thinkingTokens: measurement.usage.thinkingTokens,
    totalTokens: measurement.usage.totalTokens,
    costUsd: measurement.costUsd,
    costBasis: measurement.costBasis,
    ...(measurement.detail ? { detail: measurement.detail } : {}),
    ...(turnNumber !== undefined ? { turnNumber } : {}),
  };
}

export function appendGenerationCost(session: GameSession, draft: GenerationCostDraft, createdAt = new Date().toISOString()): GameSession {
  const entry: GenerationCostEntry = {
    ...draft,
    id: crypto.randomUUID(),
    createdAt,
  };
  const entries = [...(session.generationCosts ?? [])];
  const index = entries.findIndex(({ createdAt: existing }) => existing > createdAt);
  entries.splice(index === -1 ? entries.length : index, 0, entry);
  return {
    ...session,
    generationCosts: entries.slice(-generationCostLogLimit),
  };
}

export function generationCostTotal(entries: readonly GenerationCostEntry[]): number {
  return entries.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0);
}

export function generationCostTokenCount(entry: Pick<GenerationCostEntry, "inputTokens" | "outputTokens" | "thinkingTokens" | "totalTokens">): number {
  return Math.max(entry.inputTokens + entry.outputTokens + entry.thinkingTokens, entry.totalTokens);
}

export function generationCostUnknownCount(entries: readonly Pick<GenerationCostEntry, "costUsd">[]): number {
  return entries.filter((entry) => entry.costUsd === undefined).length;
}

export function formatGenerationCost(value: number | undefined): string {
  if (value === undefined) return "unpriced";
  if (value === 0) return "$0";
  if (value < 0.00001) return "<$0.00001";
  const precision = value < 0.01 ? 5 : value < 1 ? 3 : 2;
  const trimmed = value.toFixed(precision).replace(/0+$/, "").replace(/\.$/, "");
  return "$" + (/\.\d$/.test(trimmed) ? trimmed + "0" : trimmed);
}

export function formatTokenCount(value: number): string {
  return new Intl.NumberFormat("en", { notation: value >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

export type PresetCostEstimate = {
  label: string;
  lowerUsd: number;
  upperUsd: number;
};

export function estimatePresetTurnCost(models: PresetModelConfigForEstimate, ui: PresetUiConfigForEstimate): PresetCostEstimate {
  const narration = models.narrationModel === "gemini-4-carbon" || models.narrationModel === "gemini-4-neon"
    ? 0.036
    : models.narrationModel === "gemini-helium"
      ? 0.015
      : 0.004;
  const extraction = models.mechanicsModel === "gemini-3.5-flash-lite" ? 0.002 : models.mechanicsModel === "gemini-helium" ? 0.012 : 0.036;
  const recallAndDecisions = 0.001;
  const text = narration + extraction + recallAndDecisions;
  let upper = text;
  if (ui.autoSceneImages) {
    upper += models.imageModel === "gemini-3-pro-image" ? 0.136 : models.imageModel === "gemini-3.1-flash-image" ? 0.068 : 0.035;
  }
  if (ui.autoNarrationSpeech) upper += models.ttsModel === "gemini-3.8-flash-lite-tts" ? 0.010 : 0.014;
  return {
    lowerUsd: text,
    upperUsd: upper,
    label: text === upper ? `~${formatGenerationCost(text)}/turn` : `~${formatGenerationCost(text)}–${formatGenerationCost(upper)}/turn`,
  };
}

type PresetModelConfigForEstimate = Pick<ModelConfig, "narrationModel" | "mechanicsModel" | "imageModel" | "ttsModel">;
type PresetUiConfigForEstimate = Pick<UiConfig, "autoSceneImages" | "autoNarrationSpeech">;
