import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export type EvalThinking = "MINIMAL" | "LOW" | "MEDIUM" | "HIGH" | "XHIGH";

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface TimedUsage {
  usage: TokenUsage;
  latencyMs: number;
  costUsd: number;
}

const prices: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.30, output: 2.50 },
  "gemini-helium": { input: 1.50, output: 7.50 },
  "gemini-4-neon": { input: 3.00, output: 15.00 },
  "gemini-4-carbon": { input: 4.00, output: 20.00 },
};

const decisionPricePerMillionInput = 0.10;

export function canonicalModel(model: string): string {
  return model.trim().replace(/^models\//, "");
}

export function normalizeThinking(model: string, thinking: EvalThinking): EvalThinking {
  const id = canonicalModel(model);
  if (thinking === "MINIMAL" && id.startsWith("gemini-4-")) return "LOW";
  return thinking;
}

function thinkingConfig(model: string, thinking: EvalThinking) {
  return { thinkingConfig: { thinkingLevel: ThinkingLevel[normalizeThinking(model, thinking)] } };
}

function usageFromGenerate(usage: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; totalTokenCount?: number } | undefined): TokenUsage {
  return {
    inputTokens: usage?.promptTokenCount ?? 0,
    outputTokens: usage?.candidatesTokenCount ?? 0,
    thinkingTokens: usage?.thoughtsTokenCount ?? 0,
    totalTokens: usage?.totalTokenCount ?? 0,
  };
}

export function generationCostUsd(model: string, usage: TokenUsage): number {
  const price = prices[canonicalModel(model)] ?? prices["gemini-helium"];
  return (usage.inputTokens * price.input + (usage.outputTokens + usage.thinkingTokens) * price.output) / 1_000_000;
}

export function decisionCostUsd(inputTokens: number): number {
  return inputTokens * decisionPricePerMillionInput / 1_000_000;
}

function client(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({ apiKey });
}

