import type { VectorKind } from "./types";

const speakerLine = /^\s*[A-Z][A-Z ]{1,40}:/i;

/** Splits a leading "YOU:" line from the narration that follows it. A later paragraph stays the player's only when it is more speech. */
export function splitVoicedIntent(text: string): { voicedIntent?: string; rest: string } {
  const opening = /^YOU:\s*(?=\S)/i.exec(text);
  if (!opening) return { rest: text };
  const lines = text.slice(opening[0].length).split("\n");
  const end = lines.findIndex((line, index) => index > 0 && line.trim()
    && (speakerLine.test(line) || (!lines[index - 1].trim() && !/^\s*["“”„‟«»‹›‘‚「『《〈—–]/.test(line))));
  if (end === -1) return { voicedIntent: lines.join("\n").trim(), rest: "" };
  return { voicedIntent: lines.slice(0, end).join("\n").trim(), rest: lines.slice(end).join("\n").trim() };
}

export function stripTitleQuotes(title: string): string {
  return title.replace(/^["“”'\s]+|(?<!["“”'\s])["“”'\s]+$/g, "");
}

export function stripJsonFence(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, "").replace(/(?<!\s)\s*```$/, "");
}

const vectorHeading = /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?POSSIBLE VECTORS(?:\*\*|__)?\s*:\s*(?:(?:\*\*|__)\s*)?$/i;

function markerText(line: string): string {
  return line.replace(/\\([*.])/g, "$1");
}

function vectorHeadingIndex(lines: string[]): number {
  return lines.findIndex((line) => vectorHeading.test(markerText(line)));
}

export function singleActionVector(vector: string): string {
  const match = /(?:,?\s+and\s+|,?\s+then\s+|,\s+)(?:then\s+)?([a-z]+s)\b(?=\s+\S)/u.exec(vector);
  if (!match) return vector;
  const firstVerb = /\b[a-z]+s\b/u.exec(vector.slice(0, match.index));
  if (!firstVerb) return vector;
  const clauseContext = vector.slice(firstVerb.index + firstVerb[0].length, match.index);
  if (/\b(?:until|while|as|when|whenever|before|after|if|unless|because|since|where|that|who|which|he|she|they|i|we)\b/u.test(clauseContext)) {
    return vector;
  }
  const kept = vector.slice(0, match.index).trim().replace(/[\p{P}\s]+$/u, "");
  if (kept.split(/\s+/u).filter(Boolean).length < 2) return vector;
  return kept;
}

export function singleActionVectors(vectors: readonly string[]): string[] {
  const seen = new Set<string>();
  return vectors.flatMap((vector) => {
    const single = singleActionVector(vector);
    const normalized = single.toLowerCase();
    if (seen.has(normalized)) return [];
    seen.add(normalized);
    return [single];
  });
}

type VectorPair = { vector: string; kind: VectorKind | null | undefined };

export function singleActionVectorPairs(vectors: readonly VectorPair[]): VectorPair[] {
  const seen = new Map<string, number>();
  const result: VectorPair[] = [];
  for (const pair of vectors) {
    const vector = singleActionVector(pair.vector);
    const normalized = vector.toLowerCase();
    const existing = seen.get(normalized);
    if (existing !== undefined) {
      if (!result[existing].kind && pair.kind) result[existing] = { ...result[existing], kind: pair.kind };
      continue;
    }
    seen.set(normalized, result.length);
    result.push({ vector, kind: pair.kind });
  }
  return result;
}

function vectorKind(vector: string): { vector: string; kind: VectorKind | null } {
  const suffix = /\s*(?:\*\*|_)?\[(talk|danger)\](?:\*\*|_)?\.?\s*$/i.exec(vector);
  if (!suffix) return { vector: vector.trim(), kind: null };
  return {
    vector: vector.slice(0, suffix.index).trimEnd(),
    kind: suffix[1].toLowerCase() as VectorKind,
  };
}

export function withoutVectorFooter(rawText: string): string {
  const lines: string[] = [];
  const lineStarts: number[] = [];
  const lineBreaks = /\r\n|\r|\n/g;
  let start = 0;
  for (const match of rawText.matchAll(lineBreaks)) {
    lineStarts.push(start);
    lines.push(rawText.slice(start, match.index));
    start = match.index + match[0].length;
  }
  lineStarts.push(start);
  lines.push(rawText.slice(start));

  const heading = vectorHeadingIndex(lines);
  if (heading === -1) return rawText;
  let divider = heading - 1;
  while (divider >= 0 && !lines[divider].trim()) divider -= 1;
  const footerStart = divider >= 0 && lines[divider].trim() === "---" ? divider : heading;
  return rawText.slice(0, lineStarts[footerStart]);
}

export function parseGmResponse(raw: string): {
  gmTick: string | null;
  prose: string;
  vectors: string[];
  vectorKinds: (VectorKind | null)[];
} {
  const text = raw.replace(/\+STOP_FLAG\+/gi, "").replace(/\r\n?/g, "\n");
  const opening = /<gm_tick\s*>/i.exec(text);
  let gmTick: string | null = null;
  let visible = text;

  if (opening) {
    const afterOpening = text.slice(opening.index + opening[0].length);
    const closing = /<\/gm_tick\s*>/i.exec(afterOpening);
    if (closing) {
      gmTick = afterOpening.slice(0, closing.index).trim();
      visible = text.slice(0, opening.index) + afterOpening.slice(closing.index + closing[0].length);
    } else {
      visible = text.slice(0, opening.index);
    }
  } else {
    const partial = text.trimEnd().match(/<[a-z_]*$/i);
    if (partial && "<gm_tick".startsWith(partial[0].toLowerCase())) {
      visible = text.slice(0, partial.index);
    }
  }

  const lines = visible.trimEnd().split("\n");
  const footer = lines.findIndex((line) => vectorHeading.test(markerText(line)));
  if (footer === -1) {
    const last = markerText(lines.at(-1) ?? "").trim().replace(/^(?:#{1,6}\s*|\*\*|__)/, "").toUpperCase();
    if (last && last.length >= "POSSIBLE ".length && "POSSIBLE VECTORS:".startsWith(last)) {
      lines.pop();
      return { gmTick, prose: withoutFooterDivider(lines), vectors: [], vectorKinds: [] };
    }
    return { gmTick, prose: visible.trim(), vectors: [], vectorKinds: [] };
  }

  const vectors = lines.slice(footer + 1).flatMap((line) => {
    const item = /^\s*[1-4]\\?\.\s+(\S.*)$/.exec(line)?.[1].trim();
    return item ? [vectorKind(item)] : [];
  });
  const deduplicated = singleActionVectorPairs(vectors);

  return {
    gmTick,
    prose: withoutFooterDivider(lines.slice(0, footer)),
    vectors: deduplicated.map(({ vector }) => vector),
    vectorKinds: deduplicated.map(({ kind }) => kind ?? null),
  };
}

function withoutFooterDivider(lines: string[]): string {
  return lines.join("\n").trimEnd().replace(/(?:^|\n)[ \t]*---[ \t]*$/, "").trim();
}

const tickHeadings = {
  "outcome & pacing": "outcomes",
  "npc knowledge gate": "knowledge",
  "world facts & clocks": "clocks",
  "scene cut-off point": "cutOff",
} as const;
type TickHeading = keyof typeof tickHeadings;

export function parseGmTick(raw: string) {
  const sections = { outcomes: [], knowledge: [], clocks: [], cutOff: [], notes: [] } as Record<
    (typeof tickHeadings)[TickHeading] | "notes", string[]
  >;
  let active: keyof typeof sections = "notes";
  for (const line of raw.split(/\r\n?|\n/)) {
    const text = markerText(line).trim().replace(/^(?:[-*•]\s+|#{1,6}\s+|\d+\.\s+)/, "").replace(/\*\*|__/g, "");
    if (!text) continue;
    const heading = /^(Outcome & Pacing|NPC Knowledge Gate|World Facts & Clocks|Scene Cut[-–]Off Point)(?:\s*:\s*([\s\S]*)|\s*)$/i.exec(text);
    if (heading) {
      active = tickHeadings[heading[1].toLowerCase().replace("–", "-") as TickHeading];
      if (heading[2]) sections[active].push(heading[2]);
    } else {
      sections[active].push(text);
    }
  }

  const knowledge: { name: string; knows: string; ignorant: string }[] = [];
  const knowledgeNotes: string[] = [];
  for (const line of sections.knowledge) {
    const entry = line.trim();
    const arrow = /(?<=[\s\S])(?:->|→)\s*(?:knows\s*\/\s*believes|knows|believes)\s*:/i.exec(entry);
    if (!arrow) {
      knowledgeNotes.push(line);
      continue;
    }
    const unwrap = (value = "") => value.trim().replace(/^\((.*)\)$/, "$1");
    const claim = entry.slice(arrow.index + arrow[0].length);
    const gap = /\|\s*ignorant of\s*:/i.exec(claim);
    knowledge.push({
      name: entry.slice(0, arrow.index).trimEnd(),
      knows: unwrap(claim.slice(0, gap?.index)),
      ignorant: unwrap(gap ? claim.slice(gap.index + gap[0].length) : ""),
    });
  }
  return {
    outcomes: sections.outcomes.flatMap((outcome) => outcome.split(/(?<!\s)\s+\|\s+/)),
    knowledge,
    knowledgeNotes,
    clocks: sections.clocks,
    cutOff: sections.cutOff,
    notes: sections.notes,
  };
}

const imageHeading = /^\s*(?:#{1,6}\s*)?(?:[1-3]\.\s*)?(?:\*\*|__)?(VISUAL CONTINUITY LEDGER|PRIMARY IMAGE PROMPT|NEGATIVE\s*\/\s*EXCLUSION TAGS)\s*(?:\([^)]*\)\s*)?(?:(?:\*\*|__)\s*)?:\s*(?:(?:\*\*|__)\s*)?([\s\S]*)$/i;

export function parseImageDirectionResponse(raw: string): {
  ledger: string;
  primaryPrompt: string;
  negativeTags: string;
} {
  const sections = { ledger: "", primaryPrompt: "", negativeTags: "" };
  let active: keyof typeof sections | undefined;

  for (const line of raw.split(/\r\n?|\n/)) {
    const heading = imageHeading.exec(markerText(line));
    if (heading) {
      const title = heading[1].toUpperCase();
      active = title.startsWith("VISUAL")
        ? "ledger"
        : title.startsWith("PRIMARY") ? "primaryPrompt" : "negativeTags";
      sections[active] = heading[2];
    } else if (active) {
      sections[active] += "\n" + line;
    }
  }

  return {
    ledger: sections.ledger.trim(),
    primaryPrompt: sections.primaryPrompt.trim(),
    negativeTags: sections.negativeTags.trim(),
  };
}
