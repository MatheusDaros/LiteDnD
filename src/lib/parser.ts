const vectorHeading = /^\s*(?:#{1,6}\s*)?(?:\*\*|__)?POSSIBLE VECTORS(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*$/i;

function markerText(line: string): string {
  return line.replace(/\\([*.])/g, "$1");
}

export function parseGmResponse(raw: string): {
  gmTick: string | null;
  prose: string;
  vectors: string[];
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
      return { gmTick, prose: withoutFooterDivider(lines), vectors: [] };
    }
    return { gmTick, prose: visible.trim(), vectors: [] };
  }

  const vectors = lines.slice(footer + 1).flatMap((line) => {
    const item = /^\s*[1-4]\\?\.\s+(\S.*)$/.exec(line)?.[1].trim();
    return item ? [item] : [];
  });

  return { gmTick, prose: withoutFooterDivider(lines.slice(0, footer)), vectors };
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
    const heading = /^(Outcome & Pacing|NPC Knowledge Gate|World Facts & Clocks|Scene Cut[-–]Off Point)(?:\s*:\s*(.*)|\s*)$/i.exec(text);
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
    const matched = /^(.+?)\s*(?:->|→)\s*(?:knows\s*\/\s*believes|knows|believes)\s*:\s*(.*?)(?:\s*\|\s*ignorant of\s*:\s*(.*))?$/i.exec(line);
    if (!matched) {
      knowledgeNotes.push(line);
      continue;
    }
    const unwrap = (value = "") => value.trim().replace(/^\((.*)\)$/, "$1");
    knowledge.push({ name: matched[1], knows: unwrap(matched[2]), ignorant: unwrap(matched[3]) });
  }
  return {
    outcomes: sections.outcomes.flatMap((outcome) => outcome.split(/\s+\|\s+/)),
    knowledge,
    knowledgeNotes,
    clocks: sections.clocks,
    cutOff: sections.cutOff,
    notes: sections.notes,
  };
}

const imageHeading = /^\s*(?:#{1,6}\s*)?(?:[1-3]\.\s*)?(?:\*\*|__)?(VISUAL CONTINUITY LEDGER|PRIMARY IMAGE PROMPT|NEGATIVE\s*\/\s*EXCLUSION TAGS)\s*(?:\([^)]*\))?\s*(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.*)$/i;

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
