import type { Decisions, GenerateContentParameters, GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { stripJsonFence } from "./parser";

const TEXT_ONLY = "The local development model only handles text.";

/** Development only: an OpenAI-compatible server that stands in for Google. Always empty in production builds. */
export const LOCAL_LLM_URL = process.env.NODE_ENV === "production" ? "" : (process.env.NEXT_PUBLIC_LOCAL_LLM_URL ?? "").trim().replace(/\/$/, "");

interface Completion {
  choices?: { message?: { content?: string | null }; delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string };
}

function completionBody({ contents, config }: GenerateContentParameters, stream: boolean): object {
  if (typeof contents !== "string") throw new Error(TEXT_ONLY);
  const { systemInstruction, maxOutputTokens, responseJsonSchema } = config ?? {};
  return {
    model: "local",
    messages: [...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []), { role: "user", content: contents }],
    ...(maxOutputTokens ? { max_tokens: maxOutputTokens } : {}),
    ...(responseJsonSchema ? { response_format: { type: "json_schema", json_schema: { name: "answer", schema: responseJsonSchema } } } : {}),
    ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
  };
}

async function post(url: string, body: object): Promise<Response> {
  const response = await fetch(`${url}/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (response.ok) return response;
  const detail = await response.json().catch(() => null) as Completion | null;
  throw new Error(`Local model ${response.status}: ${detail?.error?.message ?? response.statusText}`);
}

function toGoogleResponse(completion: Completion): GenerateContentResponse {
  if (completion.error) throw new Error(`Local model: ${completion.error.message ?? "the request failed"}`);
  const [choice] = completion.choices ?? [];
  const { usage } = completion;
  return {
    text: choice?.message?.content ?? choice?.delta?.content ?? undefined,
    usageMetadata: usage && { promptTokenCount: usage.prompt_tokens, candidatesTokenCount: usage.completion_tokens, totalTokenCount: usage.total_tokens },
  } as GenerateContentResponse;
}

async function* readStream(response: Response): AsyncGenerator<GenerateContentResponse> {
  if (!response.body) throw new Error("The local model returned no stream.");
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
        if (!data || data === "[DONE]") continue;
        const completion = JSON.parse(data) as Completion;
        if (completion.choices?.some(({ finish_reason: reason }) => reason === "stop")) finished = true;
        yield toGoogleResponse(completion);
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!finished) throw new Error("The local model stopped before the reply was complete.");
}

type Questions = Record<string, Decisions.Question>;

const probability = { type: "number", minimum: 0, maximum: 1 };

/** The local server has no decision endpoint, so the text model scores the same questions. */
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

export function createLocalClient(url: string): GoogleGenAI {
  const generateContent = async (request: GenerateContentParameters) => toGoogleResponse(await (await post(url, completionBody(request, false))).json() as Completion);
  return {
    models: {
      generateContent,
      generateContentStream: async (request: GenerateContentParameters) => readStream(await post(url, completionBody(request, true))),
    },
    decisions: {
      create: async ({ model, input, questions }: { model: string; input: unknown; questions: Questions }) => {
        const { text, usageMetadata: usage } = await generateContent(decisionRequest(model, input, questions));
        return {
          answers: decisionAnswers(text ?? "", questions),
          usage: { total_input_tokens: usage?.promptTokenCount, total_output_tokens: usage?.candidatesTokenCount, total_tokens: usage?.totalTokenCount },
        } as Decisions.CreateDecisionResponse;
      },
    },
    get interactions(): never { throw new Error(TEXT_ONLY); },
    get files(): never { throw new Error(TEXT_ONLY); },
  } as unknown as GoogleGenAI;
}
