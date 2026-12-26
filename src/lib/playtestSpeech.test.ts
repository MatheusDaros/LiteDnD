import { afterEach, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({ options: [] as unknown[], generateContent: vi.fn(), interact: vi.fn() }));
vi.mock("@google/genai", () => ({
  ThinkingLevel: {},
  GoogleGenAI: class {
    constructor(options: unknown) { sdk.options.push(options); }
    models = { generateContent: sdk.generateContent };
    interactions = { create: sdk.interact };
  },
}));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("reads aloud through generateContent on the playtest site, with style and speaker kept out of the spoken text", async () => {
  vi.stubEnv("NEXT_PUBLIC_PLAYTEST", "1");
  vi.stubGlobal("window", { location: { origin: "https://playtest.test" } });
  sdk.generateContent.mockResolvedValue({ candidates: [{ content: { parts: [{ inlineData: { data: "UklG", mimeType: "audio/wav" } }] } }] });
  const { synthesizeSpeech } = await import("./geminiClient");
  await expect(synthesizeSpeech({
    apiKey: "playtest", model: "gemini-3.8-flash-tts",
    segments: [{ speaker: "Narrator", text: "Rain falls.", style: "quiet" }, { speaker: "Tomas", text: "Run!", style: "scared" }],
  })).resolves.toEqual([{ data: "UklG", mimeType: "audio/wav" }]);
  const [{ contents, config }] = sdk.generateContent.mock.calls[0];
  expect(contents[0].parts).toEqual([
    { text: "Rain falls.", speechMetadata: { speaker: "voice_1", style: "quiet" } },
    { text: "Run!", speechMetadata: { speaker: "voice_2", style: "scared" } },
  ]);
  expect(config.speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.map(({ speaker }: { speaker: string }) => speaker)).toEqual(["voice_1", "voice_2"]);
  expect(sdk.interact).not.toHaveBeenCalled();
});
