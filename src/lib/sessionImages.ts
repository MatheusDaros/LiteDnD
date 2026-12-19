import type { GameSession } from "./types";

export function ownedImageIds(session: GameSession): string[] {
  return [...new Set([
    ...session.recentSceneImageIds,
    ...session.activeMessages.flatMap(({ sceneImageId }) => sceneImageId ? [sceneImageId] : []),
    ...session.characterFacts.flatMap(({ referenceImageId }) => referenceImageId ? [referenceImageId] : []),
    ...session.activeMessages.flatMap(({ memoryBefore }) => memoryBefore?.characterFacts.flatMap(
      ({ referenceImageId }) => referenceImageId ? [referenceImageId] : [],
    ) ?? []),
  ])];
}
