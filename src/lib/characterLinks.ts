import type { CharacterFacts } from "./types";

type CharacterPart = { text: string; characterId?: string };
type Matcher = (text: string) => CharacterPart[];
type Roster = readonly Pick<CharacterFacts, "id" | "name">[];

const genericFirstNames = new Set(["a", "an", "the"]);
const matchers = new WeakMap<Roster, Matcher>();

export function createCharacterMatcher(characters: Roster): Matcher {
  const cached = matchers.get(characters);
  if (cached) return cached;
  const matcher = compileMatcher(characters);
  matchers.set(characters, matcher);
  return matcher;
}

function compileMatcher(characters: Roster): Matcher {
  const fullNames = new Map<string, Set<string>>();
  const firstNames = new Map<string, Set<string>>();
  function add(names: Map<string, Set<string>>, name: string, id: string) {
    const ids = names.get(name) ?? new Set<string>();
    ids.add(id);
    names.set(name, ids);
  }
  for (const { id, name } of characters) {
    const fullName = name.trim().toLowerCase();
    if (!fullName) continue;
    add(fullNames, fullName, id);
    const firstName = fullName.split(/\s+/)[0];
    if (!genericFirstNames.has(firstName)) add(firstNames, firstName, id);
  }

  const links = new Map<string, string>();
  for (const names of [fullNames, firstNames]) {
    for (const [name, ids] of names) {
      if (ids.size !== 1 || (names === firstNames && fullNames.has(name))) continue;
      links.set(name, [...ids][0]);
    }
  }
  if (!links.size) return (text: string): CharacterPart[] => [{ text }];
  const pattern = [...links.keys()].sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&")).join("|");
  const matcher = new RegExp("(?<![\\p{L}\\p{M}\\p{N}_])(?:" + pattern + ")(?![\\p{L}\\p{M}\\p{N}_])", "giu");

  return (text: string): CharacterPart[] => {
    const parts: CharacterPart[] = [];
    let cursor = 0;
    for (const match of text.matchAll(matcher)) {
      const name = match[0];
      const characterId = links.get(name.toLowerCase());
      if (!characterId) continue;
      if (cursor < match.index) parts.push({ text: text.slice(cursor, match.index) });
      parts.push({ text: name, characterId });
      cursor = match.index + name.length;
    }
    if (cursor < text.length || !parts.length) parts.push({ text: text.slice(cursor) });
    return parts;
  };
}
