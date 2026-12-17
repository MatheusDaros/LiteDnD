import {
  compressChapter,
  directSceneImagePrompt,
  evaluateTurnDecisions,
  extractCharacterFacts,
  generateSceneImage,
  streamNarration,
} from "../lib/geminiClient";
import { parseGmResponse } from "../lib/parser";
import { buildNarrationContext, WORLD_SIMULATION_SYSTEM_PROMPT } from "../lib/prompts";
import { deleteSceneImages, loadSceneImage, saveSceneImage } from "../lib/storage";
import type { ChatMessage, GameSession, ModelConfig, PendingCompression } from "../lib/types";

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
      apiKey, model: models.mechanicsModel, session: narrated, latestGmRaw: raw,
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
    characterFacts: facts ? facts.map(({ id, name, role, knownFacts, ignorantOf, visualAnchor }) => ({
      id, name, role, knownFacts, ignorantOf, visualAnchor,
      referenceImageId: current.characterFacts.find((character) => character.id === id)?.referenceImageId,
    })) : current.characterFacts,
    currentSceneLabel: sceneChanged ? message.prose : current.currentSceneLabel,
    pendingCompression: reason ? compressionProposal(current, reason) : current.pendingCompression,
  }));
  return sceneChanged && next ? { session: next, message } : null;
}

export function ownedImageIds(session: GameSession): string[] {
  return [...new Set([
    ...session.recentSceneImageIds,
    ...session.activeMessages.flatMap(({ sceneImageId }) => sceneImageId ? [sceneImageId] : []),
    ...session.characterFacts.flatMap(({ referenceImageId }) => referenceImageId ? [referenceImageId] : []),
  ])];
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
  const { title, summary } = await compressChapter({ apiKey, model: models.mechanicsModel, session });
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

export async function paintScene({
  session, message, read, update, apiKey, models,
}: Settings & Scene & SessionAccess): Promise<void> {
  const hasTarget = () => read()?.activeMessages.some(({ id }) => id === message.id);
  if (!hasTarget()) return;

  const direction = await directSceneImagePrompt({
    apiKey, model: models.mechanicsModel, session, latestProse: message.prose,
  });
  const latest = read();
  if (!latest || !hasTarget()) return;
  const sceneText = (message.prose + " " + direction.primaryPrompt).toLowerCase();
  const matching = latest.characterFacts.filter(({ name, referenceImageId }) => (
    referenceImageId && sceneText.includes(name.toLowerCase())
  ));
  const portraits: { name: string; image: string }[] = [];
  for (const { name, referenceImageId } of matching) {
    if (!referenceImageId) continue;
    const image = await loadSceneImage(referenceImageId).catch(() => null);
    if (image) portraits.push({ name, image });
    if (portraits.length === 2) break;
  }
  const recentLimit = 3 - portraits.length;
  const recent = await Promise.all(
    latest.recentSceneImageIds.slice(-3).map((id) => loadSceneImage(id).catch(() => null)),
  );
  const referenceImages = [...portraits.map(({ image }) => image), ...recent.filter((image) => image !== null).slice(-recentLimit)];
  const labels = portraits.map(({ name }, index) => `Reference image ${index + 1}: appearance of ${name}. Use this for facial identity, not staging.`);
  const primaryPrompt = [direction.primaryPrompt, ...labels].join("\n");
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
      if (!current.activeMessages.some(({ id }) => id === message.id)) return null;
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
