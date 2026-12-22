"use client";

import { useSyncExternalStore } from "react";
import type { PlayerProfile } from "@/lib/narrator";
import { loadPlayerProfile, subscribePlayerProfile } from "@/lib/storage";
import { activeNarrator, type NarratorPersona, type NarratorPlayerNote } from "@/lib/narrator";

export function usePlayerProfile(): PlayerProfile {
  return useSyncExternalStore(subscribePlayerProfile, loadPlayerProfile, loadPlayerProfile);
}

export function useActiveNarrator(): { persona: NarratorPersona; notes: readonly NarratorPlayerNote[]; profile: PlayerProfile } {
  const profile = usePlayerProfile();
  const persona = activeNarrator(profile);
  return { persona, notes: profile.notesByNarrator[persona.id] ?? [], profile };
}
