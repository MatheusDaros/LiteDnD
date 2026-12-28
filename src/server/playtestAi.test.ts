import { describe, expect, it } from "vitest";
import { cachedContentTokenCountFromReply, replyCostUsd, vertexTarget } from "./playtestAi";

const target = (path: string, body: unknown = {}, stream = false) => vertexTarget(path.split("/"), body, "p", stream);

describe("playtest AI routing", () => {
  it.each([
    ["v1beta/files"], ["v1beta/models"], ["v1beta/models/gemini-unknown:generateContent"], ["v1beta/models/gemini-helium:batchGenerateContent"],
    ["v1beta/models/../../secrets:generateContent"], ["v2/models/gemini-helium:generateContent"], ["v1beta/interactions/abc"],
  ])("refuses %s", (path) => expect(target(path)).toBeUndefined());

  it("refuses decisions and interactions without a priced model", () => {
    expect(target("v1beta/decisions")).toBeUndefined();
    expect(target("v1beta/interactions", { model: "someone-elses-model" })).toBeUndefined();
  });

  it("sends the calls the game makes to Vertex", () => {
    expect(target("v1beta/models/gemini-helium:streamGenerateContent", {}, true)).toEqual({ model: "gemini-helium", url: "https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/google/models/gemini-helium:streamGenerateContent?alt=sse" });
    expect(target("v1beta/decisions", { model: "gemini-decision-2" })?.url).toBe("https://aiplatform.googleapis.com/v1beta1/projects/p/locations/global/decisions");
    expect(target("v1beta/interactions", { model: "models/lyria-4" })?.model).toBe("lyria-4");
  });
});

describe("playtest reply cost", () => {
  it("reads the last usage of a stream, not the first", () => {
    const chunk = (output: number) => `data: ${JSON.stringify({ usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: output } })}\n\n`;
    expect(replyCostUsd("gemini-helium", chunk(10) + chunk(1000))).toBeCloseTo(0.009);
  });

  it("reads cached input token counts from JSON and streamed usage metadata", () => {
    const cached = (count: number) => `data: ${JSON.stringify({ usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: count } })}\n\n`;
    expect(cachedContentTokenCountFromReply(cached(72) + cached(0))).toBe(0);
    expect(cachedContentTokenCountFromReply(JSON.stringify({ usageMetadata: { cachedContentTokenCount: 81 } }))).toBe(81);
    expect(cachedContentTokenCountFromReply("data: {\"usageMetadata\":{\"promptTokenCount\":100}}\n\n")).toBeUndefined();
  });

  it("tells an unknown cost from a free one, and prices music per request", () => {
    expect(replyCostUsd("gemini-helium", "data: {\"candidates\":[]}\n\n")).toBeUndefined();
    expect(replyCostUsd("gemini-decision-2", JSON.stringify({ usage: { total_input_tokens: 1_000_000 } }))).toBeCloseTo(0.1);
    expect(replyCostUsd("lyria-4", "not json")).toBe(0.1);
  });
});
