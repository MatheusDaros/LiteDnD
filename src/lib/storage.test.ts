import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteSceneImages,
  loadActiveSessionId,
  loadApiKey,
  loadModelConfig,
  loadSceneImage,
  loadSessions,
  saveActiveSessionId,
  saveApiKey,
  saveModelConfig,
  saveSceneImage,
  saveSessions,
} from "./storage";
import { DEFAULT_MODEL_CONFIG, type GameSession } from "./types";

const session: GameSession = {
  id: "session-1",
  title: "At the pier",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  worldPrompt: "A coastal city.",
  characterPrompt: "A courier.",
  chapters: [],
  activeMessages: [],
  characterFacts: [],
  visualContinuityLedger: "",
  currentSceneLabel: "",
  pendingCompression: null,
  turnCount: 0,
  recentSceneImageIds: [],
};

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
    vi.stubGlobal("indexedDB", undefined);
  });

  it("round-trips and clears keys and active session IDs", () => {
    expect(loadApiKey()).toBeNull();
    expect(loadActiveSessionId()).toBeNull();

    saveApiKey("fixture-not-a-real-key");
    saveActiveSessionId(session.id);
    expect(items.get("litednd:apiKey")).toBe("fixture-not-a-real-key");
    expect(items.get("litednd:activeSessionId")).toBe(session.id);
    expect(loadApiKey()).toBe("fixture-not-a-real-key");
    expect(loadActiveSessionId()).toBe(session.id);

    saveApiKey(null);
    saveActiveSessionId(null);
    expect(loadApiKey()).toBeNull();
    expect(loadActiveSessionId()).toBeNull();
  });

  it("round-trips and replaces models and session snapshots", () => {
    expect(loadModelConfig()).toEqual(DEFAULT_MODEL_CONFIG);
    expect(loadSessions()).toEqual([]);

    const models = { ...DEFAULT_MODEL_CONFIG, narrationModel: "alternate-model" };
    saveModelConfig(models);
    saveSessions([session]);
    expect(loadModelConfig()).toEqual(models);
    expect(loadSessions()).toEqual([session]);
    expect(items.has("litednd:models")).toBe(true);
    expect(items.has("litednd:sessions")).toBe(true);

    saveSessions([{ ...session, title: "New title" }]);
    expect(loadSessions()).toEqual([{ ...session, title: "New title" }]);

    saveModelConfig(null);
    saveSessions([]);
    expect(loadModelConfig()).toEqual(DEFAULT_MODEL_CONFIG);
    expect(loadSessions()).toEqual([]);
  });

  it("distinguishes corrupt or inaccessible storage from an empty session list", () => {
    items.set("litednd:sessions", "[");
    expect(() => loadSessions()).toThrow();
    items.set("litednd:sessions", "{}");
    expect(() => loadSessions()).toThrow("Invalid saved sessions");
    vi.stubGlobal("window", {
      get localStorage() { throw new Error("Storage denied"); },
    });
    expect(() => saveSessions([session])).toThrow("Storage denied");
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

  it("upserts and deletes images from the fallback store by ID", async () => {
    expect(await loadSceneImage("scene")).toBeNull();
    await Promise.all([
      saveSceneImage("scene", "data:image/png;base64,AA=="),
      saveSceneImage("other", "data:image/png;base64,AQ=="),
    ]);
    await saveSceneImage("scene", "data:image/png;base64,Ag==");
    expect(await loadSceneImage("scene")).toBe("data:image/png;base64,Ag==");
    await deleteSceneImages(["scene", "missing"]);
    expect(await loadSceneImage("scene")).toBeNull();
    expect(await loadSceneImage("other")).toBe("data:image/png;base64,AQ==");
    await deleteSceneImages(["other"]);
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
  saveSessions([session]);
  saveActiveSessionId(session.id);
  await saveSceneImage("scene", "data:image/png;base64,AA==");
  await deleteSceneImages(["scene"]);

  expect(loadApiKey()).toBeNull();
  expect(loadModelConfig()).toEqual(DEFAULT_MODEL_CONFIG);
  expect(loadSessions()).toEqual([]);
  expect(loadActiveSessionId()).toBeNull();
  expect(await loadSceneImage("scene")).toBeNull();
  expect(open).not.toHaveBeenCalled();
});
