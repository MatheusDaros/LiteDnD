import type { GameSession } from "./types";

export function ownedAudioIds(session: GameSession): string[] {
  return [...new Set((session.musicThemes ?? []).map(({ assetId }) => assetId))];
}
