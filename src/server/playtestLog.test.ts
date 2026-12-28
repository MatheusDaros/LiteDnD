import { expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  listObjects: vi.fn(async (_prefix: string) => [] as string[]),
  putObject: vi.fn(async (_name: string, _body: string | ArrayBuffer, _contentType?: string) => {}),
}));
vi.mock("./playtestStore", () => store);

import { recordAiCall, spendName, spendTotalUsd } from "./playtestLog";

it("adds up a day's spend from the names alone, never rounding a small call down to free", () => {
  const at = "2026-12-26T20:00:00.000Z";
  expect(spendName(at, 0.0000001, "a")).toBe("spend/2026-12-26/a_1");
  expect(spendTotalUsd([spendName(at, 1.25, "a"), spendName(at, 0.05, "b"), "spend/2026-12-26/broken"])).toBeCloseTo(1.3);
  expect(spendTotalUsd([])).toBe(0);
});

it("records cachedContentTokenCount separately when usage metadata reports it", async () => {
  store.putObject.mockClear();
  await recordAiCall({
    playSession: "playtest-123456", model: "gemini-helium", at: "2026-12-26T20:00:00.000Z",
    status: 200, prompt: {}, reply: `data: ${JSON.stringify({ usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 72 } })}\n\n`, ms: 100,
  });
  const write = store.putObject.mock.calls.find(([name]) => name.includes("/ai/"));
  expect(write).toBeDefined();
  expect(JSON.parse(write![1] as string)).toMatchObject({ cachedContentTokenCount: 72 });
});

it("leaves cachedContentTokenCount absent when usage metadata does not report it", async () => {
  store.putObject.mockClear();
  await recordAiCall({
    playSession: "playtest-123456", model: "gemini-helium", at: "2026-12-26T20:00:00.000Z",
    status: 200, prompt: {}, reply: '{"usageMetadata":{"promptTokenCount":100}}', ms: 100,
  });
  const write = store.putObject.mock.calls.find(([name]) => name.includes("/ai/"));
  expect(write).toBeDefined();
  expect(JSON.parse(write![1] as string)).not.toHaveProperty("cachedContentTokenCount");
});
