export type DialoguePiece =
  | { kind: "text"; text: string }
  | { kind: "dialogue"; quote: string; speakerId?: string };

type CharacterPart = { text: string; characterId?: string };
type Matcher = (text: string) => CharacterPart[];

const quotePattern = /["“]([^"”\n]{1,1200})["”]/g;

function firstSpeaker(text: string, match: Matcher): string | undefined {
  return match(text).find((part) => part.characterId)?.characterId;
}

function lastSpeaker(text: string, match: Matcher): string | undefined {
  return match(text).filter((part) => part.characterId).at(-1)?.characterId;
}

export function parseDialogue(paragraph: string, match: Matcher): DialoguePiece[] {
  const quotes = [...paragraph.matchAll(quotePattern)].map((quote) => ({
    start: quote.index,
    end: quote.index + quote[0].length,
    text: quote[1].trim(),
  })).filter((quote) => quote.text);
  if (!quotes.length) return [{ kind: "text", text: paragraph }];

  const pieces: DialoguePiece[] = [];
  let cursor = 0;
  let continuingSpeaker: string | undefined;
  for (const [index, quote] of quotes.entries()) {
    if (quote.start > cursor) pieces.push({ kind: "text", text: paragraph.slice(cursor, quote.start) });
    const nextQuoteStart = quotes[index + 1]?.start ?? paragraph.length;
    const following = paragraph.slice(quote.end, Math.min(nextQuoteStart, quote.end + 120));
    const preceding = paragraph.slice(Math.max(0, quote.start - 100), quote.start);
    const speakerId = firstSpeaker(following, match) ?? lastSpeaker(preceding, match) ?? continuingSpeaker;
    continuingSpeaker = speakerId;
    pieces.push({ kind: "dialogue", quote: quote.text, speakerId });
    cursor = quote.end;
  }
  if (cursor < paragraph.length) pieces.push({ kind: "text", text: paragraph.slice(cursor) });
  return pieces;
}
