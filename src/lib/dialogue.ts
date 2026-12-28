export type DialoguePiece =
  | { kind: "text"; text: string }
  | { kind: "dialogue"; quote: string; speakerId?: string; speaker?: string; emotion?: string; tone?: string };

type CharacterPart = { text: string; characterId?: string };
type Matcher = (text: string) => CharacterPart[];
type SpeechTag = { start: number; end: number; attributes: Record<string, string> };
type SpeechCloseTag = { start: number; end: number };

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
  for (const attribute of markup.matchAll(/(?<![\w-])([\w-]+)\s*=\s*"([^"]*)"/g)) {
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

export function stripStoryMarkup(text: string): string {
  return stripDialogueMarkup(text).replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1").trim();
}

export function stripDialogueMarkup(text: string): string {
  return text.replace(orphanSpeechTagPattern, "");
}

export type DialogueActionSegment =
  | { kind: "narration"; text: string }
  | { kind: "speech"; text: string; speaker?: string };

export function splitDialogueActions(line: string): DialogueActionSegment[] {
  const actionPattern = /\*([^*\n]+)\*/g;
  if (!actionPattern.test(line)) return [{ kind: "speech", text: line }];
  actionPattern.lastIndex = 0;
  const label = line.startsWith("*") ? null : line.match(/^([^*:\n]{1,80}):\s*/);
  const speaker = label?.[1];
  const content = label ? line.slice(label[0].length) : line;
  const segments: DialogueActionSegment[] = [];
  let cursor = 0;
  for (const match of content.matchAll(actionPattern)) {
    const index = match.index ?? 0;
    const before = content.slice(cursor, index);
    if (before.trim()) segments.push({ kind: "speech", ...(speaker ? { speaker } : {}), text: before.trim() });
    if (match[1]?.trim()) segments.push({ kind: "narration", text: match[1].trim() });
    cursor = index + match[0].length;
  }
  const after = content.slice(cursor);
  if (after.trim()) segments.push({ kind: "speech", ...(speaker ? { speaker } : {}), text: after.trim() });
  return segments;
}

/** Plain text that keeps who is speaking: a tag can be the only place a line names its speaker. */
export function attributeDialogueMarkup(text: string): string {
  return stripDialogueMarkup(text.replace(speechTagPattern, (_tag, attributes: string) => {
    const { speaker } = speechAttributes(attributes);
    return speaker ? `${speaker}: ` : "";
  }));
}

function speechMarkup(paragraph: string): { tags: SpeechTag[]; closes: SpeechCloseTag[] } {
  return {
    tags: [...paragraph.matchAll(speechTagPattern)].map((tag) => ({
      start: tag.index,
      end: tag.index + tag[0].length,
      attributes: speechAttributes(tag[1]),
    })),
    closes: [...paragraph.matchAll(speechCloseTagPattern)].map((tag) => ({
      start: tag.index,
      end: tag.index + tag[0].length,
    })),
  };
}

function blankSpeechTags(paragraph: string, tags: SpeechTag[], closes: SpeechCloseTag[]): string {
  const ranges = [...tags, ...closes].sort((a, b) => a.start - b.start);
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

function taggedQuoteMatches(paragraph: string, blanked: string, tags: SpeechTag[], closes: SpeechCloseTag[]): { quotes: QuoteMatch[]; masked: string; ranges: { start: number; end: number }[] } {
  type Anchor = { start: number; closer: string; tag: SpeechTag };
  const anchors = new Map<number, Anchor>();
  for (const tag of [...tags].reverse()) {
    let start = tag.end;
    while (start < blanked.length && /\s/u.test(blanked[start])) start += 1;
    const opener = blanked[start];
    if ((opener !== '"' && opener !== "“") || anchors.has(start)) continue;
    anchors.set(start, { start, closer: opener === '"' ? '"' : "”", tag });
  }

  const explicitCloses = new Map<number, string>();
  let lastVisible = -1;
  let scanned = 0;
  for (const closeTag of closes) {
    for (; scanned < closeTag.start; scanned += 1) {
      if (!/\s/u.test(blanked[scanned])) lastVisible = scanned;
    }
    if (blanked[lastVisible] === '"' || blanked[lastVisible] === "”") explicitCloses.set(lastVisible, blanked[lastVisible]);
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

  const anchorPositions = [...anchors.keys()].sort((a, b) => a - b);
  // at each position, how many later explicit closes are not claimed by a later anchor
  const unclaimedCloses = (closer: string) => {
    const counts = new Int32Array(blanked.length);
    let count = 0;
    for (let index = blanked.length - 1; index >= 0; index -= 1) {
      counts[index] = count;
      if (anchors.get(index)?.closer === closer && count > 0) count -= 1;
      if (explicitCloses.get(index) === closer) count += 1;
    }
    return counts;
  };
  const stacks: Record<string, { anchors: Anchor[]; unclaimed: Int32Array }> = {
    '"': { anchors: [], unclaimed: unclaimedCloses('"') },
    "”": { anchors: [], unclaimed: unclaimedCloses("”") },
  };

  for (let index = 0; index < blanked.length; index += 1) {
    const anchor = anchors.get(index);
    if (anchor) {
      stacks[anchor.closer].anchors.push(anchor);
      continue;
    }
    const stack = stacks[blanked[index]];
    if (!stack?.anchors.length) continue;
    if (!explicitCloses.has(index) && stack.unclaimed[index] >= stack.anchors.length) continue;
    complete(stack.anchors.pop()!, index);
  }

  const open = Object.values(stacks).flatMap((stack) => stack.anchors);
  const nextAnchor = new Map(anchorPositions.map((position, index) => [position, anchorPositions[index + 1]]));
  for (const anchor of open) {
    const limit = nextAnchor.get(anchor.start) ?? blanked.length;
    let close = -1;
    for (let index = limit - 1; index > anchor.start; index -= 1) {
      if (blanked[index] === anchor.closer) {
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
  let masked = "";
  let unmasked = 0;
  for (const range of ranges) {
    masked += blanked.slice(unmasked, range.start) + " ".repeat(range.end - range.start);
    unmasked = range.end;
  }
  masked += blanked.slice(unmasked);
  // starts are unique and sorted, so a quote is nested when an earlier one reaches its end
  let reach = 0;
  const outermost = completed.filter((quote) => {
    const nested = quote.end <= reach;
    reach = Math.max(reach, quote.end);
    return !nested;
  });
  return { quotes: outermost, masked, ranges };
}

export function parseDialogue(paragraph: string, match: Matcher): DialoguePiece[] {
  const markup = speechMarkup(paragraph);
  const blanked = blankSpeechTags(paragraph, markup.tags, markup.closes);
  const tagged = taggedQuoteMatches(paragraph, blanked, markup.tags, markup.closes);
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
