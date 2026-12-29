import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteAudioAssets,
  deleteSceneImages,
  exportSessionBundle,
  importSessionBundle,
  loadActiveSessionId,
  loadApiKey,
  loadApiKeyState,
  loadAudioAsset,
  loadModelConfig,
  loadSuggestionCombineHintDismissed,
  loadSceneImage,
  loadSessions,
  loadUiConfig,
  saveActiveSessionId,
  saveApiKey,
  saveAudioAsset,
  saveModelConfig,
  saveSuggestionCombineHintDismissed,
  saveSceneImage,
  saveSession,
  clearSessionDeleted,
  markSessionDeleted,
  retireSession,
  saveSessions,
  saveUiConfig,
} from "./storage";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, DEFAULT_UI_CONFIG, type GameSession } from "./types";

const session: GameSession = {
  id: "session-1",
  title: "At the pier",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  worldPrompt: "A coastal city.",
  characterPrompt: "A courier.", difficulty: "normal",
  chapters: [],
  activeMessages: [],
  characterFacts: [],
  ledger: createEmptyCampaignLedger(),
  visualContinuityLedger: "",
  currentSceneLabel: "",
  pendingCompression: null,
  turnCount: 0,
  recentSceneImageIds: [],
  gmChat: [],
  narrationTweaks: [],
};

function declinedDicePlan(campaignId: string): NonNullable<GameSession["declinedDiceChecks"]>[number]["plan"] {
  const brief = { publicSummary: "The guard watches.", narrationDetails: "The guard notices." };
  return {
    id: "check-1", campaignId, turnNumber: 1, playerInput: "I hide",
    actionSummary: "hide beneath the cloak", canonicalIntent: "remain unseen",
    checkType: "skill",
    components: [{ label: "hide", ability: "dex", difficultyClass: 13, situationalModifier: 0, advantage: "normal" }],
    visibility: "public", reason: "risky",
    outcomes: { criticalSuccess: brief, success: brief, mixed: brief, failure: brief, criticalFailure: brief },
    createdAt: "2026-12-01T00:00:00Z",
  };
}

function declinedDiceAnchor(id: string) {
  return { id, role: "gm" as const, turnNumber: 1, rawText: "A guard waits.", prose: "A guard waits.", createdAt: "2026-12-01T00:00:00Z" };
}

