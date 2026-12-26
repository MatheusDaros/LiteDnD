import type { ChatMessage, GameSession } from "./types";

export function messageSceneImageIds({ sceneImageId, variants }: ChatMessage): string[] {
  return [sceneImageId, ...(variants?.map((variant) => variant.sceneImageId) ?? [])].filter((id): id is string => Boolean(id));
}

export function ownedImageIds(session: GameSession): string[] {
  return [...new Set([
    ...session.recentSceneImageIds,
    ...session.activeMessages.flatMap(messageSceneImageIds),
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
