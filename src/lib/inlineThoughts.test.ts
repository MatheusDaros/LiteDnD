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
      prose: "Mara looks up. She turns away.",
      thoughts: [{ characterId: "mara", text: "Not again.", offset: 15 }],
    });
  });

  it("collapses a standalone thought's paragraph gap and keeps its boundary offset", () => {
    const result = extractInlineThoughts("First paragraph.\n\n<thought character=\"Mara Venn\">Not yet.</thought>\n\nSecond paragraph.", characters);
    expect(result).toEqual({
      prose: "First paragraph.\n\nSecond paragraph.",
      thoughts: [{ characterId: "mara", text: "Not yet.", offset: "First paragraph.\n\n".length }],
    });
  });

  it("keeps a single space around a mid-sentence thought", () => {
    const result = extractInlineThoughts("Mara waits <thought character=\"Mara Venn\">She is afraid.</thought> for the bell.", characters);
    expect(result).toEqual({
      prose: "Mara waits for the bell.",
      thoughts: [{ characterId: "mara", text: "She is afraid.", offset: "Mara waits ".length }],
    });
  });

  it("keeps thought offsets at prose start and end", () => {
    expect(extractInlineThoughts("<thought character=\"Mara Venn\">First.</thought>Door opens.", characters)).toEqual({
      prose: "Door opens.",
      thoughts: [{ characterId: "mara", text: "First.", offset: 0 }],
    });
    expect(extractInlineThoughts("Door closes.<thought character=\"Oda\">Last.</thought>", characters)).toEqual({
      prose: "Door closes.",
      thoughts: [{ characterId: "oda", text: "Last.", offset: "Door closes.".length }],
    });
  });

  it("keeps both offsets exact when two tags are removed from one sentence", () => {
    expect(extractInlineThoughts("A <thought character=\"Mara Venn\">First.</thought> <thought character=\"Oda\">Second.</thought> B.", characters)).toEqual({
      prose: "A B.",
      thoughts: [
        { characterId: "mara", text: "First.", offset: 2 },
        { characterId: "oda", text: "Second.", offset: 2 },
      ],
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
      prose: "Before. <speech speaker=\"Mara Venn\">“Stay.”</speech> After.", thoughts: [],
    });
  });

  it("drops empty thoughts and malformed thought blocks but keeps clean prose", () => {
    expect(extractInlineThoughts("A <thought character=\"Mara Venn\"></thought> B <thought>Mystery.</thought> C", characters)).toEqual({
      prose: "A B C",
      thoughts: [],
    });
  });

  it("defers valid unknown names with their visible-prose offsets when requested", () => {
    const result = extractInlineThoughts(
      "Start. <thought character=\"  Mirela  \">Gods below.</thought> End.",
      characters,
      { deferUnresolved: true },
    );
    expect(result.prose).toBe("Start. End.");
    expect(result.thoughts).toEqual([]);
    expect(result.unresolved).toEqual([{ name: "  Mirela  ", text: "Gods below.", offset: "Start. ".length }]);
  });

  it("does not defer a thought addressed to the player", () => {
    const result = extractInlineThoughts(
      '<thought character="Sabine">Mine.</thought>',
      characters,
      { deferUnresolved: true },
    );
    expect(result).toMatchObject({ prose: "", thoughts: [], unresolved: [] });
  });
});