function rawCampaignRecords(): Promise<GameSession[]> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("litednd-campaigns", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const finish = (records: GameSession[]) => {
        db.close();
        resolve(records);
      };
      if (!db.objectStoreNames.contains("campaigns")) {
        finish([]);
        return;
      }
      const transaction = db.transaction("campaigns", "readonly");
      const request = transaction.objectStore("campaigns").getAll();
      request.onsuccess = () => finish(request.result as GameSession[]);
      transaction.onerror = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("browser storage", () => {
  const items = new Map<string, string>();

  beforeEach(() => {
    items.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    vi.stubGlobal("indexedDB", new IDBFactory());
  });

  it("persists only the combined-suggestion hint dismissal flag", () => {
    expect(loadSuggestionCombineHintDismissed()).toBe(false);
    saveSuggestionCombineHintDismissed(true);
    expect(loadSuggestionCombineHintDismissed()).toBe(true);
    saveSuggestionCombineHintDismissed(false);
    expect(loadSuggestionCombineHintDismissed()).toBe(false);
  });

  it("coalesces writes for the same session without crossing a bulk-write barrier", async () => {
    const open = vi.spyOn(indexedDB, "open");
    const first = saveSession(session);
    const later = saveSession({ ...session, title: "Second" });
    const latest = saveSession({ ...session, title: "Third" });
    await Promise.all([first, later, latest]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(await loadSessions()).toMatchObject([{ title: "Third" }]);

    open.mockClear();
    await Promise.all([
      saveSession({ ...session, title: "Before bulk" }),
      saveSessions([{ ...session, title: "Bulk" }]),
      saveSession({ ...session, title: "After bulk" }),
    ]);
    expect(open).toHaveBeenCalledTimes(3);
    expect(await loadSessions()).toMatchObject([{ title: "After bulk" }]);
  });

  it("retains matching declined dice plans and prunes stale anchors on reload", async () => {
    const anchor = declinedDiceAnchor("gm-anchor");
    const plan = declinedDicePlan("kept");
    const matching = {
      ...session, id: "kept", turnCount: 1, activeMessages: [anchor],
      declinedDiceChecks: [{ anchorMessageId: anchor.id, rawInput: "I hide", difficulty: "normal" as const, plan }],
    };
    const stale = {
      ...session, id: "stale", turnCount: 1, activeMessages: [anchor],
      declinedDiceChecks: [{ anchorMessageId: "older-message", rawInput: "I hide", difficulty: "normal" as const, plan: { ...plan, campaignId: "stale" } }],
    };

    await saveSessions([matching, stale]);
    const loaded = await loadSessions();

    expect(loaded.find(({ id }) => id === "kept")?.declinedDiceChecks).toEqual(matching.declinedDiceChecks);
    expect(loaded.find(({ id }) => id === "stale")?.declinedDiceChecks).toEqual([]);
  });

  it("drops malformed declined dice entries while keeping the rest of the save readable", async () => {
    const anchor = declinedDiceAnchor("gm-anchor");
    const plan = declinedDicePlan("with-malformed-cache");
    const good = { anchorMessageId: anchor.id, rawInput: "I hide", difficulty: "normal" as const, plan };
    const bad = { anchorMessageId: anchor.id, rawInput: "  ", difficulty: "normal" as const, plan };
    const missingDifficulty = { anchorMessageId: anchor.id, rawInput: "I hide", plan } as unknown as NonNullable<GameSession["declinedDiceChecks"]>[number];
    const invalidDifficulty = { ...good, difficulty: "impossible" } as unknown as NonNullable<GameSession["declinedDiceChecks"]>[number];
    const campaign: GameSession = {
      ...session, id: "with-malformed-cache", activeMessages: [anchor],
      declinedDiceChecks: [good, bad, missingDifficulty, invalidDifficulty],
    };
    const unreadable = vi.fn();

    await saveSession(campaign);
    const loaded = await loadSessions(unreadable);

    expect(unreadable).toHaveBeenCalledWith(0);
    expect(loaded.find(({ id }) => id === campaign.id)?.declinedDiceChecks).toEqual([good]);
  });

  it("loads a non-array declined dice cache as empty", async () => {
    const campaign = {
      ...session, id: "non-array-cache",
      declinedDiceChecks: "junk" as unknown as GameSession["declinedDiceChecks"],
    };

    await saveSession(campaign);

    expect((await loadSessions()).find(({ id }) => id === campaign.id)?.declinedDiceChecks).toEqual([]);
  });

  it("drops declined dice entries that carry a roll", async () => {
    const anchor = declinedDiceAnchor("gm-anchor");
    const plan = declinedDicePlan("rolled-cache");
    const rolled = {
      anchorMessageId: anchor.id, rawInput: "I hide", difficulty: "normal", plan, roll: {},
    } as unknown as NonNullable<GameSession["declinedDiceChecks"]>[number];
    const campaign = {
      ...session, id: "rolled-cache", activeMessages: [anchor], declinedDiceChecks: [rolled],
    };

    await saveSession(campaign);

    expect((await loadSessions()).find(({ id }) => id === campaign.id)?.declinedDiceChecks).toEqual([]);
  });

  it("sanitizes declined dice caches when importing a bundle", async () => {
    const anchor = declinedDiceAnchor("gm-anchor");
    const plan = declinedDicePlan(session.id);
    const good = { anchorMessageId: anchor.id, rawInput: "I hide", difficulty: "normal" as const, plan };
    const campaign = {
      ...session, activeMessages: [anchor], declinedDiceChecks: [good, { ...good, rawInput: "" }],
    };
    const bundle = JSON.parse(await exportSessionBundle(campaign));
    const imported = await importSessionBundle(JSON.stringify(bundle));

    expect(imported.declinedDiceChecks).toEqual([{
      ...good,
      anchorMessageId: imported.activeMessages.at(-1)!.id,
      plan: { ...plan, campaignId: imported.id },
    }]);

    bundle.session.declinedDiceChecks = "junk";
    expect((await importSessionBundle(JSON.stringify(bundle))).declinedDiceChecks).toEqual([]);

    bundle.session.declinedDiceChecks = [{ ...good, roll: {} }];
    expect((await importSessionBundle(JSON.stringify(bundle))).declinedDiceChecks).toEqual([]);

    bundle.session.declinedDiceChecks = [{ ...good, difficulty: "impossible" }];
    expect((await importSessionBundle(JSON.stringify(bundle))).declinedDiceChecks).toEqual([]);
  });

  it("does not create deletion state when an untouched empty key is saved", () => {
    saveApiKey(null);

    expect(loadApiKeyState()).toBeNull();
  });

  it("keeps local edits ahead of a restored future timestamp", () => {
    saveApiKey("restored-key", "2999-01-01T00:00:00.000Z");

    saveApiKey("replacement-key");
    const replacement = loadApiKeyState();
    expect(replacement?.updatedAt).toBeDefined();
    expect(replacement!.updatedAt > "2999-01-01T00:00:00.000Z").toBe(true);

    saveApiKey(null);
    expect(loadApiKeyState()!.updatedAt > replacement!.updatedAt).toBe(true);
  });

  it("round-trips and clears keys and active session IDs", () => {
    expect(loadApiKey()).toBeNull();
    expect(loadActiveSessionId()).toBeNull();

    saveApiKey("fixture-not-a-real-key", "2026-12-18T00:00:00.000Z");
    saveActiveSessionId(session.id);
    expect(items.get("litednd:apiKey")).toBe("fixture-not-a-real-key");
    expect(loadApiKeyState()).toEqual({ value: "fixture-not-a-real-key", updatedAt: "2026-12-18T00:00:00.000Z" });
    saveApiKey("fixture-not-a-real-key");
    expect(loadApiKeyState()?.updatedAt).toBe("2026-12-18T00:00:00.000Z");
    expect(items.get("litednd:activeSessionId")).toBe(session.id);
    expect(loadApiKey()).toBe("fixture-not-a-real-key");
    expect(loadActiveSessionId()).toBe(session.id);

    saveApiKey(null);
    saveActiveSessionId(null);
    expect(loadApiKey()).toBeNull();
    expect(loadApiKeyState()?.value).toBeNull();
    expect(loadActiveSessionId()).toBeNull();
  });

  it("restores a separate campaign and re-keys shared scene and character images without copying the key", async () => {
    saveApiKey("fixture-not-a-real-key");
    await saveSceneImage("shared", "data:image/png;base64,AA==");
    await saveSceneImage("ta-1", "data:image/png;base64,Rg==");
    await saveAudioAsset("theme-audio", "data:audio/mpeg;base64,AA==");
    const campaign: GameSession = {
      ...session, recentSceneImageIds: ["shared"], narrationTweaks: ["Keep paragraphs short."],
      worldFitNote: "The body is unnatural here. Possible consequences: crowds react with fear.",
      activeMessages: [{ id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", sceneImageId: "shared", createdAt: session.createdAt }],
      characterFacts: [{ id: "pc", name: "Merchant", isPlayer: true, knownFacts: [], ignorantOf: [], referenceImageId: "shared", turnaroundImageIds: ["ta-1"] }],
      gmChat: [
        { id: "old", role: "gm", text: "Okay.", appliedTweak: "Keep paragraphs short.", createdAt: 1 },
        { id: "new", role: "gm", text: "Done.", appliedTweaks: ["Slow the pacing.", "Raise the difficulty."], createdAt: 2 },
      ],
      musicThemes: [{ id: "theme", mood: "calm", assetId: "theme-audio", prompt: "Harbor theme", createdAt: session.createdAt }],
    };
    await saveSessions([campaign]);
    const json = await exportSessionBundle(campaign);
    expect(json).not.toContain("fixture-not-a-real-key");
    const restored = await importSessionBundle(json);
    const image = restored.activeMessages[0].sceneImageId!;
    expect(restored.id).not.toBe(campaign.id);
    expect(restored.activeMessages[0].id).not.toBe("turn");
    expect(image).not.toBe("shared");
    expect(restored.characterFacts[0].referenceImageId).toBe(image);
    expect(restored.characterFacts[0].turnaroundImageIds).toHaveLength(1);
    const remappedTa = restored.characterFacts[0].turnaroundImageIds![0];
    expect(remappedTa).not.toBe("ta-1");
    expect(await loadSceneImage(remappedTa)).toBe("data:image/png;base64,Rg==");
    expect(restored.characterFacts[0].isPlayer).toBe(true);
    expect(restored.recentSceneImageIds).toEqual([image]);
    expect(await loadSceneImage(image)).toBe("data:image/png;base64,AA==");
    expect(restored.narrationTweaks).toEqual(campaign.narrationTweaks);
    expect(restored.worldFitNote).toBe(campaign.worldFitNote);
    expect(restored.gmChat[0].appliedTweak).toBe("Keep paragraphs short.");
    expect(restored.gmChat[1].appliedTweaks).toEqual(["Slow the pacing.", "Raise the difficulty."]);
    expect(restored.musicThemes).toHaveLength(1);
    expect(restored.musicThemes![0].assetId).not.toBe("theme-audio");
    expect(await loadAudioAsset(restored.musicThemes![0].assetId)).toBe("data:audio/mpeg;base64,AA==");
    const badTweaks = JSON.parse(json);
    badTweaks.session.gmChat[1].appliedTweaks = ["Slow the pacing.", 2];
    await expect(importSessionBundle(JSON.stringify(badTweaks))).rejects.toThrow("Invalid LiteDnD save");
    expect(loadActiveSessionId()).toBe(restored.id);
    expect((await loadSessions()).map(({ id }) => id).sort()).toEqual([restored.id, campaign.id].sort());
  });

  it("accepts the optional starting relationship marker only as a boolean", async () => {
    const valid = JSON.parse(await exportSessionBundle({ ...session, startingRelationshipsDone: true }));
    expect((await importSessionBundle(JSON.stringify(valid))).startingRelationshipsDone).toBe(true);
    valid.session.startingRelationshipsDone = "done";
    await expect(importSessionBundle(JSON.stringify(valid))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("round-trips prior-tie completion and rejects values other than true", async () => {
    const campaign = {
      ...session,
      characterFacts: [{ id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], priorTieChecked: true as const }],
    };
    const valid = JSON.parse(await exportSessionBundle(campaign));
    expect((await importSessionBundle(JSON.stringify(valid))).characterFacts[0].priorTieChecked).toBe(true);
    valid.session.characterFacts[0].priorTieChecked = false;
    await expect(importSessionBundle(JSON.stringify(valid))).rejects.toThrow("Invalid LiteDnD save");
  });


  it("round-trips portraits retained only inside the editable turn memory snapshot", async () => {
    await saveSceneImage("old-portrait", "data:image/png;base64,AA==");
    await saveSceneImage("new-portrait", "data:image/png;base64,Ag==");
    const baselineFacts = [{ id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], priorTieChecked: true as const, referenceImageId: "old-portrait" }];
    const campaign: GameSession = {
      ...session,
      activeMessages: [{
        id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: session.createdAt,
        memoryBefore: { characterFacts: baselineFacts, ledger: createEmptyCampaignLedger() },
      }],
      characterFacts: [{ ...baselineFacts[0], referenceImageId: "new-portrait" }],
    };
    const restored = await importSessionBundle(await exportSessionBundle(campaign));
    const currentId = restored.characterFacts[0].referenceImageId!;
    const snapshotReference = restored.activeMessages[0].memoryBefore?.characterFacts[0].referenceImageId;
    if (!snapshotReference) throw new Error("missing snapshot portrait");
    expect(currentId).not.toBe("new-portrait");
    expect(snapshotReference).not.toBe("old-portrait");
    expect(snapshotReference).not.toBe(currentId);
    expect(restored.activeMessages[0].memoryBefore?.characterFacts[0].priorTieChecked).toBe(true);
    expect(await loadSceneImage(currentId)).toBe("data:image/png;base64,Ag==");
    expect(await loadSceneImage(snapshotReference)).toBe("data:image/png;base64,AA==");
  });

  it("round-trips inventory deltas and rejects malformed ones in imported saves", async () => {
    const campaign: GameSession = {
      ...session,
      activeMessages: [{
        id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: session.createdAt,
        inventoryDelta: [
          { kind: "added", name: "key", quantity: 1, holder: { type: "player" } },
          { kind: "moved", name: "rope", holder: { type: "character", characterId: "char-maren" } },
          { kind: "quantity", name: "arrows", before: 20, after: 12 },
          { kind: "removed", name: "lantern", quantity: 1 },
        ],
      }],
    };
    await saveSessions([campaign]);
    const json = await exportSessionBundle(campaign);
    const restored = await importSessionBundle(json);
    expect(restored.activeMessages[0].inventoryDelta).toHaveLength(4);
    const malformed = JSON.parse(json);
    malformed.session.activeMessages[0].inventoryDelta = [{ kind: "moved", name: "rope" }];
    await expect(importSessionBundle(JSON.stringify(malformed))).rejects.toThrow("Invalid LiteDnD save");
    const nullHolder = JSON.parse(json);
    nullHolder.session.activeMessages[0].inventoryDelta = [{ kind: "added", name: "key", quantity: 1, holder: null }];
    await expect(importSessionBundle(JSON.stringify(nullHolder))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("round-trips character cards and thoughts, opens saves with the old voice card, and rejects malformed ones", async () => {
    const card = { lesson: "l", wantAndFear: "w", attention: "a", reactions: [{ when: "teased", does: "ends the talk" }], talk: "t", contradiction: "c", selfControl: "s", memories: [] };
    const mara = { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], characterCard: card };
    const campaign: GameSession = {
      ...session, characterFacts: [mara],
      activeMessages: [{ id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: session.createdAt, thoughts: [{ characterId: "mara", text: "Wet again." }] }],
    };
    const json = await exportSessionBundle(campaign);
    const restored = await importSessionBundle(json);
    expect(restored.characterFacts[0].characterCard).toEqual(card);
    expect(restored.activeMessages[0].thoughts).toEqual([{ characterId: "mara", text: "Wet again." }]);
    const old = JSON.parse(json);
    old.session.characterFacts[0] = { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], voiceCard: { speechPattern: "dry", verbalTics: "none", sampleLine: "Move along." } };
    expect((await importSessionBundle(JSON.stringify(old))).characterFacts[0].characterCard).toBeUndefined();
    const badCard = JSON.parse(json);
    badCard.session.characterFacts[0].characterCard.reactions = [{ when: "teased" }];
    await expect(importSessionBundle(JSON.stringify(badCard))).rejects.toThrow("Invalid LiteDnD save");
    const badThought = JSON.parse(json);
    badThought.session.activeMessages[0].thoughts = [{ text: "Wet again." }];
    await expect(importSessionBundle(JSON.stringify(badThought))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("round-trips inline thoughts on messages and variants and rejects malformed offsets", async () => {
    const seed = { id: "seed", characterId: "mara", text: "Not again.", offset: 4, monologue: "The old fear returns.", shown: "I am afraid." };
    const campaign: GameSession = {
      ...session,
      activeMessages: [{
        id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: session.createdAt,
        inlineThoughts: [seed], variants: [{ rawText: "Rain.", prose: "Rain.", createdAt: "variant", inlineThoughts: [seed] }],
      }],
    };
    const json = await exportSessionBundle(campaign);
    const restored = await importSessionBundle(json);
    expect(restored.activeMessages[0].inlineThoughts).toEqual([seed]);
    expect(restored.activeMessages[0].variants?.[0].inlineThoughts).toEqual([seed]);
    const invalid = JSON.parse(json);
    invalid.session.activeMessages[0].inlineThoughts[0].offset = -1;
    await expect(importSessionBundle(JSON.stringify(invalid))).rejects.toThrow("Invalid LiteDnD save");
    const invalidMonologue = JSON.parse(json);
    invalidMonologue.session.activeMessages[0].inlineThoughts[0].monologue = 7;
    await expect(importSessionBundle(JSON.stringify(invalidMonologue))).rejects.toThrow("Invalid LiteDnD save");
    const invalidShown = JSON.parse(json);
    invalidShown.session.activeMessages[0].inlineThoughts[0].shown = 7;
    await expect(importSessionBundle(JSON.stringify(invalidShown))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("rejects a malformed editable turn memory snapshot in an imported save", async () => {
    const bundle = JSON.parse(await exportSessionBundle(session));
    bundle.session.activeMessages = [{
      id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: session.createdAt,
      memoryBefore: { characterFacts: [], ledger: { locations: [], inventory: [], journal: [{ broken: true }] } },
    }];
    await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("restores metadata-only saves and rejects a malformed bundle without changing the current campaign", async () => {
    const restored = await importSessionBundle(await exportSessionBundle(session));
    const bad = JSON.parse(await exportSessionBundle(session));
    bad.session.activeMessages = [{ prose: "Missing fields." }];
    await expect(importSessionBundle(JSON.stringify(bad))).rejects.toThrow("Invalid LiteDnD save");
    expect(loadActiveSessionId()).toBe(restored.id);
    expect(await loadSessions()).toEqual([restored]);
  });

  it("re-scopes an imported pending dice check to the restored campaign", async () => {
    const outcome = { publicSummary: "result", narrationDetails: "result detail" };
    const pendingCampaign: GameSession = {
      ...session,
      pendingDiceCheck: {
        status: "awaiting-confirmation",
        plan: {
          id: "check-1", campaignId: session.id, turnNumber: 1, playerInput: "I pick the lock.",
          actionSummary: "pick the lock", canonicalIntent: "pick the lock",
          checkType: "skill", components: [{ label: "pick the lock", ability: "dex", difficultyClass: 12, situationalModifier: 0, advantage: "normal" }],
          visibility: "public",
          reason: "locked door", createdAt: session.createdAt,
          outcomes: { criticalSuccess: outcome, success: outcome, mixed: outcome, failure: outcome, criticalFailure: outcome },
        },
      },
    };

    const restored = await importSessionBundle(await exportSessionBundle(pendingCampaign));

    expect(restored.id).not.toBe(session.id);
    expect(restored.pendingDiceCheck?.plan.campaignId).toBe(restored.id);
  });

  it("round-trips valid generation costs and rejects malformed imported cost entries", async () => {
    const costed: GameSession = {
      ...session,
      generationCosts: [{
        id: "cost-1", kind: "narration", model: "gemini-helium", turnNumber: 1,
        inputTokens: 100, outputTokens: 20, thinkingTokens: 5, totalTokens: 125,
        costUsd: 0.0003, costBasis: "token-usage", detail: "opening", createdAt: session.createdAt,
      }],
    };
    const restored = await importSessionBundle(await exportSessionBundle(costed));
    expect(restored.generationCosts).toEqual(costed.generationCosts);

    for (const mutate of [
      (entry: Record<string, unknown>) => { entry.kind = "free-generation"; },
      (entry: Record<string, unknown>) => { entry.costUsd = -0.1; },
      (entry: Record<string, unknown>) => { entry.inputTokens = 1.5; },
      (entry: Record<string, unknown>) => { entry.costBasis = "exact-invoice"; },
    ]) {
      const bundle = JSON.parse(await exportSessionBundle(costed));
      mutate(bundle.session.generationCosts[0]);
      await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
    }
  });

  it.each(["ledger", "gmChat", "narrationTweaks", "difficulty"] as const)("rejects a save without %s", async (field) => {
    const bundle = JSON.parse(await exportSessionBundle(session));
    delete bundle.session[field];
    await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("rejects a dice transcript without its committed plan and roll", async () => {
    const bundle = JSON.parse(await exportSessionBundle(session));
    bundle.session.activeMessages = [{
      id: "gm", role: "gm", turnNumber: 1, rawText: "The door holds.", prose: "The door holds.", createdAt: "2026-12-17T10:00:00.000Z",
      diceCheck: { actionSummary: "Force the door", visibility: "public", outcome: "failure" },
    }];
    await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("rejects an imported ledger with dangling state references", async () => {
    const bundle = JSON.parse(await exportSessionBundle(session));
    bundle.session.ledger = {
      locations: [{ id: "loc_tavern", label: "Tavern", firstTurn: 1, updatedTurn: 1 }],
      playerLocationId: "loc_missing",
      inventory: [],
      journal: [],
    };
    await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("round-trips and replaces models and session snapshots", async () => {
    expect(loadModelConfig()).toEqual(DEFAULT_MODEL_CONFIG);
    expect(await loadSessions()).toEqual([]);

    const models = { ...DEFAULT_MODEL_CONFIG, narrationModel: "alternate-model" };
    saveModelConfig(models);
    await saveSessions([session]);
    expect(loadModelConfig()).toEqual(models);
    expect(await loadSessions()).toEqual([session]);
    expect(items.has("litednd:models")).toBe(true);
    expect(items.has("litednd:sessions")).toBe(false);

    await saveSessions([{ ...session, title: "New title" }]);
    expect(await loadSessions()).toEqual([{ ...session, title: "New title" }]);

    saveModelConfig(null);
    await saveSessions([]);
    // merge semantics: saving an empty array is a no-op, never a wipe — deletion requires a tombstone
    expect(loadModelConfig()).toEqual(DEFAULT_MODEL_CONFIG);
    expect(await loadSessions()).toEqual([{ ...session, title: "New title" }]);

    markSessionDeleted(session.id);
    await saveSessions([]);
    expect(await loadSessions()).toEqual([]);
  });

  it("sets corrupt local records aside without deleting them or hiding healthy campaigns", async () => {
    const corrupt = [
      { ...session, id: "bad-facts", characterFacts: null },
      { ...session, id: "bad-message", activeMessages: [{ prose: "Missing fields." }] },
    ] as unknown as GameSession[];
    await saveSessions([session, ...corrupt]);
    const onUnreadable = vi.fn();
    expect(await loadSessions(onUnreadable)).toEqual([session]);
    expect(onUnreadable).toHaveBeenCalledWith(2);
    await saveSession({ ...session, title: "Still playable" });
    expect((await rawCampaignRecords()).map(({ id }) => id).sort()).toEqual(["bad-facts", "bad-message", "session-1"]);
  });

  const branched = (): GameSession => ({
    ...session,
    activeMessages: [{
      id: "turn", role: "gm", turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: session.createdAt,
      ledgerPatch: {},
      variants: [{ rawText: "Sun.", prose: "Sun.", createdAt: session.createdAt, danger: { title: "Wolves", status: "Close" }, ledgerPatch: {
        locations: [{ id: "loc_pier", label: "Pier" }], playerLocationId: "loc_pier", retractJournalIds: ["old"],
        characters: [{ id: "pc", addKnownFacts: [{ text: "The tide is out." }] }],
        inventory: [{ op: "add", name: "rope", quantity: 1, holder: { type: "player" } }],
        journal: [{ id: "j1", kind: "event", text: "Sun.", provenance: "observed", importance: 2, locationResolution: "unknown", actorIds: ["pc"], socialImpact: { targets: [{ id: "pc", trust: 1 }] } }],
      } }],
    }],
  });

  it("round-trips a branched turn's replay data", async () => {
    const restored = await importSessionBundle(await exportSessionBundle(branched()));
    expect(restored.activeMessages[0].variants).toEqual(branched().activeMessages[0].variants);
  });

  it.each([
    ["locations", { locations: {} }],
    ["characters", { characters: [null] }],
    ["character facts", { characters: [{ id: "pc", addKnownFacts: "all" }] }],
    ["inventory", { inventory: "rope" }],
    ["journal", { journal: [{ id: "j1", actorIds: "pc" }] }],
    ["retractions", { retractJournalIds: [1] }],
  ])("rejects a hostile branched variant with malformed %s", async (_name, ledgerPatch) => {
    for (const hostile of [
      (message: Record<string, unknown>) => { (message.variants as Record<string, unknown>[])[0].ledgerPatch = ledgerPatch; },
      (message: Record<string, unknown>) => { message.ledgerPatch = ledgerPatch; },
    ]) {
      const bundle = JSON.parse(await exportSessionBundle(branched()));
      hostile(bundle.session.activeMessages[0]);
      await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
    }
  });

  it("rejects a hostile branched variant with a malformed danger reading", async () => {
    const bundle = JSON.parse(await exportSessionBundle(branched()));
    bundle.session.activeMessages[0].variants[0].danger = { title: "", status: 3 };
    await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("points dialogue absences at the imported message ids", async () => {
    const line = (id: string) => ({ id, role: "gm" as const, turnNumber: 1, rawText: id, prose: id, dialogue: true, createdAt: session.createdAt });
    const restored = await importSessionBundle(await exportSessionBundle({
      ...session,
      activeMessages: [line("heard"), line("missed")],
      activeDialogue: { participantIds: [], startedAtTurn: 0, volatility: "calm", exchangesSinceExtraction: 0,
        absences: { orsin: [{ until: "heard" }, { after: "heard", until: "missed" }, { after: "missed" }, { after: "gone" }] } },
    }));
    const [heard, missed] = restored.activeMessages.map(({ id }) => id);
    expect(restored.activeDialogue?.absences).toEqual({ orsin: [{ until: heard }, { after: heard, until: missed }, { after: missed }] });
  });

  it("does not let a stale tombstoned copy delete a newer campaign record", async () => {
    const newer = { ...session, title: "Newer copy", updatedAt: "2026-12-20T00:00:00Z" };
    await saveSession(newer);
    markSessionDeleted(session.id, Date.parse("2026-12-15T00:00:00Z"));

    await saveSession({ ...session, updatedAt: "2026-12-10T00:00:00Z" });

    expect(await loadSessions()).toEqual([newer]);
  });

  it("keeps a record updated after the deletion timestamp when enforcing tombstones", async () => {
    const newer = { ...session, title: "Updated after deletion", updatedAt: "2026-12-20T00:00:00Z" };
    await saveSession(newer);
    markSessionDeleted(session.id, Date.parse("2026-12-15T00:00:00Z"));

    await saveSessions([]);

    expect(await loadSessions()).toEqual([newer]);
  });

  it("does not sweep a restored record newer than its tombstone", async () => {
    await saveSession({ ...session, title: "Older copy", updatedAt: "2026-12-10T00:00:00Z" });
    markSessionDeleted(session.id, Date.parse("2026-12-15T00:00:00Z"));
    const restored = { ...session, title: "Restored copy", updatedAt: "2026-12-20T00:00:00Z" };

    await saveSessions([restored]);

    expect(await loadSessions()).toEqual([restored]);
    expect(await rawCampaignRecords()).toEqual([restored]);
  });

  it("tombstone clamped past the session timestamp defeats future-dated records", async () => {
    const futureDated = { ...session, updatedAt: new Date(Date.now() + 60_000).toISOString() };
    await saveSessions([futureDated]);
    // mirror what removeSession does: clamp the tombstone beyond the record's own timestamp
    retireSession(futureDated.id, futureDated.updatedAt);
    await saveSessions([]);
    expect(await loadSessions()).toEqual([]);
  });

  it("a campaign updated after its deletion time survives the merge", async () => {
    // cloud deletion at t1; a device updates the campaign afterwards (t2) — the update wins
    await saveSessions([session]);
    markSessionDeleted(session.id, Date.parse("2025-12-01T00:00:00Z"));
    await saveSessions([{ ...session, updatedAt: "2026-12-20T00:00:00Z" }]);
    expect((await loadSessions()).map(({ id }) => id)).toEqual(["session-1"]);
  });

  it("clearSessionDeleted allows re-importing a deleted campaign", async () => {
    await saveSessions([session]);
    markSessionDeleted(session.id);
    await saveSessions([]);
    expect(await loadSessions()).toEqual([]);
    clearSessionDeleted(session.id);
    await saveSessions([session]);
    expect(await loadSessions()).toEqual([session]);
  });

  it("merge-on-write preserves sessions written by another tab", async () => {
    await saveSessions([session]);
    // simulate a foreign tab writing a second campaign directly to IndexedDB
    const foreign = { ...session, id: "foreign", title: "Foreign", updatedAt: "2026-12-02T00:00:00Z" };
    await saveSession(foreign);
    // this tab saves its stale array (only knows session-1) — the foreign campaign must survive
    await saveSessions([session]);
    expect((await loadSessions()).map(({ id }) => id).sort()).toEqual(["foreign", "session-1"]);
  });

  it("round-trips interface settings, clamps text size, and defaults legacy generation toggles", () => {
    expect(loadUiConfig()).toEqual(DEFAULT_UI_CONFIG);
    const compact = { ...DEFAULT_UI_CONFIG, storyFontScale: 90, autoSceneImages: false, autoNarrationSpeech: true };
    saveUiConfig(compact);
    expect(loadUiConfig()).toEqual(compact);
    saveUiConfig({ ...DEFAULT_UI_CONFIG, storyFontScale: 180, autoCharacterPortraits: false });
    expect(loadUiConfig()).toEqual({ ...DEFAULT_UI_CONFIG, storyFontScale: 125, autoCharacterPortraits: false });
    items.set("litednd:ui", '{"storyFontScale":70}');
    expect(loadUiConfig()).toEqual({ ...DEFAULT_UI_CONFIG, storyFontScale: 85 });
    items.set("litednd:ui", '{"storyFontScale":"small"}');
    expect(() => loadUiConfig()).toThrow("Invalid saved interface configuration");
    items.set("litednd:ui", '{"storyFontScale":100,"autoSceneImages":"yes"}');
    expect(() => loadUiConfig()).toThrow("Invalid saved interface configuration");
  });

  it("round-trips the image style contract, drops blank text, and drops invalid values rather than failing", () => {
    const styled = { ...DEFAULT_UI_CONFIG, imageStyleContract: "Ink-wash woodcut prints, heavy black linework." };
    saveUiConfig(styled);
    expect(loadUiConfig()).toEqual(styled);
    saveUiConfig({ ...DEFAULT_UI_CONFIG, imageStyleContract: "   " });
    expect(loadUiConfig()).toEqual(DEFAULT_UI_CONFIG);
    // malformed or overlong style text is dropped, never fatal: a taste preference must not nuke interface settings
    items.set("litednd:ui", '{"storyFontScale":100,"imageStyleContract":42}');
    expect(loadUiConfig()).toEqual(DEFAULT_UI_CONFIG);
    items.set("litednd:ui", '{"storyFontScale":100,"imageStyleContract":"' + "x".repeat(4001) + '"}');
    expect(loadUiConfig()).toEqual(DEFAULT_UI_CONFIG);
  });

  it("surfaces inaccessible storage instead of reporting success", async () => {
    vi.stubGlobal("indexedDB", undefined);
    await expect(saveSessions([session])).rejects.toThrow();
    await expect(loadSessions()).rejects.toThrow();
  });

  it("fills new defaults into legacy and partial model settings without discarding custom IDs", () => {
    const legacy = {
      narrationModel: "custom-narrator",
      mechanicsModel: "gemini-3.5-flash-lite",
      decisionModel: "gemini-decision-1",
      imageModel: "gemini-3-pro-image",
    };
    items.set("litednd:models", JSON.stringify(legacy));
    expect(loadModelConfig()).toEqual({ ...DEFAULT_MODEL_CONFIG, ...legacy });
    items.set("litednd:models", '{"musicModel":"custom-music"}');
    expect(loadModelConfig()).toEqual({ ...DEFAULT_MODEL_CONFIG, musicModel: "custom-music" });
    items.set("litednd:models", '{"musicModel":""}');
    expect(() => loadModelConfig()).toThrow("Invalid saved model configuration");
  });

  it("round-trips thinking preferences, defaults legacy settings to auto, and rejects invalid levels", () => {
    expect(loadModelConfig()).toMatchObject({ narrationThinking: "auto", mechanicsThinking: "auto" });
    const models = { ...DEFAULT_MODEL_CONFIG, narrationThinking: "high" as const, mechanicsThinking: "low" as const, narratorVoice: "Kore" };
    saveModelConfig(models);
    expect(loadModelConfig()).toEqual(models);
    items.set("litednd:models", '{"narrationModel":"custom-narrator"}');
    expect(loadModelConfig()).toMatchObject({ narrationThinking: "auto", mechanicsThinking: "auto", narratorVoice: "Charon" });
    items.set("litednd:models", '{"narrationThinking":"maximum"}');
    expect(() => loadModelConfig()).toThrow("Invalid saved model configuration");
    items.set("litednd:models", '{"narratorVoice":" "}');
    expect(() => loadModelConfig()).toThrow("Invalid saved model configuration");
  });

  it("upserts and deletes images and audio from the fallback stores by ID", async () => {
    expect(await loadSceneImage("scene")).toBeNull();
    expect(await loadAudioAsset("theme")).toBeNull();
    await Promise.all([
      saveSceneImage("scene", "data:image/png;base64,AA=="),
      saveSceneImage("other", "data:image/png;base64,AQ=="),
      saveAudioAsset("theme", "data:audio/mpeg;base64,AA=="),
    ]);
    await saveSceneImage("scene", "data:image/png;base64,Ag==");
    expect(await loadSceneImage("scene")).toBe("data:image/png;base64,Ag==");
    expect(await loadAudioAsset("theme")).toBe("data:audio/mpeg;base64,AA==");
    await deleteSceneImages(["scene", "missing"]);
    await deleteAudioAssets(["theme"]);
    expect(await loadSceneImage("scene")).toBeNull();
    expect(await loadAudioAsset("theme")).toBeNull();
    expect(await loadSceneImage("other")).toBe("data:image/png;base64,AQ==");
    await deleteSceneImages(["other"]);
  });

  it("shares concurrent and repeated IndexedDB reads per image and invalidates on save and delete", async () => {
    const ids = ["ava", "sal", "eva"];
    const original = "data:image/png;base64,AA==";
    const updated = "data:image/png;base64,Ag==";
    await Promise.all(ids.map((id) => saveSceneImage(id, original)));
    const open = vi.spyOn(indexedDB, "open");
    const images = await Promise.all(Array.from({ length: 60 }, (_, index) => loadSceneImage(ids[index % ids.length])));
    expect(images).toEqual(Array(60).fill(original));
    expect(await Promise.all(ids.map(loadSceneImage))).toEqual([original, original, original]);
    expect(open).toHaveBeenCalledTimes(3);

    await saveSceneImage(ids[0], updated);
    open.mockClear();
    expect(await loadSceneImage(ids[0])).toBe(updated);
    expect(await loadSceneImage(ids[1])).toBe(original);
    expect(open).toHaveBeenCalledTimes(1);
    await deleteSceneImages(ids.slice(0, 2));
    open.mockClear();
    expect(await Promise.all(ids.map(loadSceneImage))).toEqual([null, null, original]);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("retries an image read after a transient IndexedDB failure", async () => {
    const image = "data:image/png;base64,AA==";
    await saveSceneImage("scene", image);
    const open = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => { throw new Error("temporarily unavailable"); });
    const results = await Promise.allSettled([loadSceneImage("scene"), loadSceneImage("scene")]);
    expect(results.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(await loadSceneImage("scene")).toBe(image);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("waits for a pending campaign write before pruning images", async () => {
    await saveSceneImage("old-scene", "data:image/png;base64,AA==");

    const write = saveSession(session);
    await deleteSceneImages(["old-scene"]);

    await write;
    expect(await loadSceneImage("old-scene")).toBeNull();
  });

  it("keeps images when the campaign write they depend on fails", async () => {
    await saveSceneImage("old-scene", "data:image/png;base64,AA==");
    const indexedDbBacking = indexedDB;
    vi.stubGlobal("indexedDB", {
      open(name: string, version?: number) {
        if (name !== "litednd-campaigns") return indexedDbBacking.open(name, version);
        const request = {
          error: new Error("campaign storage denied"),
          onerror: undefined as undefined | (() => void),
        };
        queueMicrotask(() => request.onerror?.());
        return request;
      },
    });

    const write = saveSession(session);
    await expect(deleteSceneImages(["old-scene"])).rejects.toThrow("Campaign changes could not be saved");
    await expect(write).rejects.toThrow("campaign storage denied");
    expect(await loadSceneImage("old-scene")).toBe("data:image/png;base64,AA==");
  });

  it("rejects duplicate inventory or character IDs in imported ledgers", async () => {
    const bundle = JSON.parse(await exportSessionBundle(session));
    bundle.session.characterFacts = [session.characterFacts[0], session.characterFacts[0]];
    await expect(importSessionBundle(JSON.stringify(bundle))).rejects.toThrow("Invalid LiteDnD save");

    const duplicateItemBundle = JSON.parse(await exportSessionBundle(session));
    duplicateItemBundle.session.ledger.inventory = [
      { id: "item_key", name: "key", quantity: 1, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 },
      { id: "item_key", name: "key copy", quantity: 1, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 },
    ];
    await expect(importSessionBundle(JSON.stringify(duplicateItemBundle))).rejects.toThrow("Invalid LiteDnD save");
  });

  it("surfaces IndexedDB failure rather than treating it as a missing image", async () => {
    vi.stubGlobal("indexedDB", {
      open() {
        const request = { onerror: () => {}, error: new Error("IndexedDB denied") };
        queueMicrotask(() => request.onerror());
        return request;
      },
    });
    await expect(loadSceneImage("scene")).rejects.toThrow("IndexedDB denied");
  });
});

it("does not access browser storage or retain images on the server", async () => {
  vi.stubGlobal("window", undefined);
  const open = vi.fn();
  vi.stubGlobal("indexedDB", { open });

  saveApiKey("fixture-not-a-real-key");
  saveModelConfig({ ...DEFAULT_MODEL_CONFIG, narrationModel: "alternate-model" });
  saveUiConfig({ ...DEFAULT_UI_CONFIG, storyFontScale: 90 });
  await saveSessions([session]);
  saveActiveSessionId(session.id);
  await saveSceneImage("scene", "data:image/png;base64,AA==");
  await deleteSceneImages(["scene"]);

  expect(loadApiKey()).toBeNull();
  expect(loadModelConfig()).toEqual(DEFAULT_MODEL_CONFIG);
  expect(loadUiConfig()).toEqual(DEFAULT_UI_CONFIG);
  expect(await loadSessions()).toEqual([]);
  expect(loadActiveSessionId()).toBeNull();
  expect(await loadSceneImage("scene")).toBeNull();
  expect(open).not.toHaveBeenCalled();
});
