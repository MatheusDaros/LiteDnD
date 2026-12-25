import type { GameSession } from "./types";

export function ownedImageIds(session: GameSession): string[] {
  return [...new Set([
    ...session.recentSceneImageIds,
    ...session.activeMessages.flatMap(({ sceneImageId }) => sceneImageId ? [sceneImageId] : []),
    ...session.characterFacts.flatMap(({ referenceImageId, turnaroundImageIds }) => [
      ...(referenceImageId ? [referenceImageId] : []), ...(turnaroundImageIds ?? []),
    ]),
    ...session.activeMessages.flatMap(({ memoryBefore }) => memoryBefore?.characterFacts.flatMap(
      ({ referenceImageId, turnaroundImageIds }) => [
        ...(referenceImageId ? [referenceImageId] : []), ...(turnaroundImageIds ?? []),
      ],
    ) ?? []),
  ])];
}
