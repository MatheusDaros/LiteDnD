import { afterEach, describe, expect, it, vi } from "vitest";
import { createCoArenaClient, isCoArenaKey, COARENA_TEXT_ONLY } from "./coArena";

const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const client = createCoArenaClient(" coa_test ");
const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body);

afterEach(() => fetchMock.mockReset());

describe("CoArena client", () => {
  it("recognizes only CoArena keys", () => {
    expect(isCoArenaKey(" coa_abc")).toBe(true);
    expect(isCoArenaKey("AIzaSyExample")).toBe(false);
  });

  it("asks the closest listed model for structured output", async () => {
    fetchMock.mockResolvedValue(reply({
      choices: [{ message: { content: "{\"a\":1}" } }],
      usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18, completion_tokens_details: { reasoning_tokens: 3 } },
    }));
    const response = await client.models.generateContent({
      model: "models/gemini-helium", contents: "Hi",
      config: { systemInstruction: "Be brief", responseMimeType: "application/json", responseJsonSchema: { type: "object" } },
    });
    expect(sent()).toMatchObject({
      model: "gemini-3-8-flash",
      messages: [{ role: "system", content: "Be brief" }, { role: "user", content: "Hi" }],
      response_format: { type: "json_schema", json_schema: { schema: { type: "object" } } },
    });
    expect(response.text).toBe("{\"a\":1}");
    expect(response.usageMetadata).toEqual({ promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3, totalTokenCount: 18 });
  });

  const collect = async () => {
    let text = "";
    for await (const chunk of await client.models.generateContentStream({ model: "gemini-helium", contents: "Hi" })) text += chunk.text ?? "";
    return text;
  };

  it("streams text split at any byte, skipping keep-alive comments", async () => {
    const bytes = new TextEncoder().encode(": keep-alive\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Olá, \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"Rook\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n");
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

  it("scores decision questions with a text model and drops unusable answers", async () => {
    fetchMock.mockResolvedValue(reply({ choices: [{ message: { content: JSON.stringify({ moved: 0.9, broken: "yes", memories: { a: 0.8, b: 7 } }) } }] }));
    const response = await client.decisions.create({
      api_version: "v1beta", model: "gemini-decision-2", input: "{}",
      questions: {
        moved: { type: "noul", instructions: "Did it?" },
        broken: { type: "noul", instructions: "Is it?" },
        memories: { type: "choice", instructions: "Which?", criteria: { a: "", b: "" } },
      },
    });
    expect(sent().response_format.json_schema.schema.required).toEqual(["moved", "broken", "memories"]);
    expect(response.answers).toEqual({ moved: { type: "noul", noul: 0.9 }, memories: { type: "choice", probabilities: { a: 0.8 } } });
  });

  it("runs at most two requests at once, and an abandoned stream frees its place", async () => {
    const pending: (() => void)[] = [];
    fetchMock.mockImplementation(() => new Promise((resolve) => pending.push(() => resolve(reply({ choices: [{ message: { content: "ok" } }] })))));
    const calls = [1, 2, 3].map(() => client.models.generateContent({ model: "gemini-helium", contents: "Hi" }));
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[0]();
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    pending.forEach((finish) => finish());
    await Promise.all(calls);

    const chunk = "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n\n";
    fetchMock.mockImplementation(async () => reply(chunk));
    for (let run = 0; run < 3; run += 1) {
      for await (const part of await client.models.generateContentStream({ model: "gemini-helium", contents: "Hi" })) {
        expect(part.text).toBe("Hi");
        break;
      }
    }
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("waits out the per-minute limit but not the daily one", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "retry-after": "7" } }))
        .mockResolvedValueOnce(reply({ choices: [{ message: { content: "ok" } }] }));
      const call = client.models.generateContent({ model: "gemini-helium", contents: "Hi" });
      await vi.advanceTimersByTimeAsync(7000);
      expect((await call).text).toBe("ok");
    } finally {
      vi.useRealTimers();
    }
    fetchMock.mockReset().mockResolvedValue(reply({ error: { code: "insufficient_quota", message: "Today's free usage is used up." } }, 429));
    await expect(client.models.generateContent({ model: "gemini-helium", contents: "Hi" })).rejects.toThrow("Today's free usage is used up.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("explains maintenance and what it cannot do", async () => {
    fetchMock.mockResolvedValue(reply({ error: "maintenance_mode", message: "CoArena is in maintenance mode." }, 503));
    await expect(client.models.generateContent({ model: "gemini-helium", contents: "Hi" })).rejects.toThrow("down for maintenance");
    expect(() => client.interactions).toThrow(COARENA_TEXT_ONLY);
  });
});
