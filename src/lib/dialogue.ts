export type DialoguePiece =
  | { kind: "text"; text: string }
  | { kind: "dialogue"; quote: string; speakerId?: string; speaker?: string; emotion?: string; tone?: string };

type CharacterPart = { text: string; characterId?: string };
type Matcher = (text: string) => CharacterPart[];
type SpeechTag = { start: number; end: number; attributes: Record<string, string> };

const speechTagPattern = /<\s*speech\b([^>]*)(?:>|$)/giu;
const orphanSpeechTagPattern = /<\/?\s*speech\b[^>]*(?:>|$)/giu;
const quotePattern = /["“]([^"”]{1,1200})["”]/giu;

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
  const name = speaker?.trim();
  if (!name) return undefined;
  const parts = match(name).filter((part) => part.text);
  return parts.length === 1 && parts[0].text === name ? parts[0].characterId : undefined;
}

function pushText(pieces: DialoguePiece[], text: string) {
  const visible = text.replace(orphanSpeechTagPattern, "");
  if (visible) pieces.push({ kind: "text", text: visible });
}

export function stripDialogueMarkup(text: string): string {
  return text.replace(orphanSpeechTagPattern, "");
}

function speechTags(paragraph: string): SpeechTag[] {
  return [...paragraph.matchAll(speechTagPattern)].map((tag) => ({
    start: tag.index,
    end: tag.index + tag[0].length,
    attributes: speechAttributes(tag[1]),
  }));
}

function blankSpeechTags(paragraph: string, tags: SpeechTag[]): string {
  let blanked = "";
  let cursor = 0;
  for (const tag of tags) {
    blanked += paragraph.slice(cursor, tag.start) + " ".repeat(tag.end - tag.start);
    cursor = tag.end;
  }
  return blanked + paragraph.slice(cursor);
}

function tagForQuote(tags: SpeechTag[], blanked: string, quoteStart: number): SpeechTag | undefined {
  const tag = tags.filter(({ end }) => end <= quoteStart).at(-1);
  return tag && blanked.slice(tag.end, quoteStart).trim() === "" ? tag : undefined;
}

export function parseDialogue(paragraph: string, match: Matcher): DialoguePiece[] {
  const tags = speechTags(paragraph);
  const blanked = blankSpeechTags(paragraph, tags);
  const quotes = [...blanked.matchAll(quotePattern)].map((quote) => {
    const tag = tagForQuote(tags, blanked, quote.index);
    return {
      start: quote.index,
      end: quote.index + quote[0].length,
      text: quote[1].trim(),
      tagged: tag !== undefined,
      speaker: tag?.attributes.speaker || undefined,
      emotion: tag?.attributes.emotion || undefined,
      tone: tag?.attributes.tone || undefined,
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
