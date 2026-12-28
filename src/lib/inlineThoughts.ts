import type { CharacterFacts } from "./types";
import { createCharacterMatcher } from "./characterLinks";

export type ParsedInlineThought = { characterId: string; text: string; offset: number };

function insideSpeech(text: string): boolean {
  let depth = 0;
  for (const tag of text.matchAll(/<\s*\/?\s*speech\b[^>]*(?:>|$)/giu)) {
    depth += /^<\s*\//.test(tag[0]) ? -1 : 1;
  }
  return depth > 0;
}

export function extractInlineThoughts(text: string, characters: CharacterFacts[]): { prose: string; thoughts: ParsedInlineThought[] } {
  const thoughts: ParsedInlineThought[] = [];
  let prose = "";
  let cursor = 0;

  while (cursor < text.length) {
    const rest = text.slice(cursor);
    const opening = /<\s*thought\b[^>]*(?:>|$)/iu.exec(rest);
    const orphanClosing = /<\/\s*thought\s*>/iu.exec(rest);
    if (orphanClosing && (!opening || orphanClosing.index < opening.index)) {
      prose += rest.slice(0, orphanClosing.index);
      cursor += orphanClosing.index + orphanClosing[0].length;
      continue;
    }
    if (!opening) {
      prose += rest;
      break;
    }

    const start = cursor + opening.index;
    prose += text.slice(cursor, start);
    const bodyStart = start + opening[0].length;
    const closing = /<\/\s*thought\s*>/iu.exec(text.slice(bodyStart));
    if (!closing) break;
    const bodyEnd = bodyStart + closing.index;
    const name = /\bcharacter\s*=\s*"([^"]*)"/iu.exec(opening[0])?.[1];
    const matched = name ? createCharacterMatcher(characters)(name) : [];
    const id = matched.length === 1 && matched[0].text === name ? matched[0].characterId : undefined;
    const character = id && name ? characters.find((entry) => entry.id === id && entry.name === name && !entry.isPlayer) : undefined;
    const content = text.slice(bodyStart, bodyEnd).trim();
    if (character && content && !insideSpeech(text.slice(0, start))) {
      thoughts.push({ characterId: character.id, text: content, offset: prose.length });
    }
    cursor = bodyEnd + closing[0].length;
  }

  return { prose, thoughts };
}
