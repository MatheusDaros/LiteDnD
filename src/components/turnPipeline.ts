import {
  compressChapter,
  directSceneImagePrompt,
  evaluateTurnDecisions,
  extractCharacterFacts,
  generateReferencePortrait,
  generateSceneImage,
  streamNarration,
} from "../lib/geminiClient";
import { createCharacterMatcher } from "../lib/characterLinks";
import { parseGmResponse } from "../lib/parser";
import { buildNarrationContext, WORLD_SIMULATION_SYSTEM_PROMPT } from "../lib/prompts";
import { ownedImageIds } from "../lib/sessionImages";
import { deleteSceneImages, loadSceneImage, saveSceneImage } from "../lib/storage";
import type { CharacterFacts, ChatMessage, GameSession, ModelConfig, PendingCompression } from "../lib/types";

type Settings = { apiKey: string; models: ModelConfig };
export type SessionUpdate = (transform: (current: GameSession) => GameSession | null) => GameSession | null;
type SessionAccess = { read: () => GameSession | null; update: SessionUpdate };
type Scene = { session: GameSession; message: ChatMessage };

export const oocCompression = /^\s*(\(\s*ooc|\[ooc|\/compress|\/end-?chapter)/i;

export function compressionProposal(session: GameSession, reason: string): PendingCompression {
  return { reason, suggestedTitle: "Chapter " + (session.chapters.length + 1) };
}

export async function runTurn({
  session, input, opening, apiKey, models, update, onProse, onFactsError,
}: Settings & {
  session: GameSession;
  input: string;
  opening: boolean;
  update: SessionUpdate;
  onProse: (text: string) => void;
  onFactsError: () => void;
}): Promise<Scene | null> {
  if (session.pendingCompression) return null;
  if (!opening && oocCompression.test(input)) {
    if (session.activeMessages.length) update((current) => ({
      ...current, pendingCompression: compressionProposal(current, "Chapter compression requested"),
    }));
    return null;
  }

  let streamed = "";
  const raw = await streamNarration({
    apiKey,
    model: models.narrationModel,
    thinkingLevel: models.narrationThinking,
    systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
    prompt: buildNarrationContext(session, input, opening),
    onChunk: (chunk) => {
      streamed += chunk;
      onProse(parseGmResponse(streamed).prose);
    },
  });
  const parsed = parseGmResponse(raw);
  if (!parsed.prose) throw new Error("No visible narration");

  const turnNumber = session.turnCount + 1;
  const createdAt = new Date().toISOString();
  const message: ChatMessage = {
    id: crypto.randomUUID(), role: "gm", turnNumber, rawText: raw, prose: parsed.prose,
    gmTick: parsed.gmTick ?? undefined, vectors: parsed.vectors, createdAt,
  };
  const messages: ChatMessage[] = opening ? [] : [{
    id: crypto.randomUUID(), role: "player", turnNumber, rawText: input, prose: input, createdAt,
  }];

  const narrated = update((current) => ({
    ...current, turnCount: turnNumber, activeMessages: [...current.activeMessages, ...messages, message],
  }));
  if (!narrated) return null;

  const [decisions, facts] = await Promise.all([
    evaluateTurnDecisions({
      apiKey, model: models.decisionModel, playerInput: input, previousScene: session.currentSceneLabel,
      latestProse: parsed.prose, isFirstTurn: opening,
    }),
    extractCharacterFacts({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session: narrated, latestGmRaw: raw,
    }).catch(() => {
      onFactsError();
      return null;
    }),
  ]);

  const sceneChanged = opening || decisions.sceneChanged;
  const reason = decisions.isOocCompress
    ? "Chapter compression requested"
    : decisions.chapterBoundary ? "Chapter/Day boundary detected" : null;
  const next = update((current) => ({
    ...current,
    characterFacts: facts ? facts.map(({ id, name, role, knownFacts, ignorantOf, visualAnchor }) => {
      const saved = current.characterFacts.find((character) => character.id === id);
      return {
        id, name: saved?.isPlayer ? current.playerProperties?.name || name : name, role, knownFacts, ignorantOf,
        visualAnchor: visualAnchor?.trim() ? visualAnchor : saved?.visualAnchor,
        isPlayer: saved?.isPlayer,
        referenceImageId: saved?.referenceImageId,
      };
    }) : current.characterFacts,
    currentSceneLabel: sceneChanged ? message.prose : current.currentSceneLabel,
    pendingCompression: reason ? compressionProposal(current, reason) : current.pendingCompression,
  }));
  return sceneChanged && next ? { session: next, message } : null;
}

async function pruneImages(previous: GameSession, next: GameSession): Promise<void> {
  const keep = new Set(ownedImageIds(next));
  const obsolete = ownedImageIds(previous).filter((id) => !keep.has(id));
  if (obsolete.length) await deleteSceneImages(obsolete).catch(() => {});
}

export async function setCharacterPortrait({ read, update, characterId, load }: SessionAccess & {
  characterId: string;
  load: () => Promise<string>;
}): Promise<boolean> {
  const target = read()?.characterFacts.find(({ id }) => id === characterId);
  if (!target) return false;
  const stillCurrent = (session: GameSession) => session.characterFacts.some(
    ({ id, referenceImageId }) => id === characterId && referenceImageId === target.referenceImageId,
  );
  const dataUrl = await load();
  const before = read();
  if (!before || !stillCurrent(before)) return false;

  const referenceImageId = crypto.randomUUID();
  await saveSceneImage(referenceImageId, dataUrl);
  let next: GameSession | null = null;
  try {
    next = update((current) => stillCurrent(current) ? {
      ...current,
      characterFacts: current.characterFacts.map((character) => (
        character.id === characterId ? { ...character, referenceImageId } : character
      )),
    } : null);
  } finally {
    if (!next) await deleteSceneImages([referenceImageId]).catch(() => {});
  }
  if (next) await pruneImages(before, next);
  return Boolean(next);
}

export async function confirmChapter({ read, update, apiKey, models }: Settings & SessionAccess): Promise<void> {
  const session = read();
  if (!session?.pendingCompression || session.activeMessages.length === 0) return;
  const pending = session.pendingCompression;
  const { title, summary } = await compressChapter({ apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session });
  const before = read();
  const next = update((current) => {
    if (current.pendingCompression !== pending || current.turnCount !== session.turnCount) return null;
    return {
      ...current,
      chapters: [...current.chapters, {
        id: crypto.randomUUID(), chapterNumber: current.chapters.length + 1, title, summary,
        compressedAt: new Date().toISOString(),
        turnRange: [current.activeMessages[0].turnNumber, current.turnCount],
      }],
      activeMessages: [],
      pendingCompression: null,
    };
  });
  if (before && next) await pruneImages(before, next);
}

function recentImages(current: GameSession, messages: ChatMessage[]): string[] {
  const oldActiveIds = new Set(current.activeMessages.map(({ sceneImageId }) => sceneImageId));
  const archived = current.recentSceneImageIds.filter((id) => !oldActiveIds.has(id));
  const active = messages.flatMap(({ sceneImageId }) => sceneImageId ? [sceneImageId] : []);
  return [...new Set([...archived, ...active])].slice(-3);
}

const npcPortraitJobs = new Map<string, Promise<boolean>>();

function ensureNpcPortrait(sessionId: string, character: CharacterFacts, scene: string, { read, update, apiKey, models }: SessionAccess & Settings) {
  const key = JSON.stringify([sessionId, character.id]);
  const pending = npcPortraitJobs.get(key);
  if (pending) return pending;
  const job = setCharacterPortrait({
    read, update, characterId: character.id,
    load: () => generateReferencePortrait({
      apiKey, model: models.imageModel,
      subject: {
        name: character.name, role: character.role,
        ...(character.visualAnchor?.trim() ? { visualAnchor: character.visualAnchor } : { scene }),
      },
    }),
  }).finally(() => npcPortraitJobs.delete(key));
  npcPortraitJobs.set(key, job);
  return job;
}

export async function paintScene({
  session, message, read, update, apiKey, models,
}: Settings & Scene & SessionAccess): Promise<void> {
  const sameTurn = (entry: ChatMessage) => entry.id === message.id && entry.prose === message.prose;
  const hasTarget = () => read()?.activeMessages.some(sameTurn);
  if (!hasTarget()) return;

  const direction = await directSceneImagePrompt({
    apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session, latestProse: message.prose,
  });
  const latest = read();
  if (!latest || !hasTarget()) return;
  const match = createCharacterMatcher(latest.characterFacts);
  const mentioned = new Set(match(message.prose + "\n" + direction.primaryPrompt).flatMap(({ characterId }) => characterId ? [characterId] : []));
  const npcs = latest.characterFacts.filter(({ isPlayer, id }) => !isPlayer && mentioned.has(id));
  await Promise.allSettled(npcs.filter(({ referenceImageId }) => !referenceImageId).map((character) =>
    ensureNpcPortrait(latest.id, character, message.prose, { read, update, apiKey, models }),
  ));
  const ready = read();
  if (!ready || !hasTarget()) return;
  const matching = [
    ...ready.characterFacts.filter(({ isPlayer }) => isPlayer),
    ...ready.characterFacts.filter(({ isPlayer, id }) => !isPlayer && mentioned.has(id)),
  ];
  const portraits: { name: string; image: string; id: string }[] = [];
  for (const { name, referenceImageId } of matching) {
    if (!referenceImageId) continue;
    const image = await loadSceneImage(referenceImageId).catch(() => null);
    if (image) portraits.push({ name, image, id: referenceImageId });
    if (portraits.length === 3) break;
  }
  const recentLimit = 3 - portraits.length;
  const recent = recentLimit ? await Promise.all(
    ready.recentSceneImageIds.filter((id) => !portraits.some((portrait) => portrait.id === id))
      .slice(-3).map((id) => loadSceneImage(id).catch(() => null)),
  ) : [];
  const referenceImages = [...portraits.map(({ image }) => image), ...recent.filter((image) => image !== null).slice(-recentLimit)];
  const labels = portraits.map(({ name }, index) => `Reference image ${index + 1}: appearance of ${name}. Match their identity when depicted; do not add them if they are not in the scene or copy the portrait's staging.`);
  const primaryPrompt = [
    direction.primaryPrompt,
    ...(ready.playerProperties ? [
      "If the player character is depicted, preserve these character properties and their proportions relative to the scene. Do not add the player if absent: " + JSON.stringify(ready.playerProperties),
    ] : []),
    ...labels,
  ].join("\n");
  if (!hasTarget()) return;
  const dataUrl = await generateSceneImage({
    apiKey, model: models.imageModel, primaryPrompt,
    referenceImages,
  });
  if (!hasTarget()) return;

  const imageId = crypto.randomUUID();
  await saveSceneImage(imageId, dataUrl);

  const before = read();
  let next: GameSession | null = null;
  try {
    next = update((current) => {
      if (!current.activeMessages.some(sameTurn)) return null;
      const activeMessages = current.activeMessages.map((entry) => entry.id === message.id
        ? { ...entry, sceneImageId: imageId, scenePrompt: primaryPrompt }
        : entry);
      return {
        ...current, activeMessages,
        recentSceneImageIds: recentImages(current, activeMessages),
        visualContinuityLedger: current.currentSceneLabel === message.prose
          ? direction.ledger || current.visualContinuityLedger
          : current.visualContinuityLedger,
      };
    });
  } finally {
    if (!next) await deleteSceneImages([imageId]).catch(() => {});
  }
  if (before && next) await pruneImages(before, next);
}
