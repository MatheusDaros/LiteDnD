import { expect, it } from "vitest";
import { campaignSceneImageIds } from "./sessionImages";
import { createEmptyCampaignLedger, type GameSession } from "./types";

it("keeps archived scene art before active turns and deduplicates image variants", () => {
  const session: GameSession = {
    id: "gallery", title: "Harbor", createdAt: "", updatedAt: "", worldPrompt: "", characterPrompt: "",
    difficulty: "sandbox", chapters: [], activeMessages: [
      { id: "one", role: "gm", rawText: "", prose: "", createdAt: "", turnNumber: 1, sceneImageId: "scene-1", variants: [
        { rawText: "", prose: "", createdAt: "", sceneImageId: "scene-1b" },
      ] },
      { id: "two", role: "gm", rawText: "", prose: "", createdAt: "", turnNumber: 2, sceneImageId: "scene-2" },
    ],
    characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
    pendingCompression: null, turnCount: 2, recentSceneImageIds: ["archived", "scene-1"],
    gmChat: [], narrationTweaks: [],
  };
  expect(campaignSceneImageIds(session)).toEqual(["archived", "scene-1", "scene-1b", "scene-2"]);
});
