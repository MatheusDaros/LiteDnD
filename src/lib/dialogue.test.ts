import { describe, expect, it } from "vitest";
import { createCharacterMatcher } from "./characterLinks";
import { parseDialogue, splitDialogueActions } from "./dialogue";

const match = createCharacterMatcher([
  { id: "draconia", name: "Draconia Malfoy" },
  { id: "harry", name: "Harry Potter" },
  { id: "sato", name: "Mr. Sato" },
  { id: "terry", name: "Terry Buster" },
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

  it("uses hidden speech metadata and removes it from visible narration", () => {
    expect(parseDialogue('Mr. Sato gives Terry a nod. <speech speaker="Mr. Sato" emotion="weary" tone="warm">"You\'re Buster. Take the empty seat."', match)).toEqual([
      { kind: "text", text: "Mr. Sato gives Terry a nod. " },
      { kind: "dialogue", quote: "You're Buster. Take the empty seat.", speakerId: "sato", speaker: "Mr. Sato", emotion: "weary", tone: "warm" },
    ]);
  });

  it("hides incomplete speech markup while narration is still streaming", () => {
    expect(parseDialogue('Mr. Sato waits. <speech speaker="Mr. Sa', match)).toEqual([
      { kind: "text", text: "Mr. Sato waits. " },
    ]);
    expect(parseDialogue('Mr. Sato waits. <speech speaker="Mr. Sato" emotion="weary"', match)).toEqual([
      { kind: "text", text: "Mr. Sato waits. " },
    ]);
  });

  it("keeps multiline tagged dialogue together without exposing metadata", () => {
    expect(parseDialogue('<speech speaker="Mr. Sato" emotion="weary" tone="warm">"You\'re Buster.\nTake the empty seat."', match)).toEqual([
      { kind: "dialogue", quote: "You're Buster.\nTake the empty seat.", speakerId: "sato", speaker: "Mr. Sato", emotion: "weary", tone: "warm" },
    ]);
  });

  it("does not treat an inch mark before tagged speech as the opening dialogue quote", () => {
    expect(parseDialogue('He stands 6\'2" in his boots.\n<speech speaker="Mr. Sato">"We move at dusk."', match)).toEqual([
      { kind: "text", text: "He stands 6'2\" in his boots.\n" },
      { kind: "dialogue", quote: "We move at dusk.", speakerId: "sato", speaker: "Mr. Sato" },
    ]);
  });

  it("does not pair inch marks across tagged speech", () => {
    expect(parseDialogue('He stands 6\'2" before the rain.\n<speech speaker="Mr. Sato">"We move at dusk."\nShe is 5\'4" after him.', match)).toEqual([
      { kind: "text", text: "He stands 6'2\" before the rain.\n" },
      { kind: "dialogue", quote: "We move at dusk.", speakerId: "sato", speaker: "Mr. Sato" },
      { kind: "text", text: "\nShe is 5'4\" after him." },
    ]);
  });

  it("ignores a measurement quote when pairing legacy untagged dialogue", () => {
    expect(parseDialogue('He stands 6\'2" in his boots. "We move at dusk."', match)).toEqual([
      { kind: "text", text: "He stands 6'2\" in his boots. " },
      { kind: "dialogue", quote: "We move at dusk.", speakerId: undefined },
    ]);
  });

  it("keeps nested tagged speech inside the outer quote without exposing metadata", () => {
    expect(parseDialogue('<speech speaker="Narrator">“He repeats <speech speaker="Mr. Sato">"Run now!" before running.”', match)).toEqual([
      { kind: "dialogue", quote: 'He repeats "Run now!" before running.', speakerId: undefined, speaker: "Narrator" },
    ]);
    expect(parseDialogue('<speech speaker="Mr. Sato">"He repeats <speech speaker="Mr. Sato">"Run now!" before running."', match)).toEqual([
      { kind: "dialogue", quote: 'He repeats "Run now!" before running.', speakerId: "sato", speaker: "Mr. Sato" },
    ]);
  });

  it("keeps measurement marks inside tagged dialogue", () => {
    expect(parseDialogue('<speech speaker="Mr. Sato">“He is 6\'2" tall.”', match)).toEqual([
      { kind: "dialogue", quote: "He is 6'2\" tall.", speakerId: "sato", speaker: "Mr. Sato" },
    ]);
    expect(parseDialogue('<speech speaker="Mr. Sato">"He is 6\'2" tall."</speech>', match)).toEqual([
      { kind: "dialogue", quote: "He is 6'2\" tall.", speakerId: "sato", speaker: "Mr. Sato" },
    ]);
    expect(parseDialogue('<speech speaker="Mr. Sato">“He is 6\'2"” <speech speaker="Mr. Sato">“We leave.”', match)).toEqual([
      { kind: "dialogue", quote: "He is 6'2\"", speakerId: "sato", speaker: "Mr. Sato" },
      { kind: "text", text: " " },
      { kind: "dialogue", quote: "We leave.", speakerId: "sato", speaker: "Mr. Sato" },
    ]);
  });

  it("closes straight tagged dialogue ending in a digit before later prose", () => {
    expect(parseDialogue('<speech speaker="Mr. Sato">"The code is 42" He nods. "Meanwhile" Mara watches.', match)).toEqual([
      { kind: "dialogue", quote: "The code is 42", speakerId: "sato", speaker: "Mr. Sato" },
      { kind: "text", text: " He nods. " },
      { kind: "dialogue", quote: "Meanwhile", speakerId: "sato", speaker: undefined },
      { kind: "text", text: " Mara watches." },
    ]);
    expect(parseDialogue('<speech speaker="Mr. Sato">"The code is 42"</speech> He nods.', match)).toEqual([
      { kind: "dialogue", quote: "The code is 42", speakerId: "sato", speaker: "Mr. Sato" },
      { kind: "text", text: " He nods." },
    ]);
  });

  it("uses paired speech tags to preserve nested straight quotes", () => {
    expect(parseDialogue('<speech speaker="Mr. Sato">"He repeats <speech speaker="Mr. Sato">"Run now!"</speech> before running."</speech>', match)).toEqual([
      { kind: "dialogue", quote: 'He repeats "Run now!" before running.', speakerId: "sato", speaker: "Mr. Sato" },
    ]);
  });

  it("keeps nested dialogue with a missing inner closing tag inside the outer speech", () => {
    expect(parseDialogue('<speech speaker="Mr. Sato">"Terry says <speech speaker="Terry Buster">"run now" before he moves."</speech>', match)).toEqual([
      { kind: "dialogue", quote: 'Terry says "run now" before he moves.', speakerId: "sato", speaker: "Mr. Sato" },
    ]);
  });

  it("keeps untagged nested quotes inside explicitly closed speech", () => {
    expect(parseDialogue('<speech speaker="Mr. Sato">"He says "hello" to me."</speech>', match)).toEqual([
      { kind: "dialogue", quote: 'He says "hello" to me.', speakerId: "sato", speaker: "Mr. Sato" },
    ]);
  });

  it("does not let later streaming speech consume an earlier explicit close", () => {
    const pieces = parseDialogue('<speech speaker="Mr. Sato">"He is 6\'2" tall."</speech>\n<speech speaker="Terry Buster">"Hi', match);
    expect(pieces[0]).toMatchObject({ kind: "dialogue", quote: "He is 6'2\" tall.", speakerId: "sato" });
  });

  it("does not attribute relational speaker descriptions to the named character", () => {
    const mystery = createCharacterMatcher([{ id: "mara", name: "Mara Vale" }]);
    expect(parseDialogue('<speech speaker="Mara Vale’s brother">"She is not here."', mystery)).toEqual([
      { kind: "dialogue", quote: "She is not here.", speakerId: undefined, speaker: "Mara Vale’s brother" },
    ]);
  });

  it("does not fall back to nearby names when explicit speech metadata names an unknown speaker", () => {
    expect(parseDialogue('Terry waits. <speech speaker="A stranger">"Hello."', match)).toEqual([
      { kind: "text", text: "Terry waits. " },
      { kind: "dialogue", quote: "Hello.", speakerId: undefined, speaker: "A stranger" },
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

describe("dialogue narration", () => {
  it("keeps an ordinary speaker line intact", () => {
    expect(splitDialogueActions("MALFOID: Your timing is inconvenient.")).toEqual([
      { kind: "speech", text: "MALFOID: Your timing is inconvenient." },
    ]);
  });

  it("separates asterisk-delimited narration from surrounding speech", () => {
    expect(splitDialogueActions("MALFOID: *She glances at the stairs.* Then stop wasting time.")).toEqual([
      { kind: "narration", text: "She glances at the stairs." },
      { kind: "speech", speaker: "MALFOID", text: "Then stop wasting time." },
    ]);
  });

  it("renders a line containing only narration as a separate narration block", () => {
    expect(splitDialogueActions("MALFOID: *She glances at the stairs.*")).toEqual([
      { kind: "narration", text: "She glances at the stairs." },
    ]);
  });

  it("leaves an unclosed asterisk in the original speech line", () => {
    expect(splitDialogueActions("MALFOID: *She glances at the stairs.")).toEqual([
      { kind: "speech", text: "MALFOID: *She glances at the stairs." },
    ]);
  });

  it("keeps colons inside an action from becoming a speaker label", () => {
    expect(splitDialogueActions('*She reads the note: "Midnight."*')).toEqual([
      { kind: "narration", text: 'She reads the note: "Midnight."' },
    ]);
  });
});
