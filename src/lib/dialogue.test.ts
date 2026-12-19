import { describe, expect, it } from "vitest";
import { createCharacterMatcher } from "./characterLinks";
import { parseDialogue } from "./dialogue";

const match = createCharacterMatcher([
  { id: "draconia", name: "Draconia Malfoy" },
  { id: "harry", name: "Harry Potter" },
]);

describe("parseDialogue", () => {
  it("splits quoted speech and attributes it from a following dialogue tag", () => {
    expect(parseDialogue('"Honestly, Potter," Draconia says, cutting through the corridor.', match)).toEqual([
      { kind: "dialogue", quote: "Honestly, Potter,", speakerId: "draconia" },
      { kind: "text", text: " Draconia says, cutting through the corridor." },
    ]);
  });

  it("uses the nearest preceding speaker for continuation quotes", () => {
    const pieces = parseDialogue('Draconia smiles. "Honestly, Potter." Her eyes narrow. "Still lost?"', match);
    expect(pieces.filter((piece) => piece.kind === "dialogue")).toEqual([
      { kind: "dialogue", quote: "Honestly, Potter.", speakerId: "draconia" },
      { kind: "dialogue", quote: "Still lost?", speakerId: "draconia" },
    ]);
  });

  it("keeps an explicit preceding speaker when another character acts afterward", () => {
    expect(parseDialogue('Draconia says, "Honestly." Harry frowns.', match)).toEqual([
      { kind: "text", text: "Draconia says, " },
      { kind: "dialogue", quote: "Honestly.", speakerId: "draconia" },
      { kind: "text", text: " Harry frowns." },
    ]);
  });

  it("attributes trailing warning tags to the named speaker", () => {
    expect(parseDialogue('"Stay back." Harry warns.', match)).toEqual([
      { kind: "dialogue", quote: "Stay back.", speakerId: "harry" },
      { kind: "text", text: " Harry warns." },
    ]);
  });

  it("does not treat an unrelated following action as a dialogue tag", () => {
    expect(parseDialogue('"Honestly." Harry frowns.', match)).toEqual([
      { kind: "dialogue", quote: "Honestly.", speakerId: undefined },
      { kind: "text", text: " Harry frowns." },
    ]);
  });

  it("continues the same speaker across a long action beat", () => {
    const action = " She crosses the corridor slowly, adjusting her cuffs and studying every portrait while footsteps echo behind her.".repeat(2);
    const pieces = parseDialogue(`"Honestly, Potter," Draconia says.${action} "Still lost?"`, match);
    expect(pieces.filter((piece) => piece.kind === "dialogue").at(-1)).toEqual({
      kind: "dialogue", quote: "Still lost?", speakerId: "draconia",
    });
  });

  it("leaves unquoted narration and unknown speakers honest", () => {
    expect(parseDialogue("Rain hits the windows.", match)).toEqual([{ kind: "text", text: "Rain hits the windows." }]);
    expect(parseDialogue('"Who is there?" echoes through the empty hall.', match)).toEqual([
      { kind: "dialogue", quote: "Who is there?", speakerId: undefined },
      { kind: "text", text: " echoes through the empty hall." },
    ]);
  });
});
