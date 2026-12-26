import { expect, it } from "vitest";
import { createCharacterMatcher } from "./characterLinks";

it("reuses a roster's compiled matcher and rebuilds it for a replacement roster", () => {
  const roster = [{ id: "ava", name: "Ava St. James" }];
  const matcher = createCharacterMatcher(roster);
  expect(createCharacterMatcher(roster)).toBe(matcher);
  const renamed = createCharacterMatcher([{ ...roster[0], name: "Sam Ellis" }]);
  expect(renamed).not.toBe(matcher);
  expect(renamed("Sam")).toEqual([{ text: "Sam", characterId: "ava" }]);
  expect(renamed("Ava")).toEqual([{ text: "Ava" }]);
});

it("links longest names first and preserves spelling, punctuation, and non-matches", () => {
  const match = createCharacterMatcher([{ id: "sal", name: "Sal" }, { id: "ava", name: "Ava St. James" }]);
  const text = "The shop’s proprietor, SAL, sees Ava St. James. Ava greets Sal's guest, not Sally or salón.";
  const parts = match(text);
  expect(parts.filter((part) => part.characterId)).toEqual([
    { text: "SAL", characterId: "sal" },
    { text: "Ava St. James", characterId: "ava" },
    { text: "Ava", characterId: "ava" },
    { text: "Sal", characterId: "sal" },
  ]);
  expect(parts.map((part) => part.text).join("")).toBe(text);
});

it("skips ambiguous first names, duplicate names, blanks and names inside words", () => {
  const match = createCharacterMatcher([
    { id: "a", name: "Éva Long" }, { id: "b", name: "Éva Short" },
    { id: "c", name: "Sal" }, { id: "d", name: "SAL" }, { id: "e", name: " " },
  ]);
  expect(match("Éva greets Sal; éÉva Long")).toEqual([{ text: "Éva greets Sal; éÉva Long" }]);
  expect(match("Éva Short")).toEqual([{ text: "Éva Short", characterId: "b" }]);
  expect(createCharacterMatcher([])("Sal")).toEqual([{ text: "Sal" }]);
});

it("does not turn generic leading articles into first-name links", () => {
  const match = createCharacterMatcher([{ id: "dock", name: "the dockhand" }]);
  const parts = match("The dockhand waits while the rain falls.");
  expect(parts).toEqual([
    { text: "The dockhand", characterId: "dock" },
    { text: " waits while the rain falls." },
  ]);
});
