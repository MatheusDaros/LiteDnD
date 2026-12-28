import { describe, expect, it } from "vitest";
import type { CharacterFacts } from "./types";
import { extractInlineThoughts } from "./inlineThoughts";

const characters: CharacterFacts[] = [
  { id: "pc", name: "Sabine", isPlayer: true, knownFacts: [], ignorantOf: [] },
  { id: "mara", name: "Mara Venn", knownFacts: [], ignorantOf: [] },
  { id: "oda", name: "Oda", knownFacts: [], ignorantOf: [] },
];

describe("inline NPC thought parsing", () => {
  it("leaves prose unchanged when no thought is present", () => {
    expect(extractInlineThoughts("Mara looks up.", characters)).toEqual({ prose: "Mara looks up.", thoughts: [] });
  });

  it("removes one thought and records its clean-prose offset", () => {
    expect(extractInlineThoughts("Mara looks up. <thought character=\"Mara Venn\">Not again.</thought> She turns away.", characters)).toEqual({
      prose: "Mara looks up.  She turns away.",
      thoughts: [{ characterId: "mara", text: "Not again.", offset: 15 }],
    });
  });

  it("keeps two thoughts at prose start and end in order", () => {
    expect(extractInlineThoughts("<thought character=\"Mara Venn\">First.</thought> Door opens. <thought character=\"Oda\">Last.</thought>", characters)).toEqual({
      prose: " Door opens. ",
      thoughts: [
        { characterId: "mara", text: "First.", offset: 0 },
        { characterId: "oda", text: "Last.", offset: 13 },
      ],
    });
  });

  it("drops an unclosed thought without losing earlier prose", () => {
    expect(extractInlineThoughts("Mara waits. <thought character=\"Mara Venn\">Never show this", characters)).toEqual({
      prose: "Mara waits. ",
      thoughts: [],
    });
  });

  it("strips thoughts from unknown names, the player, and speech while keeping surrounding prose", () => {
    expect(extractInlineThoughts([
      "Before. <thought character=\"Unknown\">Hidden.</thought>",
      "<thought character=\"Sabine\">Mine.</thought>",
      "<speech speaker=\"Mara Venn\">“<thought character=\"Mara Venn\">Hidden speech.</thought>Stay.”</speech> After.",
    ].join(" "), characters)).toEqual({
      prose: "Before.   <speech speaker=\"Mara Venn\">“Stay.”</speech> After.", thoughts: [],
    });
  });

  it("drops empty thoughts and malformed thought blocks but keeps clean prose", () => {
    expect(extractInlineThoughts("A <thought character=\"Mara Venn\"></thought> B <thought>Mystery.</thought> C", characters)).toEqual({
      prose: "A  B  C",
      thoughts: [],
    });
  });
});
