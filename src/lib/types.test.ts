import { describe, expect, it } from "vitest";
import { CONFIGURATION_PRESETS, DEFAULT_MODEL_CONFIG, DEFAULT_UI_CONFIG, MODEL_CATALOG } from "./types";

describe("configuration presets", () => {
  it("keeps the standard preset aligned with the product defaults", () => {
    const standard = CONFIGURATION_PRESETS.find((preset) => preset.id === "standard");
    expect(standard).toBeDefined();
    expect(standard?.models).toMatchObject({
      narrationModel: DEFAULT_MODEL_CONFIG.narrationModel,
      mechanicsModel: DEFAULT_MODEL_CONFIG.mechanicsModel,
      decisionModel: DEFAULT_MODEL_CONFIG.decisionModel,
      imageModel: DEFAULT_MODEL_CONFIG.imageModel,
      ttsModel: DEFAULT_MODEL_CONFIG.ttsModel,
      sttModel: DEFAULT_MODEL_CONFIG.sttModel,
      musicModel: DEFAULT_MODEL_CONFIG.musicModel,
      narrationThinking: DEFAULT_MODEL_CONFIG.narrationThinking,
      mechanicsThinking: DEFAULT_MODEL_CONFIG.mechanicsThinking,
    });
    expect(standard?.ui).toEqual({
      autoCharacterPortraits: DEFAULT_UI_CONFIG.autoCharacterPortraits,
      autoSceneImages: DEFAULT_UI_CONFIG.autoSceneImages,
      autoNarrationSpeech: DEFAULT_UI_CONFIG.autoNarrationSpeech,
    });
  });

  it("uses catalogued models and distinct automatic-generation cost profiles", () => {
    for (const preset of CONFIGURATION_PRESETS) {
      for (const key of Object.keys(MODEL_CATALOG) as (keyof typeof MODEL_CATALOG)[]) {
        expect(MODEL_CATALOG[key].some((option) => option.id === preset.models[key]), `${preset.id} ${key}`).toBe(true);
      }
    }
    const cheapest = CONFIGURATION_PRESETS.find((preset) => preset.id === "cheapest");
    expect(cheapest?.models.mechanicsModel).toBe(DEFAULT_MODEL_CONFIG.mechanicsModel);
    expect(cheapest?.ui).toEqual({
      autoCharacterPortraits: false,
      autoSceneImages: false,
      autoNarrationSpeech: false,
    });
    expect(CONFIGURATION_PRESETS.find((preset) => preset.id === "quality")?.ui).toEqual({
      autoCharacterPortraits: true,
      autoSceneImages: true,
      autoNarrationSpeech: true,
    });
  });
});