async function retrying<T>(label: string, run: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      last = error;
      const message = error instanceof Error ? error.message : String(error);
      const retriable = /429|rate|resource_exhausted|503|500|temporar|timeout/i.test(message);
      if (!retriable || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(`${label} failed: ${String(last)}`);
}

export async function generateJsonWithMeter({ apiKey, model, thinking, contents, schema }: {
  apiKey: string;
  model: string;
  thinking: EvalThinking;
  contents: string;
  schema: object;
}): Promise<TimedUsage & { value: unknown; rawText: string }> {
  const started = performance.now();
  const response = await retrying(`${model} json`, () => client(apiKey).models.generateContent({
    model: canonicalModel(model),
    contents,
    config: { responseMimeType: "application/json", responseJsonSchema: schema, ...thinkingConfig(model, thinking) },
  }));
  const latencyMs = performance.now() - started;
  const usage = usageFromGenerate(response.usageMetadata);
  const rawText = response.text ?? "";
  if (!rawText.trim()) throw new Error("Google AI returned no structured text.");
  return { value: JSON.parse(rawText), rawText, usage, latencyMs, costUsd: generationCostUsd(model, usage) };
}

export async function streamNarrationWithMeter({ apiKey, model, thinking, systemInstruction, prompt, onRawUpdate }: {
  apiKey: string;
  model: string;
  thinking: EvalThinking;
  systemInstruction: string;
  prompt: string;
  onRawUpdate?: (text: string) => void;
}): Promise<TimedUsage & { text: string; timeToFirstTokenMs: number }> {
  const started = performance.now();
  const stream = await retrying(`${model} narration stream-open`, () => client(apiKey).models.generateContentStream({
    model: canonicalModel(model),
    contents: prompt,
    config: { systemInstruction, ...thinkingConfig(model, thinking) },
  }));
  let text = "";
  let first: number | null = null;
  let usage: TokenUsage = { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 };
  for await (const response of stream) {
    if (first === null && response.text) first = performance.now() - started;
    text += response.text ?? "";
    if (response.text) onRawUpdate?.(text);
    if (response.usageMetadata) usage = usageFromGenerate(response.usageMetadata);
  }
  const latencyMs = performance.now() - started;
  if (!text.trim()) throw new Error("Google AI returned no narration.");
  return { text, timeToFirstTokenMs: first ?? latencyMs, usage, latencyMs, costUsd: generationCostUsd(model, usage) };
}

export async function decideWithMeter({ apiKey, model, input, instructions }: {
  apiKey: string;
  model: string;
  input: string;
  instructions: string;
}): Promise<TimedUsage & { probability: number; confidence: number }> {
  const started = performance.now();
  const response = await retrying(`${model} decision`, () => client(apiKey).decisions.create({
    api_version: "v1beta",
    model: canonicalModel(model),
    input,
    questions: {
      memory_needed: { type: "noul", instructions },
    },
  }));
  const latencyMs = performance.now() - started;
  const answer = response.answers?.memory_needed;
  const usageInput = response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0;
  const usage = { inputTokens: usageInput, outputTokens: 0, thinkingTokens: 0, totalTokens: usageInput };
  return {
    probability: answer?.type === "noul" ? answer.noul ?? 0 : 0,
    confidence: answer?.type === "noul" ? answer.confidence ?? 0 : 0,
    usage,
    latencyMs,
    costUsd: decisionCostUsd(usageInput),
  };
}


export async function decideManyWithMeter({ apiKey, model, input, questions }: {
  apiKey: string;
  model: string;
  input: string;
  questions: Record<string, string>;
}): Promise<TimedUsage & { answers: Record<string, { probability: number; confidence: number }> }> {
  const started = performance.now();
  const response = await retrying(`${model} decisions`, () => client(apiKey).decisions.create({
    api_version: "v1beta",
    model: canonicalModel(model),
    input,
    questions: Object.fromEntries(Object.entries(questions).map(([key, instructions]) => [key, { type: "noul" as const, instructions }])),
  }));
  const latencyMs = performance.now() - started;
  const usageInput = response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0;
  const usage = { inputTokens: usageInput, outputTokens: 0, thinkingTokens: 0, totalTokens: usageInput };
  const answers = Object.fromEntries(Object.entries(response.answers ?? {}).map(([key, answer]) => [
    key,
    {
      probability: answer?.type === "noul" ? answer.noul ?? 0 : 0,
      confidence: answer?.type === "noul" ? answer.confidence ?? 0 : 0,
    },
  ]));
  return { answers, usage, latencyMs, costUsd: decisionCostUsd(usageInput) };
}


export async function decideChoiceWithMeter({ apiKey, model, input, instructions, criteria }: {
  apiKey: string;
  model: string;
  input: string;
  instructions: string;
  criteria: Record<string, string>;
}): Promise<TimedUsage & { choice: string; confidence: number; probabilities: Record<string, number> }> {
  const started = performance.now();
  const response = await retrying(`${model} choice decision`, () => client(apiKey).decisions.create({
    api_version: "v1beta",
    model: canonicalModel(model),
    input,
    questions: {
      choice: { type: "choice" as const, instructions, criteria },
    },
  }));
  const latencyMs = performance.now() - started;
  const usageInput = response.usage?.total_input_tokens ?? response.usage?.total_tokens ?? 0;
  const usage = { inputTokens: usageInput, outputTokens: 0, thinkingTokens: 0, totalTokens: usageInput };
  const answer = response.answers?.choice;
  return {
    choice: answer?.type === "choice" ? answer.choice : "",
    confidence: answer?.type === "choice" ? answer.confidence : 0,
    probabilities: answer?.type === "choice" ? answer.probabilities ?? {} : {},
    usage,
    latencyMs,
    costUsd: decisionCostUsd(usageInput),
  };
}

export function usageCost(model: string, usage: TokenUsage): number {
  return generationCostUsd(model, usage);
}

export function addUsage(...usages: TokenUsage[]): TokenUsage {
  return usages.reduce((total, usage) => ({
    inputTokens: total.inputTokens + usage.inputTokens,
    outputTokens: total.outputTokens + usage.outputTokens,
    thinkingTokens: total.thinkingTokens + usage.thinkingTokens,
    totalTokens: total.totalTokens + usage.totalTokens,
  }), { inputTokens: 0, outputTokens: 0, thinkingTokens: 0, totalTokens: 0 });
}
