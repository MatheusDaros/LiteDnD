import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenRouterClient, isOpenRouterKey, OPENROUTER_TEXT_ONLY } from "./openRouter";

const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const client = createOpenRouterClient(" sk-or-v1-test ");
const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body);

afterEach(() => fetchMock.mockReset());

describe("OpenRouter client", () => {
  it("recognizes only OpenRouter keys", () => {
    expect(isOpenRouterKey(" sk-or-v1-abc")).toBe(true);
    expect(isOpenRouterKey("AIzaSyExample")).toBe(false);
  });

  it("asks for structured output from the same Google model", async () => {
    fetchMock.mockResolvedValue(reply({
      choices: [{ message: { content: "{\"a\":1}", annotations: [{ url_citation: { url: "https://a.test", title: "A" } }] } }],
      usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18, completion_tokens_details: { reasoning_tokens: 3 } },
    }));
    const response = await client.models.generateContent({
      model: "models/gemini-helium", contents: "Hi",
      config: { systemInstruction: "Be brief", responseMimeType: "application/json", responseJsonSchema: { type: "object" }, tools: [{ googleSearch: {} }] },
    });
    expect(sent()).toMatchObject({
      model: "google/gemini-helium",
      messages: [{ role: "system", content: "Be brief" }, { role: "user", content: "Hi" }],
      response_format: { type: "json_schema", json_schema: { schema: { type: "object" } } },
      plugins: [{ id: "web" }],
    });
    expect(response.text).toBe("{\"a\":1}");
    expect(response.usageMetadata).toEqual({ promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3, totalTokenCount: 18 });
    expect(response.candidates?.[0]?.groundingMetadata?.groundingChunks).toEqual([{ web: { uri: "https://a.test", title: "A" } }]);
  });

  const collect = async () => {
    let text = "";
    for await (const chunk of await client.models.generateContentStream({ model: "gemini-helium", contents: "Hi" })) text += chunk.text ?? "";
    return text;
  };

  it("streams text split at any byte, skipping keep-alive comments", async () => {
    const bytes = new TextEncoder().encode(": OPENROUTER PROCESSING\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Olá, \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Rook\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n");
    fetchMock.mockResolvedValue(new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    })));
    expect(await collect()).toBe("Olá, Rook");
  });

  it("fails a stream that breaks off or reports an error", async () => {
    fetchMock.mockResolvedValueOnce(reply("data: {\"choices\":[{\"delta\":{\"content\":\"Half a\"}}]}\n\n"));
    await expect(collect()).rejects.toThrow("before the reply was complete");
    fetchMock.mockResolvedValueOnce(reply("data: {\"choices\":[{\"delta\":{\"content\":\"Cut off at the\"},\"finish_reason\":\"length\"}]}\n\ndata: [DONE]\n\n"));
    await expect(collect()).rejects.toThrow("before the reply was complete");
    fetchMock.mockResolvedValueOnce(reply("data: {\"error\":{\"message\":\"Provider down\"},\"choices\":[{\"delta\":{},\"finish_reason\":\"error\"}]}\n\n"));
    await expect(collect()).rejects.toThrow("Provider down");
  });

  it("sends decision questions and returns their answers", async () => {
    const answers = { scene_changed: { type: "noul", noul: 0.9 } };
    fetchMock.mockResolvedValue(reply({ answers, usage: { input_tokens: 40, output_tokens: 0 } }));
    const questions = { scene_changed: { type: "noul" as const, instructions: "Did it?" } };
    const response = await client.decisions.create({ api_version: "v1beta", model: "gemini-decision-2", input: "{}", questions });
    expect(fetchMock.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/decisions");
    expect(sent()).toEqual({ model: "google/gemini-decision-2", state: "{}", questions });
    expect(response).toMatchObject({ answers, usage: { total_input_tokens: 40, total_tokens: 40 } });
  });

  it("explains refusals and what it cannot do", async () => {
    fetchMock.mockResolvedValue(reply({ error: { message: "Insufficient credits" } }, 402));
    await expect(client.models.generateContent({ model: "gemini-helium", contents: "Hi" })).rejects.toThrow("OpenRouter 402: Insufficient credits");
    expect(() => client.interactions).toThrow(OPENROUTER_TEXT_ONLY);
  });
});
