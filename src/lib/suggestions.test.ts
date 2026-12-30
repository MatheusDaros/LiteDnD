import { describe, expect, it } from "vitest";
import { combineSuggestions, combinedSuggestionsForSource } from "./suggestions";

describe("combineSuggestions", () => {
  it("removes trailing punctuation, the leading player name, and lowercases the next action", () => {
    expect(combineSuggestions(
      { text: "Harry opens the gate.", kind: null },
      { text: "Harry Potter asks Luna to follow!", kind: "talk" },
      "Harry Potter",
    )).toEqual({ text: "Harry opens the gate, then asks Luna to follow!", kind: "talk" });
  });

  it("matches the first name case-insensitively and supports chaining", () => {
    const second = combineSuggestions(
      { text: "The lantern is lit.", kind: "talk" },
      { text: "HARRY walks to the door.", kind: null },
      "Harry Potter",
    );
    expect(second).toEqual({ text: "The lantern is lit, then walks to the door.", kind: "talk" });
    expect(combineSuggestions(second, { text: "Harry Potter knocks.", kind: "danger" }, "Harry Potter"))
      .toEqual({ text: "The lantern is lit, then walks to the door, then knocks.", kind: "danger" });
  });

  it("preserves unknown when either combined suggestion has not been classified", () => {
    expect(combineSuggestions(
      { text: "Harry opens the gate", kind: null },
      { text: "Harry asks Mara", kind: undefined },
      "Harry Potter",
    ).kind).toBeUndefined();
  });
});

describe("combinedSuggestionsForSource", () => {
  it("clears combinations when the source message or vector contents change", () => {
    const state = { messageId: "gm-1", vectorSignature: "first\nsecond", items: ["combined"] };
    expect(combinedSuggestionsForSource(state, "gm-1", "first\nsecond")).toEqual(["combined"]);
    expect(combinedSuggestionsForSource(state, "gm-2", "first\nsecond")).toEqual([]);
    expect(combinedSuggestionsForSource(state, "gm-1", "first\nedited")).toEqual([]);
  });
});
