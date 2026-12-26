import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLocalApiKeyForSync } from "./apiKeySync";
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

  it("does not sync a stored key that has no update time", () => {
    items.set("litednd:apiKey", "untimed-key");

    expect(readLocalApiKeyForSync()).toBeUndefined();
    expect(items.has("litednd:apiKeyUpdatedAt")).toBe(false);
  });

  it("preserves remote timestamps and represents cleared keys explicitly", () => {
    saveApiKey("remote-key", "2026-12-18T00:00:00.000Z");
    expect(readLocalApiKeyForSync()).toEqual({ value: "remote-key", updatedAt: "2026-12-18T00:00:00.000Z" });

    saveApiKey(null, "2026-12-18T01:00:00.000Z");
    expect(readLocalApiKeyForSync()).toEqual({ value: null, updatedAt: "2026-12-18T01:00:00.000Z" });
  });
});
