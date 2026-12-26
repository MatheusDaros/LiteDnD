import type { Decisions, GenerateContentConfig, GenerateContentParameters, GenerateContentResponse, GoogleGenAI } from "@google/genai";

const BASE_URL = "https://openrouter.ai/api/v1";

export const OPENROUTER_TEXT_ONLY = "Art, voice and music need a Google AI Studio key. Switch to Google in Settings to use them.";

export function isOpenRouterKey(apiKey: string): boolean {
  return apiKey.trim().startsWith("sk-or-");
}

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
}

interface Annotation {
  type?: string;
  url_citation?: { url?: string; title?: string };
}

interface Completion {
  choices?: { message?: { content?: string | null; annotations?: Annotation[] }; delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: Usage;
  error?: { message?: string };
}

function modelId(model: string): string {
  const id = model.trim().replace(/^models\//, "");
  return id.includes("/") ? id : `google/${id}`;
}

async function post(apiKey: string, path: string, body: object): Promise<Response> {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json", "X-Title": "LiteDnD" },
    body: JSON.stringify(body),
  });
  if (response.ok) return response;
  const detail = await response.json().catch(() => null) as Completion | null;
  throw new Error(`OpenRouter ${response.status}: ${detail?.error?.message ?? response.statusText}`);
}

function completionBody({ model, contents, config }: GenerateContentParameters, stream: boolean): object {
  if (typeof contents !== "string") throw new Error(OPENROUTER_TEXT_ONLY);
  const { systemInstruction, thinkingConfig, maxOutputTokens, responseJsonSchema, tools }: GenerateContentConfig = config ?? {};
  return {
    model: modelId(model),
    messages: [...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []), { role: "user", content: contents }],
    ...(maxOutputTokens ? { max_tokens: maxOutputTokens } : {}),
    ...(thinkingConfig?.thinkingLevel ? { reasoning: { effort: thinkingConfig.thinkingLevel.toLowerCase(), exclude: true } } : {}),
    ...(responseJsonSchema ? { response_format: { type: "json_schema", json_schema: { name: "answer", schema: responseJsonSchema } } } : {}),
    ...(tools?.some((tool) => "googleSearch" in tool) ? { plugins: [{ id: "web" }] } : {}),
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
  if (completion.error) throw new Error(`OpenRouter: ${completion.error.message ?? "the request failed"}`);
  const [choice] = completion.choices ?? [];
  const groundingChunks = choice?.message?.annotations?.flatMap(({ url_citation: citation }) => citation?.url ? [{ web: { uri: citation.url, title: citation.title } }] : []);
  return {
    text: choice?.message?.content ?? choice?.delta?.content ?? undefined,
    usageMetadata: usageMetadata(completion.usage),
    ...(groundingChunks?.length ? { candidates: [{ groundingMetadata: { groundingChunks } }] } : {}),
  } as GenerateContentResponse;
}

async function* readStream(response: Response): AsyncGenerator<GenerateContentResponse> {
  if (!response.body) throw new Error("OpenRouter returned no stream.");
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
        if (data === "[DONE]") {
          finished = true;
          continue;
        }
        const completion = JSON.parse(data) as Completion;
        if (completion.choices?.some(({ finish_reason: reason }) => reason)) finished = true;
        yield toGoogleResponse(completion);
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!finished) throw new Error("OpenRouter stopped before the reply was complete.");
}

/** Answers the text and decision calls the game makes through the Google client, so callers do not need to know which provider is in use. */
export function createOpenRouterClient(apiKey: string): GoogleGenAI {
  return {
    models: {
      generateContent: async (request: GenerateContentParameters) =>
        toGoogleResponse(await (await post(apiKey, "/chat/completions", completionBody(request, false))).json()),
      generateContentStream: async (request: GenerateContentParameters) =>
        readStream(await post(apiKey, "/chat/completions", completionBody(request, true))),
    },
    decisions: {
      create: async ({ model, input, questions }: { model: string; input: unknown; questions: unknown }) => {
        const { answers, usage } = await (await post(apiKey, "/decisions", { model: modelId(model), state: input, questions })).json();
        return {
          answers,
          usage: { total_input_tokens: usage?.input_tokens, total_output_tokens: usage?.output_tokens, total_tokens: (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0) },
        } as Decisions.CreateDecisionResponse;
      },
    },
    get interactions(): never { throw new Error(OPENROUTER_TEXT_ONLY); },
    get files(): never { throw new Error(OPENROUTER_TEXT_ONLY); },
  } as unknown as GoogleGenAI;
}
