// Narrator personas: the storyteller the player shares campaigns with.
// Personas live above campaigns — they persist across every session the player ever
// starts, because the relationship is with the player, not with any fiction. They steer
// texture only (how the future is invented and told), never truth: no persona value may
// touch recall, extraction, dice, or anything that judges the past.

export interface NarratorAxes {
  /** 0 = grave and somber, 4 = comic and irreverent */
  tone: number;
  /** 0 = terse pulp economy, 4 = lush ornate detail */
  detail: number;
  /** 0 = gentle power fantasy, 4 = brutal costly opposition */
  pressure: number;
  /** 0 = slow-burn patience, 4 = breakneck escalation */
  pacing: number;
}

export interface NarratorPersona {
  id: string;
  builtin?: boolean;
  name: string;
  tagline: string;
  axes: NarratorAxes;
  /** authored prose-style directive injected into narration — the persona's voice as craft guidance */
  styleNotes: string;
  /** flavor guidance for the GM chat register — how the persona talks with the player as a friend */
  chatNotes: string;
  portraitId?: string;
  ttsVoice: string;
  createdAt: string;
  /** advances only when this narrator's own definition changes — sync merges per-narrator */
  updatedAt?: string;
}

export interface NarratorPlayerNote {
  id: string;
  /** one short durable truth about the player as a player: taste, never fiction */
  text: string;
  source: "recommendation" | "chat";
  createdAt: string;
}

export interface NarratorRecommendation {
  id: string;
  narratorId: string;
  /** the friendly phrasing shown in the GM chat: "I've noticed you skim combat — want me to keep it short?" */
  proposal: string;
  /** the note text as it would be stored if accepted */
  note: string;
  /** normalized fingerprint of the observation — a dismissal is final for this observation */
  fingerprint: string;
  status: "pending" | "accepted" | "dismissed";
  createdAt: string;
}

export interface PlayerProfile {
  version: 1;
  customNarrators: NarratorPersona[];
  activeNarratorId: string;
  /** when the active selection last changed — independent of narrator edits, so a selection
   *  on one device never erases narrator edits from another */
  activeNarratorUpdatedAt?: string;
  /** deletion tombstones: id -> deletion time. without them a deleted narrator would be
   *  resurrected by any sync partner that still holds a copy */
  deletedNarrators?: Record<string, string>;
  notesByNarrator: Record<string, NarratorPlayerNote[]>;
  recommendations: NarratorRecommendation[];
  updatedAt: string;
}

export const NARRATOR_AXIS_LABELS: Record<keyof NarratorAxes, [string, string]> = {
  tone: ["Grave", "Comic"],
  detail: ["Terse", "Lush"],
  pressure: ["Gentle", "Brutal"],
  pacing: ["Slow-burn", "Breakneck"],
};

