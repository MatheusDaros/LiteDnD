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
  let pendingRemoval = false;
  const appendVisible = (part: string) => {
    if (!part) return;
    if (pendingRemoval) {
      const left = /[\t \r\n]+$/u.exec(prose)?.[0] ?? "";
      const right = /^[\t \r\n]+/u.exec(part)?.[0] ?? "";
      const gap = left + right;
      if (gap) {
        const boundaryStart = prose.length - left.length;
        const previousEnd = prose.length;
        const leftNewlines = (left.match(/\n/gu) ?? []).length;
        const newlineCount = (gap.match(/\n/gu) ?? []).length;
        const replacement = newlineCount ? "\n".repeat(Math.min(newlineCount, 2)) : " ";
        const thoughtOffset = boundaryStart + (newlineCount
          ? Math.min(leftNewlines, replacement.length)
          : left ? 1 : 0);
        prose = prose.slice(0, boundaryStart) + replacement;
        for (const thought of thoughts) {
          if (thought.offset > boundaryStart && thought.offset <= previousEnd) thought.offset = thoughtOffset;
        }
        part = part.slice(right.length);
      }
      pendingRemoval = false;
    }
    prose += part;
  };

  while (cursor < text.length) {
    const rest = text.slice(cursor);
    const opening = /<\s*thought\b[^>]*(?:>|$)/iu.exec(rest);
    const orphanClosing = /<\/\s*thought\s*>/iu.exec(rest);
    if (orphanClosing && (!opening || orphanClosing.index < opening.index)) {
      appendVisible(rest.slice(0, orphanClosing.index));
      cursor += orphanClosing.index + orphanClosing[0].length;
      pendingRemoval = true;
      continue;
    }
    if (!opening) {
      appendVisible(rest);
      break;
    }

    const start = cursor + opening.index;
    appendVisible(text.slice(cursor, start));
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
    pendingRemoval = true;
  }

  return { prose, thoughts };
}
