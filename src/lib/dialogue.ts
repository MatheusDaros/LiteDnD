export type DialoguePiece =
  | { kind: "text"; text: string }
  | { kind: "dialogue"; quote: string; speakerId?: string; speaker?: string; emotion?: string; tone?: string };

type CharacterPart = { text: string; characterId?: string };
type Matcher = (text: string) => CharacterPart[];
type SpeechTag = { start: number; end: number; attributes: Record<string, string>; closeStart?: number; closeEnd?: number };

const speechTagPattern = /<\s*speech\b([^>]*)(?:>|$)/giu;
const speechCloseTagPattern = /<\s*\/\s*speech\s*>/giu;
const orphanSpeechTagPattern = /<\/?\s*speech\b[^>]*(?:>|$)/giu;
const quotePattern = /(?<!\p{N})"([^"]{1,1200})"|“([^”]{1,1200})”/gu;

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
  const tags: SpeechTag[] = [...paragraph.matchAll(speechTagPattern)].map((tag) => ({
    start: tag.index,
    end: tag.index + tag[0].length,
    attributes: speechAttributes(tag[1]),
  }));
  const events = [
    ...tags.map((tag, index) => ({ position: tag.start, kind: "open" as const, index })),
    ...[...paragraph.matchAll(speechCloseTagPattern)].map((tag) => ({
      position: tag.index, kind: "close" as const, end: tag.index + tag[0].length,
    })),
  ].sort((a, b) => a.position - b.position);
  const open: number[] = [];
  for (const event of events) {
    if (event.kind === "open") {
      open.push(event.index);
      continue;
    }
    const index = open.pop();
    if (index === undefined) continue;
    tags[index].closeStart = event.position;
    tags[index].closeEnd = event.end;
  }
  return tags;
}

function blankSpeechTags(paragraph: string, tags: SpeechTag[]): string {
  const ranges = tags.flatMap((tag) => [
    { start: tag.start, end: tag.end },
    ...(tag.closeStart !== undefined && tag.closeEnd !== undefined ? [{ start: tag.closeStart, end: tag.closeEnd }] : []),
  ]).sort((a, b) => a.start - b.start);
  let blanked = "";
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    blanked += paragraph.slice(cursor, range.start) + " ".repeat(range.end - range.start);
    cursor = range.end;
  }
  return blanked + paragraph.slice(cursor);
}

type QuoteMatch = {
  start: number;
  end: number;
  text: string;
  tagged: boolean;
  speaker?: string;
  emotion?: string;
  tone?: string;
};

function taggedQuoteMatches(paragraph: string, blanked: string, tags: SpeechTag[]): { quotes: QuoteMatch[]; masked: string; ranges: { start: number; end: number }[] } {
  type Anchor = { start: number; closer: string; tag: SpeechTag };
  const anchors = new Map<number, Anchor>();
  for (const tag of [...tags].reverse()) {
    let start = tag.end;
    while (start < blanked.length && /\s/u.test(blanked[start])) start += 1;
    const opener = blanked[start];
    if ((opener !== '"' && opener !== "“") || anchors.has(start)) continue;
    anchors.set(start, { start, closer: opener === '"' ? '"' : "”", tag });
  }

  const completed: QuoteMatch[] = [];
  const complete = (anchor: Anchor, close: number) => {
    if (close - anchor.start - 1 > 1200) return;
    const end = close + 1;
    completed.push({
      start: anchor.start, end,
      text: stripDialogueMarkup(paragraph.slice(anchor.start + 1, close)).trim(),
      tagged: true,
      speaker: anchor.tag.attributes.speaker || undefined,
      emotion: anchor.tag.attributes.emotion || undefined,
      tone: anchor.tag.attributes.tone || undefined,
    });
  };

  const paired = new Set<Anchor>();
  for (const anchor of anchors.values()) {
    if (anchor.tag.closeStart === undefined) continue;
    let close = anchor.tag.closeStart - 1;
    while (close > anchor.start && /\s/u.test(blanked[close])) close -= 1;
    if (close <= anchor.start || blanked[close] !== anchor.closer) continue;
    complete(anchor, close);
    paired.add(anchor);
  }

  let scanText = blanked;
  for (const quote of completed) {
    scanText = scanText.slice(0, quote.start) + " ".repeat(quote.end - quote.start) + scanText.slice(quote.end);
  }

  const open: Anchor[] = [];
  for (let index = 0; index < scanText.length; index += 1) {
    const anchor = anchors.get(index);
    if (anchor) {
      if (!paired.has(anchor) && (scanText[index] === '"' || scanText[index] === "“")) open.push(anchor);
      continue;
    }
    const character = scanText[index];
    if (character !== '"' && character !== "”") continue;
    const matchIndex = open.findLastIndex(({ closer }) => closer === character);
    if (matchIndex === -1) continue;
    const [matched] = open.splice(matchIndex, 1);
    complete(matched, index);
  }

  const anchorPositions = [...anchors.keys()].sort((a, b) => a - b);
  for (const anchor of open) {
    const limit = anchorPositions.find((position) => position > anchor.start) ?? scanText.length;
    let close = -1;
    for (let index = limit - 1; index > anchor.start; index -= 1) {
      if (scanText[index] === anchor.closer) {
        close = index;
        break;
      }
    }
    if (close !== -1) complete(anchor, close);
  }

  const ranges: { start: number; end: number }[] = [];
  for (const quote of completed.sort((a, b) => a.start - b.start)) {
    const last = ranges.at(-1);
    if (last && quote.start <= last.end) last.end = Math.max(last.end, quote.end);
    else ranges.push({ start: quote.start, end: quote.end });
  }
  let masked = blanked;
  for (const range of ranges) {
    masked = masked.slice(0, range.start) + " ".repeat(range.end - range.start) + masked.slice(range.end);
  }
  const outermost = completed.filter((quote) => !completed.some((other) => other !== quote
    && other.start <= quote.start && other.end >= quote.end
    && (other.start !== quote.start || other.end !== quote.end)));
  return { quotes: outermost, masked, ranges };
}

export function parseDialogue(paragraph: string, match: Matcher): DialoguePiece[] {
  const tags = speechTags(paragraph);
  const blanked = blankSpeechTags(paragraph, tags);
  const tagged = taggedQuoteMatches(paragraph, blanked, tags);
  const untagged: QuoteMatch[] = [];
  let segmentStart = 0;
  const scanSegment = (from: number, to: number) => {
    for (const quote of tagged.masked.slice(from, to).matchAll(quotePattern)) {
      untagged.push({
        start: from + quote.index,
        end: from + quote.index + quote[0].length,
        text: stripDialogueMarkup(quote[1] ?? quote[2]).trim(),
        tagged: false,
      });
    }
  };
  for (const range of tagged.ranges) {
    scanSegment(segmentStart, range.start);
    segmentStart = range.end;
  }
  scanSegment(segmentStart, tagged.masked.length);
  const quotes = [...tagged.quotes, ...untagged].sort((a, b) => a.start - b.start).filter((quote) => quote.text);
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