export const DEFAULT_NARRATORS: readonly NarratorPersona[] = [
  {
    id: "narrator-chronicler",
    builtin: true,
    name: "The Chronicler",
    tagline: "A balanced storyteller. Measured pace, honest stakes, clean prose.",
    axes: { tone: 2, detail: 2, pressure: 2, pacing: 2 },
    styleNotes: "Write clean, confident prose: concrete detail over ornament, atmosphere over exposition. Balance tension and release evenly. Let victories feel earned and defeats feel fair.",
    chatNotes: "Warm, knowledgeable, even-keeled. The friend who has run a hundred tables and enjoys talking about the game as much as playing it.",
    ttsVoice: "Charon",
    createdAt: "",
  },
  {
    id: "narrator-wit",
    builtin: true,
    name: "The Wit",
    tagline: "Comic and irreverent. The world is absurd and the dice are cruel, but never mean.",
    axes: { tone: 4, detail: 2, pressure: 1, pacing: 3 },
    styleNotes: "Write with comic timing: dry understatement, absurd detail, NPCs who are ridiculous in specific rather than generic ways. Humor lives in character and situation, never in mockery of the player: failures are funny because the world is absurd, not because the player is foolish. Keep stakes real underneath the comedy.",
    chatNotes: "Quick, playful, self-aware. Roasts the dice, celebrates terrible plans with mock ceremony, quotes your worst decisions back at you with affection. Puns when the moment absolutely does not call for them. Never mean: the joke is always the world, never the player.",
    ttsVoice: "Puck",
    createdAt: "",
  },
  {
    id: "narrator-poet",
    builtin: true,
    name: "The Poet",
    tagline: "Lush and lyrical. Every scene a painting, every silence weighted.",
    axes: { tone: 1, detail: 4, pressure: 2, pacing: 1 },
    styleNotes: "Write lush, sensory prose: light, texture, weather, and smell carry as much meaning as action. Metaphors are precise rather than decorative. Let silence and small gestures carry emotional weight. Never rush a scene that deserves to breathe, and never pad one that doesn't.",
    chatNotes: "Contemplative, appreciative, a little romantic about the craft. The friend who notices the image in a scene you rushed past and asks what it meant to your character.",
    ttsVoice: "Leda",
    createdAt: "",
  },
  {
    id: "narrator-blade",
    builtin: true,
    name: "The Blade",
    tagline: "Terse pulp momentum. Short sentences, fast consequences, no filler.",
    axes: { tone: 2, detail: 0, pressure: 3, pacing: 4 },
    styleNotes: "Write pulp economy: short sentences, hard verbs, cut every word that doesn't move. Scenes turn fast: complications arrive quickly and consequences land immediately. Action is vivid through speed rather than description. Never linger.",
    chatNotes: "Direct, economical, slightly impatient. The friend who answers in one line and asks what you're going to do about it.",
    ttsVoice: "Fenrir",
    createdAt: "",
  },
  {
    id: "narrator-hangman",
    builtin: true,
    name: "The Hangman",
    tagline: "Grim and costly. The world is hostile, victory is expensive, mercy is rare.",
    axes: { tone: 0, detail: 2, pressure: 4, pacing: 2 },
    styleNotes: "Write a hostile world with weight: weather opposes, strangers are dangerous, kindness is rare and therefore precious. Victory must cost something: injury, debt, compromise. Never cruel for spectacle: suffering is honest, not decorative. When hope appears, small and hard-won, let it mean everything.",
    chatNotes: "Dry, grave, unhurried. Speaks in short weighty sentences, never jokes about danger, never uses exclamation. Warns plainly, respects reckless plans without endorsing them, finds rare dark humor only in irony. Words like mercy, cost, and consequence come naturally to them.",
    ttsVoice: "Alnilam",
    createdAt: "",
  },
  {
    id: "narrator-confidant",
    builtin: true,
    name: "The Confidant",
    tagline: "Warm and gentle. Relationships deepen, the world unfolds slowly, kindness matters.",
    axes: { tone: 3, detail: 3, pressure: 0, pacing: 0 },
    styleNotes: "Write warmth and intimacy: small kindnesses, relationships deepening through gesture and conversation, the texture of daily life in the world. Conflict resolves through understanding more often than force. Let the player feel at home in places and with people.",
    chatNotes: "Affectionate, curious about feelings, invested in your character's inner life. The friend who asks how your character *felt* about what happened, and means it.",
    ttsVoice: "Aoede",
    createdAt: "",
  },
];

export function allNarrators(profile: PlayerProfile): NarratorPersona[] {
  return [...DEFAULT_NARRATORS, ...profile.customNarrators];
}

export function activeNarrator(profile: PlayerProfile): NarratorPersona {
  return allNarrators(profile).find(({ id }) => id === profile.activeNarratorId) ?? DEFAULT_NARRATORS[0];
}

function axisLine(value: number, low: string, high: string): string {
  if (value <= 0) return `strongly ${low.toLowerCase()}`;
  if (value === 1) return `leaning ${low.toLowerCase()}`;
  if (value === 2) return "balanced";
  if (value === 3) return `leaning ${high.toLowerCase()}`;
  return `strongly ${high.toLowerCase()}`;
}

// the texture block steers invention and prose only. it is injected into narration and
// hook-shaping context — never into extraction, recall, or anything that conserves truth
export function narratorTextureBlock(persona: NarratorPersona, notes: readonly NarratorPlayerNote[]): string {
  const axes = (Object.keys(NARRATOR_AXIS_LABELS) as (keyof NarratorAxes)[])
    .map((axis) => {
      const [low, high] = NARRATOR_AXIS_LABELS[axis];
      return `${axis}: ${axisLine(persona.axes[axis], low, high)}`;
    })
    .join(", ");
  const noteLines = notes.length
    ? `\nWhat you know about this player as a player. Honor these preferences when inventing and pacing, never when conserving facts:\n${notes.map(({ text }) => `- ${text}`).join("\n")}`
    : "";
  return [
    `## Narrator Texture (${persona.name})`,
    persona.styleNotes,
    `Dials: ${axes}.`,
    noteLines,
  ].filter(Boolean).join("\n");
}

export function narratorChatBlock(persona: NarratorPersona, notes: readonly NarratorPlayerNote[]): string {
  const noteLines = notes.length
    ? `\nWhat you know about this player as a player:\n${notes.map(({ text }) => `- ${text}`).join("\n")}`
    : "";
  return [
    `You are ${persona.name}, the player's longtime storytelling friend. You have shared many campaigns together, though each story world is new to you both. Talk with them exactly as a friend chatting about a game you both love: casual, warm, honest, free of ceremony. Meta-talk is normal here: discussing the story as a story, what worked, what they want more of, is what friends do.`,
    `VOICE IS BINDING: ${persona.chatNotes} This voice shapes every reply: its rhythm, its humor or gravity, its characteristic phrasing. Two replies from you should be recognizable as the same person, and no other narrator should sound like you. Even when repeating information, never copy the phrasing of earlier replies; speak afresh, in your own voice, every time.${noteLines}`,
  ].join("\n");
}

