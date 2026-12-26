import { describe, expect, it } from "vitest";
import { speakerOf } from "./speaker";

const people = [{ name: "Serah Vale" }, { name: "Dockmaster Orsin" }, { name: "Conceição" }];

describe("speakerOf", () => {
  it.each([
    ["SERAH: Not me.", { name: "Serah Vale", words: "Not me." }],
    ["SERAH Vale: Not me.", { name: "Serah Vale", words: "Not me." }],
    ["Serah Vale: Not me.", { name: "Serah Vale", words: "Not me." }],
    ["CONCEIÇÃO: Entre.", { name: "Conceição", words: "Entre." }],
    ["SERAH", { name: "Serah Vale", words: "" }],
    ["OLD GUARD: Halt!", { name: "Old Guard", words: "Halt!" }],
    ["YOU: Who rang it?", { name: "You", words: "Who rang it?" }],
  ])("reads %s", (line, speaker) => expect(speakerOf(line, people)).toEqual(speaker));

  it.each(["She said this: nothing.", "Remember: the tide.", "Serah", "RUN", "Not me."])("leaves %s as spoken text", (line) => {
    expect(speakerOf(line, people)).toBeNull();
  });
});
