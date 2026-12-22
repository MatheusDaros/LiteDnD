// resolves the active narrator for the current player. player-level state is synchronous
// localStorage, so this is cheap to call per turn — the persona steers texture only and
// must never leak into recall, extraction, or anything that conserves truth
import { activeNarrator, type NarratorPersona, type NarratorPlayerNote, type PlayerProfile } from "./narrator";
import { loadPlayerProfile } from "./storage";

export interface ResolvedNarrator {
  persona: NarratorPersona;
  notes: readonly NarratorPlayerNote[];
  profile: PlayerProfile;
}

export function resolveActiveNarrator(): ResolvedNarrator {
  const profile = loadPlayerProfile();
  const persona = activeNarrator(profile);
  return { persona, notes: profile.notesByNarrator[persona.id] ?? [], profile };
}

export function narratorPromptOptions(): { narrator: NarratorPersona; narratorNotes: readonly NarratorPlayerNote[] } {
  const { persona, notes } = resolveActiveNarrator();
  return { narrator: persona, narratorNotes: notes };
}