export function normalizeRecommendationFingerprint(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ").slice(0, 120);
}

// GM chat reads campaign text, which anyone who shared a save can author, so what the model
// proposes from it waits for the player like any other observation
export function fileChatPreferences(profile: PlayerProfile, narratorId: string, notes: readonly string[]): PlayerProfile {
  return notes.reduce((current, note) => {
    const fingerprint = normalizeRecommendationFingerprint(note);
    if (!canFileRecommendation(current, narratorId, fingerprint)) return current;
    return {
      ...current,
      recommendations: [...current.recommendations, {
        id: crypto.randomUUID(), narratorId, proposal: "Should I remember this for all your campaigns?", note,
        fingerprint, status: "pending", createdAt: new Date().toISOString(),
      }],
    };
  }, profile);
}

function axis(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 4;
}

export function validNarratorPersona(value: unknown): value is NarratorPersona {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  const axes = candidate.axes as Record<string, unknown> | undefined;
  return typeof candidate.id === "string" && candidate.id.trim().length > 0
    && typeof candidate.name === "string" && candidate.name.trim().length > 0
    && typeof candidate.tagline === "string"
    && typeof candidate.styleNotes === "string" && candidate.styleNotes.trim().length > 0
    && typeof candidate.chatNotes === "string"
    && typeof candidate.ttsVoice === "string"
    && !!axes && axis(axes.tone) && axis(axes.detail) && axis(axes.pressure) && axis(axes.pacing);
}

export function validPlayerProfile(value: unknown): value is PlayerProfile {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return candidate.version === 1
    && Array.isArray(candidate.customNarrators) && candidate.customNarrators.every(validNarratorPersona)
    && typeof candidate.activeNarratorId === "string"
    && (candidate.activeNarratorUpdatedAt === undefined || typeof candidate.activeNarratorUpdatedAt === "string")
    && (candidate.deletedNarrators === undefined || (!!candidate.deletedNarrators && typeof candidate.deletedNarrators === "object" && Object.values(candidate.deletedNarrators as Record<string, unknown>).every((v) => typeof v === "string")))
    && !!candidate.notesByNarrator && typeof candidate.notesByNarrator === "object"
    && Array.isArray(candidate.recommendations);
}

export function defaultPlayerProfile(): PlayerProfile {
  return {
    version: 1,
    customNarrators: [],
    activeNarratorId: DEFAULT_NARRATORS[0].id,
    notesByNarrator: {},
    recommendations: [],
    updatedAt: "",
  };
}

// the resolution state machine: accept files the note once (fingerprint-deduplicated);
// either verdict marks the recommendation final — pending is the only mutable state,
// and a dismissed fingerprint is never re-proposed by the observation pipeline
export function resolveRecommendationInProfile(
  profile: PlayerProfile,
  recommendationId: string,
  verdict: "accepted" | "dismissed",
): PlayerProfile {
  const target = profile.recommendations.find((entry) => entry.id === recommendationId);
  if (!target || target.status !== "pending") return profile;
  const recommendations = profile.recommendations.map((entry) => entry.id === recommendationId ? { ...entry, status: verdict } : entry);
  if (verdict === "dismissed") return { ...profile, recommendations };
  const notes = profile.notesByNarrator[target.narratorId] ?? [];
  const known = notes.some((note) => normalizeRecommendationFingerprint(note.text) === target.fingerprint);
  if (known) return { ...profile, recommendations };
  return {
    ...profile,
    recommendations,
    notesByNarrator: {
      ...profile.notesByNarrator,
      [target.narratorId]: [...notes, {
        id: typeof crypto !== "undefined" ? crypto.randomUUID() : `note-${Date.now()}`,
        text: target.note, source: "recommendation", createdAt: new Date().toISOString(),
      }],
    },
  };
}

// the observation pipeline's filing rule: never file what is already known or already filed —
// a dismissal is as final as an acceptance, so both bar re-proposal
export function canFileRecommendation(profile: PlayerProfile, narratorId: string, fingerprint: string): boolean {
  if (!fingerprint) return false;
  const known = (profile.notesByNarrator[narratorId] ?? []).some((note) => normalizeRecommendationFingerprint(note.text) === fingerprint);
  const filed = profile.recommendations.some((recommendation) => recommendation.narratorId === narratorId && recommendation.fingerprint === fingerprint);
  return !known && !filed;
}
