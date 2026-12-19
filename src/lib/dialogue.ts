export type DialoguePiece =
  | { kind: "text"; text: string }
  | { kind: "dialogue"; quote: string; speakerId?: string; speaker?: string; emotion?: string; tone?: string };

type CharacterPart = { text: string; characterId?: string };
type Matcher = (text: string) => CharacterPart[];

const quotePattern = /(?:<\s*speech\s+([^>]*?)\s*>\s*)?["“]([^"”\n]{1,1200})["”]/giu;
const orphanSpeechTagPattern = /<\/?\s*speech\b[^>]*(?:>|$)/giu;

const speechVerbs = [
  "says", "said", "tells", "told", "asks", "asked", "answers", "answered", "replies", "replied",
  "whispers", "whispered", "murmurs", "murmured", "mutters", "muttered", "shouts", "shouted",
  "cries", "cried", "exclaims", "exclaimed", "snaps", "snapped", "continues", "continued",
  "adds", "added", "calls", "called", "insists", "insisted", "interrupts", "interrupted",
  "declares", "declared", "warns", "warned", "urges", "urged", "orders", "ordered", "commands", "commanded",
  "demands", "demanded", "offers", "offered", "suggests", "suggested", "objects", "objected",
  "protests", "protested", "admits", "admitted", "promises", "promised", "growls", "growled", "hisses", "hissed",
].join("|");
const speechVerbAfter = new RegExp(`^\\s*[,.]?\\s*(?:[\\p{L}\\p{M}'-]+\\s+){0,4}(?:${speechVerbs})\\b`, "iu");
const speechVerbBefore = new RegExp(`(?:${speechVerbs})\\s*$`, "iu");

function explicitSpeakers(text: string, match: Matcher): string[] {
  const parts = match(text);
  const speakers: string[] = [];
  for (const [index, part] of parts.entries()) {
    if (!part.characterId) continue;
    const before = parts.slice(0, index).map(({ text: partText }) => partText).join("");
    const after = parts.slice(index + 1).map(({ text: partText }) => partText).join("");
    if (speechVerbBefore.test(before) || speechVerbAfter.test(after) || /^\s*:/.test(after)) speakers.push(part.characterId);
  }
  return speakers;
}

function lastSpeaker(text: string, match: Matcher): string | undefined {
  return match(text).filter((part) => part.characterId).at(-1)?.characterId;
}

function speechAttributes(markup: string | undefined): Record<string, string> {
  const attributes: Record<string, string> = {};
  if (!markup) return attributes;
  for (const attribute of markup.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)) {
    attributes[attribute[1].toLowerCase()] = attribute[2].trim();
  }
  return attributes;
}

function taggedSpeakerId(speaker: string | undefined, match: Matcher): string | undefined {
  if (!speaker) return undefined;
  const ids = new Set(match(speaker).flatMap((part) => part.characterId ? [part.characterId] : []));
  return ids.size === 1 ? [...ids][0] : undefined;
}

function pushText(pieces: DialoguePiece[], text: string) {
  const visible = text.replace(orphanSpeechTagPattern, "");
  if (visible) pieces.push({ kind: "text", text: visible });
}

export function stripDialogueMarkup(text: string): string {
  return text.replace(orphanSpeechTagPattern, "");
}

export function parseDialogue(paragraph: string, match: Matcher): DialoguePiece[] {
  const quotes = [...paragraph.matchAll(quotePattern)].map((quote) => {
    const attributes = speechAttributes(quote[1]);
    return {
      start: quote.index,
      end: quote.index + quote[0].length,
      text: quote[2].trim(),
      tagged: quote[1] !== undefined,
      speaker: attributes.speaker || undefined,
      emotion: attributes.emotion || undefined,
      tone: attributes.tone || undefined,
    };
  }).filter((quote) => quote.text);
  if (!quotes.length) {
    const visible = stripDialogueMarkup(paragraph);
    return visible === paragraph ? [{ kind: "text", text: paragraph }] : [{ kind: "text", text: visible }];
  }

  const pieces: DialoguePiece[] = [];
  let cursor = 0;
  let continuingSpeaker: string | undefined;
  for (const [index, quote] of quotes.entries()) {
    if (quote.start > cursor) pushText(pieces, paragraph.slice(cursor, quote.start));
    const nextQuoteStart = quotes[index + 1]?.start ?? paragraph.length;
    const following = paragraph.slice(quote.end, Math.min(nextQuoteStart, quote.end + 120));
    const preceding = paragraph.slice(Math.max(0, quote.start - 100), quote.start);
    const speakerId = quote.tagged
      ? taggedSpeakerId(quote.speaker, match)
      : explicitSpeakers(following, match)[0] ?? explicitSpeakers(preceding, match).at(-1) ?? lastSpeaker(preceding, match) ?? continuingSpeaker;
    continuingSpeaker = speakerId;
    pieces.push({ kind: "dialogue", quote: quote.text, speakerId, speaker: quote.speaker, emotion: quote.emotion, tone: quote.tone });
    cursor = quote.end;
  }
  if (cursor < paragraph.length) pushText(pieces, paragraph.slice(cursor));
  return pieces;
}
