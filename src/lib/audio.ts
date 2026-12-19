import type { CharacterGender, MusicMood } from "./types";

export const NARRATOR_SPEAKER = "Narrator";

export type SpeechSegment = {
  speaker: string;
  text: string;
  style: string;
};

export type SpeechAudioChunk = {
  data: string;
  mimeType: string;
};

const npcVoices = [
  "Puck", "Fenrir", "Leda", "Aoede", "Callirrhoe", "Autonoe", "Umbriel",
  "Algieba", "Despina", "Erinome", "Algenib", "Laomedeia", "Achernar", "Zephyr",
] as const;

function speakerKey(speaker: string): string {
  return speaker.trim().toLowerCase();
}

function stableHash(value: string): number {
  let hash = 0;
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash;
}

export function voiceForSpeaker(speaker: string, playerName?: string, playerGender?: CharacterGender, narratorVoice = "Charon"): string {
  const key = speakerKey(speaker);
  if (key === speakerKey(NARRATOR_SPEAKER)) return narratorVoice;
  const playerKey = playerName?.trim() ? speakerKey(playerName) : "";
  const playerFirstName = playerKey.split(/\s+/)[0];
  if (playerKey && (key === playerKey || (playerKey.includes(" ") && key === playerFirstName))) {
    if (playerGender === "Male") return "Alnilam";
    if (playerGender === "Female") return "Leda";
    return "Achernar";
  }
  return npcVoices[stableHash(key) % npcVoices.length];
}

export function chunkSpeechSegments(segments: readonly SpeechSegment[]): SpeechSegment[][] {
  const chunks: SpeechSegment[][] = [];
  let current: SpeechSegment[] = [];
  let speakers = new Set<string>();
  for (const segment of segments) {
    const speaker = speakerKey(segment.speaker);
    if (!speakers.has(speaker) && speakers.size === 2) {
      chunks.push(current);
      current = [];
      speakers = new Set();
    }
    current.push(segment);
    speakers.add(speaker);
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function performanceText(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ");
}

function letterOrNumber(character: string | undefined): boolean {
  return Boolean(character && /[\p{L}\p{N}]/u.test(character));
}

function wordBoundaries(text: string): Set<number> {
  const boundaries = new Set([0, text.length]);
  if (typeof Intl.Segmenter === "function") {
    for (const part of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
      boundaries.add(part.index);
      boundaries.add(part.index + part.segment.length);
    }
    return boundaries;
  }
  for (let index = 1; index < text.length; index += 1) {
    if (!letterOrNumber(text[index - 1]) || !letterOrNumber(text[index])) boundaries.add(index);
  }
  return boundaries;
}

export function scriptCoversProse(prose: string, segments: readonly SpeechSegment[]): boolean {
  const target = performanceText(prose).trim();
  const boundaries = wordBoundaries(target);
  let position = 0;
  for (const [index, segment] of segments.entries()) {
    const text = performanceText(segment.text).trim();
    if (!text) return false;
    while (target[position] === " ") position += 1;
    if (!target.startsWith(text, position)) return false;
    position += text.length;
    if (index < segments.length - 1 && target[position] !== " " && !boundaries.has(position)) {
      return false;
    }
  }
  while (target[position] === " ") position += 1;
  return position === target.length;
}

export function musicMoodForGmTick(gmTick: string | undefined): MusicMood {
  const mode = /\bmode\s*:\s*(simmer|hook|escalate|twist)\b/i.exec(gmTick ?? "")?.[1].toLowerCase();
  return mode === "escalate" || mode === "twist" ? "tension" : "calm";
}

export function audioDataUrl(mimeType: string, data: string): string {
  return `data:${mimeType};base64,${data}`;
}

export function bytesFromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function chooseRecorderMimeType(isSupported: (type: string) => boolean): string | undefined {
  return [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ].find(isSupported);
}
