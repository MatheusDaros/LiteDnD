// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { generateSceneImage } from "./geminiClient";
import { DEFAULT_MODEL_CONFIG } from "./types";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("makes exactly three fetches for three image attempts despite SDK retry defaults", async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({
    error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "busy" },
  }), { status: 429, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);

  const result = generateSceneImage({
    apiKey: "fixture-not-a-real-key",
    model: DEFAULT_MODEL_CONFIG.imageModel,
    primaryPrompt: "A wide shot.",
    referenceImages: [],
  });
  const rejection = result.catch((error: unknown) => error);

  await vi.advanceTimersByTimeAsync(0);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(30_000);
  const error = await rejection;

  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(error).toMatchObject({ status: 429 });
});

it("recognizes the SDK's nested 503 overload error regardless of message", async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({
    error: { code: 503, status: "UNAVAILABLE", message: "Backend overloaded." },
  }), { status: 503, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);

  const result = generateSceneImage({
    apiKey: "fixture-not-a-real-key",
    model: DEFAULT_MODEL_CONFIG.imageModel,
    primaryPrompt: "A wide shot.",
    referenceImages: [],
  });
  const rejection = result.catch((error: unknown) => error);

  await vi.advanceTimersByTimeAsync(0);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(30_000);
  const error = await rejection;

  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(error).toMatchObject({
    status: 503,
    cause: {
      name: "CreateInteractionServerError",
      error: { code: 503, status: "UNAVAILABLE", message: "Backend overloaded." },
    },
  });
});
