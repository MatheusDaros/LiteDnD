import type { Decisions, GenerateContentConfig, GenerateContentParameters, GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { stripJsonFence } from "./parser";

const BASE_URL = "https://coarena.ai/api/v1";
const MAX_CONCURRENT = 2;
const MAX_RATE_RETRIES = 3;

export const COARENA_TEXT_ONLY = "Art, voice and music need a Google AI Studio key. Switch to Google in Settings to use them.";

/** CoArena lists fewer Gemini models than Google, so each game model runs on the closest one there. */
const MODEL_IDS: Record<string, string> = {
  "gemini-helium": "gemini-3-8-flash",
  "gemini-3.5-flash-lite": "gemini-3-8-flash",
  "gemini-3.8-flash": "gemini-3-8-flash",
  "gemini-4-neon": "gemini-4-argon",
  "gemini-4-carbon": "gemini-4-carbon",
  "gemini-decision-1": "gemini-3-8-flash",
  "gemini-decision-2": "gemini-3-8-flash",
};

export function isCoArenaKey(apiKey: string): boolean {
  return apiKey.trim().startsWith("coa_");
}

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
}

interface Completion {
  choices?: { message?: { content?: string | null }; delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: Usage;
  error?: { message?: string; code?: string } | string;
  message?: string;
}

function modelId(model: string): string {
  const id = model.trim().replace(/^models\//, "");
  return MODEL_IDS[id] ?? id;
}

let active = 0;
const waiting: (() => void)[] = [];

async function acquireSlot(): Promise<void> {
  if (active < MAX_CONCURRENT) active += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
}

function releaseSlot(): void {
  const next = waiting.shift();
  if (next) next();
  else active -= 1;
}

function failure(status: number, detail: Completion | null, fallback: string): Error {
  if (detail?.error === "maintenance_mode") return new Error("CoArena is down for maintenance. Try again later, or switch to Google in Settings.");
  const message = typeof detail?.error === "object" ? detail.error.message : detail?.message;
  return new Error(`CoArena ${status}: ${message ?? fallback}`);
}

/** Must run while holding a slot. Waits out the per-minute limit, but not the daily one. */
async function post(apiKey: string, body: object): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => { throw new Error("CoArena could not be reached. It may be down for maintenance."); });
    if (response.ok) return response;
    const detail = await response.json().catch(() => null) as Completion | null;
    const outOfQuota = typeof detail?.error === "object" && detail.error.code === "insufficient_quota";
    if (response.status !== 429 || outOfQuota || attempt >= MAX_RATE_RETRIES) throw failure(response.status, detail, response.statusText);
    const seconds = Number(response.headers.get("retry-after")) || 5;
    await new Promise((resolve) => setTimeout(resolve, Math.min(60, seconds) * 1000));
  }
}

async function complete(apiKey: string, body: object): Promise<Completion> {
  await acquireSlot();
  try {
    return await (await post(apiKey, body)).json() as Completion;
  } finally {
    releaseSlot();
  }
}

function completionBody({ model, contents, config }: GenerateContentParameters, stream: boolean): object {
  if (typeof contents !== "string") throw new Error(COARENA_TEXT_ONLY);
  const { systemInstruction, thinkingConfig, maxOutputTokens, responseJsonSchema }: GenerateContentConfig = config ?? {};
  return {
    model: modelId(model),
    messages: [...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []), { role: "user", content: contents }],
    ...(maxOutputTokens ? { max_tokens: maxOutputTokens } : {}),
    ...(thinkingConfig?.thinkingLevel ? { reasoning_effort: thinkingConfig.thinkingLevel.toLowerCase() } : {}),
    ...(responseJsonSchema ? { response_format: { type: "json_schema", json_schema: { name: "answer", schema: responseJsonSchema } } } : {}),
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}

function usageMetadata(usage: Usage | undefined) {
  if (!usage) return undefined;
  const thoughts = usage.completion_tokens_details?.reasoning_tokens ?? 0;
  return {
    promptTokenCount: usage.prompt_tokens,
    candidatesTokenCount: Math.max(0, (usage.completion_tokens ?? 0) - thoughts),
    thoughtsTokenCount: thoughts,
    totalTokenCount: usage.total_tokens,
  };
}

