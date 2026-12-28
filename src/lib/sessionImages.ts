import type { ChatMessage, GameSession } from "./types";

export function messageSceneImageIds({ sceneImageId, variants }: ChatMessage): string[] {
  return [sceneImageId, ...(variants?.map((variant) => variant.sceneImageId) ?? [])].filter((id): id is string => Boolean(id));
}

export function campaignSceneImageIds(session: GameSession): string[] {
  const active = session.activeMessages.flatMap((message) => message.role === "gm" ? messageSceneImageIds(message) : []);
  const activeIds = new Set(active);
  return [...new Set([...session.recentSceneImageIds.filter((id) => !activeIds.has(id)), ...active])];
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
