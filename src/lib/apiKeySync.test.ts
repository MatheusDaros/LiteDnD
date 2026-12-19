import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advanceLocalApiKeyPastSynced, readLocalApiKeyForSync, resolveSyncedApiKey } from "./apiKeySync";
import { saveApiKey } from "./storage";

const items = new Map<string, string>();

afterEach(() => vi.unstubAllGlobals());

describe("local API key sync state", () => {
  beforeEach(() => {
    items.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
  });

  it("migrates a legacy browser key once with a stable timestamp", () => {
    items.set("litednd:apiKey", " legacy-key ");

    const first = readLocalApiKeyForSync();
    expect(first?.value).toBe("legacy-key");
    expect(first?.updatedAt).toBe("1970-01-01T00:00:00.000Z");

    const second = readLocalApiKeyForSync();
    expect(second).toEqual(first);
  });

  it("preserves remote timestamps and represents cleared keys explicitly", () => {
    saveApiKey("remote-key", "2026-12-18T00:00:00.000Z");
    expect(readLocalApiKeyForSync()).toEqual({ value: "remote-key", updatedAt: "2026-12-18T00:00:00.000Z" });

    saveApiKey(null, "2026-12-18T01:00:00.000Z");
    expect(readLocalApiKeyForSync()).toEqual({ value: null, updatedAt: "2026-12-18T01:00:00.000Z" });
  });

  it("does not apply a remote key over a local edit completed during sync", () => {
    const before = { value: "before-key", updatedAt: "2026-12-18T00:00:00.000Z" };
    const current = { value: "edited-key", updatedAt: "2026-12-18T01:00:00.000Z" };
    const remote = { value: "remote-key", updatedAt: "2026-12-18T02:00:00.000Z" };

    expect(resolveSyncedApiKey(before, current, remote)).toBe("local-changed");
    expect(resolveSyncedApiKey(before, before, remote)).toBe("apply-remote");
    expect(resolveSyncedApiKey(before, before, before)).toBe("up-to-date");
    expect(resolveSyncedApiKey(undefined, undefined, undefined)).toBe("no-key");
  });

  it("advances a concurrent local edit past a future-dated synced key", () => {
    saveApiKey("edited-key", "2026-12-18T01:00:00.000Z");
    const current = readLocalApiKeyForSync();

    const advanced = advanceLocalApiKeyPastSynced(current, {
      value: "remote-key",
      updatedAt: "2999-01-01T00:00:00.000Z",
    });

    expect(advanced).toEqual({ value: "edited-key", updatedAt: "2999-01-01T00:00:00.001Z" });
    expect(readLocalApiKeyForSync()).toEqual(advanced);
    expect(advanceLocalApiKeyPastSynced(advanced, {
      value: "remote-key",
      updatedAt: "2999-01-01T00:00:00.000Z",
    })).toEqual(advanced);
  });
});