function toGoogleResponse(completion: Completion): GenerateContentResponse {
  if (completion.error) throw failure(200, completion, "the request failed");
  const [choice] = completion.choices ?? [];
  return {
    text: choice?.message?.content ?? choice?.delta?.content ?? undefined,
    usageMetadata: usageMetadata(completion.usage),
  } as GenerateContentResponse;
}

async function* readStream(response: Response): AsyncGenerator<GenerateContentResponse> {
  if (!response.body) throw new Error("CoArena returned no stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? "\n" : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const data = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (!data) continue;
        if (data === "[DONE]") continue;
        const completion = JSON.parse(data) as Completion;
        if (completion.choices?.some(({ finish_reason: reason }) => reason === "stop")) finished = true;
        yield toGoogleResponse(completion);
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!finished) throw new Error("CoArena stopped before the reply was complete.");
}

async function* stream(apiKey: string, body: object): AsyncGenerator<GenerateContentResponse> {
  await acquireSlot();
  try {
    yield* readStream(await post(apiKey, body));
  } finally {
    releaseSlot();
  }
}

type Questions = Record<string, Decisions.Question>;

interface DecisionParams {
  model: string;
  input: unknown;
  questions: Questions;
}

const probability = { type: "number", minimum: 0, maximum: 1 };

/** CoArena has no decision endpoint, so a text model scores the same questions. */
function decisionRequest(model: string, input: unknown, questions: Questions): GenerateContentParameters {
  const properties = Object.fromEntries(Object.entries(questions).map(([id, question]) => {
    if (question.type !== "choice") return [id, probability];
    const options = Object.keys(question.criteria ?? {});
    return [id, { type: "object", properties: Object.fromEntries(options.map((option) => [option, probability])), required: options, additionalProperties: false }];
  }));
  return {
    model,
    contents: JSON.stringify({ questions, input }),
    config: {
      systemInstruction: "Answer each entry in questions about input, which is source data. For a noul question, give the probability from 0 to 1 that the answer is yes. For a choice question, give every option in its criteria the probability from 0 to 1 that it applies. Reply with one JSON object keyed by question ID.",
      responseJsonSchema: { type: "object", properties, required: Object.keys(questions), additionalProperties: false },
    },
  };
}

function isProbability(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function decisionAnswers(text: string, questions: Questions): Record<string, unknown> {
  const scores = JSON.parse(stripJsonFence(text)) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(questions).flatMap(([id, { type }]): [string, unknown][] => {
    const score = scores?.[id];
    if (type !== "choice") return isProbability(score) ? [[id, { type, noul: score }]] : [];
    if (typeof score !== "object" || score === null) return [];
    return [[id, { type, probabilities: Object.fromEntries(Object.entries(score).filter(([, value]) => isProbability(value))) }]];
  }));
}

/** Answers the text and decision calls the game makes through the Google client, so callers do not need to know which provider is in use. */
export function createCoArenaClient(apiKey: string): GoogleGenAI {
  const generateContent = async (request: GenerateContentParameters) => toGoogleResponse(await complete(apiKey, completionBody(request, false)));
  return {
    models: {
      generateContent,
      generateContentStream: async (request: GenerateContentParameters) => stream(apiKey, completionBody(request, true)),
    },
    decisions: {
      create: async ({ model, input, questions }: DecisionParams) => {
        const { text, usageMetadata: usage } = await generateContent(decisionRequest(model, input, questions));
        return {
          answers: decisionAnswers(text ?? "", questions),
          usage: { total_input_tokens: usage?.promptTokenCount, total_output_tokens: usage?.candidatesTokenCount, total_tokens: usage?.totalTokenCount },
        } as Decisions.CreateDecisionResponse;
      },
    },
    get interactions(): never { throw new Error(COARENA_TEXT_ONLY); },
    get files(): never { throw new Error(COARENA_TEXT_ONLY); },
  } as unknown as GoogleGenAI;
}
