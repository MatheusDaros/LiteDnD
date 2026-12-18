import { describe, expect, it } from "vitest";
import { resolveSavedApiKey } from "../lib/apiKeyDraft";

describe("resolveSavedApiKey", () => {
  it("preserves a key restored externally when the visible draft was never edited", () => {
    expect(resolveSavedApiKey("", "restored-key", false)).toBe("restored-key");
  });

  it("uses the edited draft instead of a stale initial value", () => {
    expect(resolveSavedApiKey("  edited-key  ", "restored-key", true)).toBe("edited-key");
  });
});
