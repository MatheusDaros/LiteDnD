import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyCampaignLedger, type GameSession } from "./types";

const session: GameSession = {
  id: "session-1",
  title: "At the pier",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  worldPrompt: "A coastal city.",
  characterPrompt: "A courier.",
  difficulty: "normal",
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

type StorageEventListener = (event: { key?: string | null }) => void;

function installBrowserHarness() {
  const items = new Map<string, string>();
  const storageListeners = new Set<StorageEventListener>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
    addEventListener: (type: string, listener: StorageEventListener) => {
      if (type === "storage") storageListeners.add(listener);
    },
    removeEventListener: (type: string, listener: StorageEventListener) => {
      if (type === "storage") storageListeners.delete(listener);
    },
  });
  vi.stubGlobal("indexedDB", new IDBFactory());
  return {
    items,
    dispatchStorage(event: { key?: string | null }) {
      for (const listener of storageListeners) listener(event);
    },
  };
}

async function importFreshStorage() {
  vi.resetModules();
  return import("./storage");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("campaign cross-tab synchronization", () => {
  it("writes a small localStorage pulse and reacts to it when BroadcastChannel is unavailable", async () => {
    const harness = installBrowserHarness();
    vi.stubGlobal("BroadcastChannel", undefined);
    const storage = await importFreshStorage();
    const listener = vi.fn();
    const unsubscribe = storage.subscribeCampaignChanges(listener);

    await storage.saveSession(session);

    const firstPulse = harness.items.get("litednd:campaign-sync");
    expect(firstPulse).toContain("\"source\"");
    expect(firstPulse).not.toContain(session.worldPrompt);
    await storage.saveSession({ ...session, updatedAt: "2026-12-02T00:00:00Z" });
    expect(harness.items.get("litednd:campaign-sync")).not.toBe(firstPulse);
    harness.dispatchStorage({ key: "litednd:campaign-sync" });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    harness.dispatchStorage({ key: "litednd:campaign-sync" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("broadcasts campaign changes and receives foreign-tab BroadcastChannel messages", async () => {
    installBrowserHarness();
    const storage = await importFreshStorage();
    const foreign = new BroadcastChannel("litednd:campaigns");
    const received = new Promise<MessageEvent>((resolve) => {
      foreign.addEventListener("message", resolve, { once: true });
    });

    try {
      await storage.saveSession(session);
      const message = await received;
      expect(message.data).toMatchObject({ source: expect.any(String) });

      const listener = vi.fn();
      const unsubscribe = storage.subscribeCampaignChanges(listener);
      foreign.postMessage({ source: "another-tab", at: Date.now() });
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      unsubscribe();
    } finally {
      foreign.close();
    }
  });
});
