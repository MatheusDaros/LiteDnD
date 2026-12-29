import { describe, expect, it } from "vitest";
import { shouldReleaseSuggestionHold } from "./suggestionDrawer";

describe("shouldReleaseSuggestionHold", () => {
  it("keeps the drawer folded until the turn finishes", () => {
    expect(shouldReleaseSuggestionHold(false, false, false)).toBe(false);
    expect(shouldReleaseSuggestionHold(false, true, true)).toBe(false);
  });

  it("releases at finish when the thread cannot scroll", () => {
    expect(shouldReleaseSuggestionHold(true, false, false)).toBe(true);
  });

  it("requires a user return to the bottom when the thread scrolls", () => {
    expect(shouldReleaseSuggestionHold(true, true, false)).toBe(false);
    expect(shouldReleaseSuggestionHold(true, true, true)).toBe(true);
  });
});
