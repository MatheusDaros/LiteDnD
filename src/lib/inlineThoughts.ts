import type { CharacterFacts } from "./types";

export type ParsedInlineThought = { characterId: string; text: string; offset: number };
export type UnresolvedInlineThought = { name: string; text: string; offset: number };
type InlineThoughtOptions = { deferUnresolved?: boolean };
type ExtractedInlineThoughts = { prose: string; thoughts: ParsedInlineThought[] };

function insideSpeech(text: string): boolean {
  let depth = 0;
  for (const tag of text.matchAll(/<\s*\/?\s*speech\b[^>]*(?:>|$)/giu)) {
    depth += /^<\s*\//.test(tag[0]) ? -1 : 1;
  }
  return depth > 0;
}

export function extractInlineThoughts(text: string, characters: CharacterFacts[]): ExtractedInlineThoughts;
export function extractInlineThoughts(
  text: string,
  characters: CharacterFacts[],
  options: { deferUnresolved: true },
): ExtractedInlineThoughts & { unresolved: UnresolvedInlineThought[] };
export function extractInlineThoughts(
  text: string,
  characters: CharacterFacts[],
  options?: InlineThoughtOptions,
): ExtractedInlineThoughts | (ExtractedInlineThoughts & { unresolved: UnresolvedInlineThought[] }) {
  const thoughts: ParsedInlineThought[] = [];
  const unresolved: UnresolvedInlineThought[] = [];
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
        for (const thought of [...thoughts, ...unresolved]) {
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
    const normalizedName = name?.trim().toLowerCase();
    const matches = normalizedName
      ? characters.filter((entry) => entry.name.trim().toLowerCase() === normalizedName)
      : [];
    const character = matches.length === 1 ? matches[0] : undefined;
    const content = text.slice(bodyStart, bodyEnd).trim();
    if (content && !insideSpeech(text.slice(0, start))) {
      if (character && !character.isPlayer) {
        thoughts.push({ characterId: character.id, text: content, offset: prose.length });
      } else if (options?.deferUnresolved && name?.trim() && matches.length === 0) {
        unresolved.push({ name, text: content, offset: prose.length });
      }
    }
    cursor = bodyEnd + closing[0].length;
    pendingRemoval = true;
  }

  return options?.deferUnresolved ? { prose, thoughts, unresolved } : { prose, thoughts };
}
