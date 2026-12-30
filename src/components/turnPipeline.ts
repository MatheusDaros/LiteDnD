import {
  assessDiceGate,
  bakePlayerAction,
  compressChapter,
  generateTurnaroundReferences,
  assessDialogueInterruption,
  assessSceneVolatility,
  assessItemsChanged,
  generateIdentityCard,
  deepenNpcThought,
  revealNpcThought,
  directSceneImagePrompt,
  evaluateTurnDecisions,
  extractLedgerUpdate,
  inferArrivalRelationships,
  inferStartingRelationships,
  generateReferencePortrait,
  generateSceneImage,
  planDiceCheck,
  recallNarrationJournalMemories,
  streamNarration,
  observePlayerPreference,
  summarizeConversation,
  assessDanger,
  classifyVectors,
  type JournalMemoryRecall,
  type StartingRelationship,
} from "../lib/geminiClient";
import { applyChapterGrowth, playerMechanics, rollDiceCheck, type DiceCheckPlan, type DiceRollResult, type PendingDiceCheck } from "../lib/dice";
import { assessChapterGrowth } from "../lib/geminiClient";
import { createCharacterMatcher } from "../lib/characterLinks";
import { stripDialogueMarkup } from "../lib/dialogue";
import { applyLedgerPatch, diffInventory, type CampaignLedgerPatch, type LedgerRejection, isDead } from "../lib/ledger";
import { retrievePreciseJournal } from "../lib/ledgerRetrieval";
import { parseGmResponse, singleActionVectors, splitVoicedIntent } from "../lib/parser";
import { extractInlineThoughts, type UnresolvedInlineThought } from "../lib/inlineThoughts";
import { canFileRecommendation, normalizeRecommendationFingerprint } from "../lib/narrator";
import { narratorPromptOptions, resolveActiveNarrator } from "../lib/playerNarrator";
import { loadPlayerProfile, loadUiConfig, savePlayerProfile } from "../lib/storage";
import { buildDialogueContext, buildNarrationContext, chapterDecisionContext, diceBindingBlock, DIALOGUE_SYSTEM_PROMPT, withPlayerWords, WORLD_SIMULATION_SYSTEM_PROMPT } from "../lib/prompts";
import { sessionGenerationCostReporter } from "../lib/generationCostQueue";
import type { GenerationCostReporter } from "../lib/generationCosts";
import type { TurnProgressPhase } from "../lib/turnProgress";
import { messageSceneImageIds, ownedImageIds } from "../lib/sessionImages";
import { deleteSceneImages, loadSceneImage, saveSceneImage } from "../lib/storage";
import { activeDanger, endedElsewhere, inEncounter } from "../lib/danger";
import { driveSyncBusyStore } from "../lib/driveSyncBusy";
import type { ActiveDialogue, CharacterFacts, ChatMessage, ConversationShift, DangerReading, GameSession, ModelConfig, PendingCompression, StoryBlock, TurnMemorySnapshot, TurnVariant, VectorKind } from "../lib/types";

type Settings = { apiKey: string; models: ModelConfig; /** Called when a background step is tried again, so the turn takes longer. */ onRetry?: () => void };
type GenerationToggle = boolean | (() => boolean);
export type SessionUpdate = (transform: (current: GameSession) => GameSession | null, options?: { touchUpdatedAt?: boolean }) => GameSession | null;
type SessionAccess = { read: () => GameSession | null; update: SessionUpdate };
type Scene = { session: GameSession; message: ChatMessage };
export type TurnProgressHandler = (phase: TurnProgressPhase) => void;

export class TurnCommitError extends Error {
  constructor(readonly reason: "commit-refused" | "sync-busy" | "stale") {
    super(reason === "sync-busy"
      ? "Drive sync is still busy."
      : reason === "stale"
        ? "The story changed on another device while this turn was being written."
        : "The session refused the completed turn.");
    this.name = "TurnCommitError";
  }
}

function isNarrationSessionCurrent(current: GameSession, original: GameSession): boolean {
  return current.turnCount === original.turnCount
    && current.activeMessages.at(-1)?.id === original.activeMessages.at(-1)?.id;
}

function waitForDriveSyncToClear(signal?: AbortSignal): Promise<boolean> {
  if (!driveSyncBusyStore.read()) return Promise.resolve(true);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe = () => {};
    const finish = (cleared: boolean) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      signal?.removeEventListener("abort", abort);
      resolve(cleared);
    };
    const check = () => {
      if (!driveSyncBusyStore.read()) finish(true);
    };
    const abort = () => finish(false);
    unsubscribe = driveSyncBusyStore.subscribe(check);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    else check();
  });
}

async function streamVisibleNarration(
  options: Omit<Parameters<typeof streamNarration>[0], "onChunk" | "onBusyRetry">,
  onProse: (prose: string) => void,
  onProgress?: TurnProgressHandler,
  dialogue = false,
  characters: CharacterFacts[] = [],
  onRetry?: () => void,
) {
  let streamed = "";
  let pushed = "";
  let writing = false;
  let frame: number | undefined;
  function publish(parsed: ReturnType<typeof parseGmResponse>, started: boolean) {
    if (!writing && started) {
      writing = true;
      onProgress?.("writing");
    }
    if (parsed.prose !== pushed) {
      pushed = parsed.prose;
      onProse(pushed);
    }
  }
  function parseDraft() {
    frame = undefined;
    const base = parseGmResponse(streamed);
    const parsed = { ...base, prose: extractInlineThoughts(base.prose, characters).prose };
    publish(parsed, dialogue ? Boolean(streamed.trim()) : parsed.gmTick !== null || Boolean(parsed.prose));
  }
  try {
    const raw = await streamNarration({
      ...options,
      onBusyRetry() {
        onRetry?.();
        onProgress?.("busy");
      },
      onChunk(chunk) {
        streamed += chunk;
        if (typeof requestAnimationFrame === "undefined") parseDraft();
        else if (frame === undefined) frame = requestAnimationFrame(parseDraft);
      },
    });
    const base = parseGmResponse(raw);
    const extracted = extractInlineThoughts(base.prose, characters, { deferUnresolved: true });
    const unresolvedThoughts = dialogue ? [] : extracted.unresolved;
    const parsed = { ...base, prose: extracted.prose };
    publish(parsed, dialogue ? Boolean(raw.trim()) : parsed.gmTick !== null || Boolean(parsed.prose));
    return {
      raw: extractInlineThoughts(raw, characters).prose,
      parsed,
      proseWithThoughts: base.prose,
      inlineThoughts: extracted.thoughts.map((thought) => ({ ...thought, id: crypto.randomUUID() })),
      unresolvedThoughts,
    };
  } finally {
    if (frame !== undefined) cancelAnimationFrame(frame);
  }
}

function resolveUnresolvedThoughts(
  unresolved: UnresolvedInlineThought[],
  characters: CharacterFacts[],
): NonNullable<ChatMessage["inlineThoughts"]> {
  return unresolved.flatMap(({ name, text, offset }) => {
    const normalizedName = name.trim().toLowerCase();
    const matches = characters.filter((character) => character.name.trim().toLowerCase() === normalizedName);
    if (matches.length !== 1 || matches[0].isPlayer) return [];
    return [{ id: crypto.randomUUID(), characterId: matches[0].id, text, offset }];
  });
}

function appendThoughtsByOffset(
  current: ChatMessage["inlineThoughts"],
  additions: NonNullable<ChatMessage["inlineThoughts"]>,
): ChatMessage["inlineThoughts"] {
  if (!additions.length) return current;
  return [...(current ?? []), ...additions]
    .map((thought, order) => ({ thought, order }))
    .sort((a, b) => a.thought.offset - b.thought.offset || a.order - b.order)
    .map(({ thought }) => thought);
}

function costReporter(sessionId: string, update: SessionUpdate, turnNumber?: number): GenerationCostReporter {
  return sessionGenerationCostReporter(sessionId, update, turnNumber);
}

function sameVectors(current: string[] | undefined, expected: string[]): boolean {
  return Boolean(current && current.length === expected.length && current.every((vector, index) => vector === expected[index]));
}

function saveVectorClassification(
  message: ChatMessage,
  vectorKinds: (VectorKind | null)[],
  update: SessionUpdate,
): void {
  const vectors = message.vectors;
  if (!vectors?.length || vectorKinds.length !== vectors.length) return;
  update((current) => {
    const existing = current.activeMessages.find(({ id }) => id === message.id);
    if (!existing || existing.rawText !== message.rawText || existing.prose !== message.prose
      || existing.createdAt !== message.createdAt || existing.canonIndex !== message.canonIndex
      || !sameVectors(existing.vectors, vectors)) return null;
    if (existing.canonIndex !== undefined) {
      const variant = existing.variants?.[existing.canonIndex];
      if (!variant || variant.rawText !== message.rawText || !sameVectors(variant.vectors, vectors)) return null;
    }
    const variants = existing.canonIndex !== undefined
      ? existing.variants?.map((variant, index) => index === existing.canonIndex ? { ...variant, vectorKinds } : variant)
      : existing.variants;
    return {
      ...current,
      activeMessages: current.activeMessages.map((entry) => entry.id === message.id
        ? { ...entry, vectorKinds, ...(variants ? { variants } : {}) }
        : entry),
    };
  });
}

function openingMessageSignature(session: GameSession): string | undefined {
  const message = session.activeMessages.find(({ role, turnNumber, closingBeat, dialogue }) =>
    role === "gm" && turnNumber === 1 && !closingBeat && !dialogue);
  return message ? `${message.id}\u0000${message.createdAt}\u0000${message.rawText}\u0000${message.canonIndex ?? 0}` : undefined;
}

function openingIsLatestGm(session: GameSession, signature: string): boolean {
  const opening = session.activeMessages.find(({ role, turnNumber, closingBeat, dialogue }) =>
    role === "gm" && turnNumber === 1 && !closingBeat && !dialogue);
  return openingMessageSignature(session) === signature &&
    session.activeMessages.findLast(({ role }) => role === "gm")?.id === opening?.id;
}

const startingRelationshipInferenceInFlight = new Set<string>();

function startingRelationshipPatch(items: StartingRelationship[], session: GameSession): CampaignLedgerPatch {
  const npcs = new Map(session.characterFacts.filter(({ isPlayer }) => !isPlayer).map((character) => [character.id, character]));
  const journal = items.flatMap((item) => {
    const character = npcs.get(item.characterId);
    if (!character) throw new Error("Starting relationship references an unknown character.");
    // prior ties are judged on a −2..2 scale; ×2 keeps ±2 at a full tier (Tier 1 / −100) under 25 points per unit
    const trust = Math.max(-2, Math.min(2, item.trust)) * 2;
    const warmth = Math.max(-2, Math.min(2, item.warmth)) * 2;
    const respectFear = Math.max(-2, Math.min(2, item.respect)) * 2;
    const targets = {
      id: item.characterId,
      ...(trust !== 0 ? { trust } : {}),
      ...(warmth !== 0 ? { warmth } : {}),
      ...(respectFear !== 0 ? { respectFear } : {}),
    };
    if (!trust && !warmth && !respectFear && !item.history.trim()) return [];
    return [{
      id: `starting-relationship-${item.characterId}`,
      kind: "relationship" as const,
      provenance: "world" as const,
      text: item.history,
      importance: 3,
      witnessIds: [],
      informedIds: [item.characterId],
      tags: [character.name.toLowerCase(), "relationship"],
      locationResolution: "unknown" as const,
      socialImpact: { targets: [targets] },
    }];
  });
  return { journal };
}

function markPriorTiesChecked(characterFacts: CharacterFacts[], characterIds: ReadonlySet<string>): CharacterFacts[] {
  return characterFacts.map((character) =>
    !character.isPlayer && characterIds.has(character.id) && !character.priorTieChecked
      ? { ...character, priorTieChecked: true }
      : character);
}

export async function inferStartingRelationshipsInBackground({
  session, apiKey, models, read, update,
}: Settings & { session: GameSession; read: () => GameSession | null; update: SessionUpdate }): Promise<void> {
  const signature = openingMessageSignature(session);
  if (!signature || session.startingRelationshipsDone || !session.characterFacts.some(({ isPlayer }) => !isPlayer) ||
    !openingIsLatestGm(session, signature)) return;
  const key = JSON.stringify([session.id, signature]);
  if (startingRelationshipInferenceInFlight.has(key)) return;
  startingRelationshipInferenceInFlight.add(key);
  try {
    const current = read();
    if (!current || current.id !== session.id || current.startingRelationshipsDone ||
      !current.characterFacts.some(({ isPlayer }) => !isPlayer) || !openingIsLatestGm(current, signature)) return;
    const consideredIds = new Set(current.characterFacts.filter(({ isPlayer }) => !isPlayer).map(({ id }) => id));
    const relationships = await inferStartingRelationships({
      apiKey, model: models.mechanicsModel, session: current,
      onGenerationCost: costReporter(current.id, update, 1),
    });
    let rejected: LedgerRejection[] = [];
    update((current) => {
      if (current.id !== session.id || current.startingRelationshipsDone ||
        !current.characterFacts.some(({ isPlayer }) => !isPlayer) || !openingIsLatestGm(current, signature)) return null;
      if (!relationships.length) return {
        ...current, startingRelationshipsDone: true,
        characterFacts: markPriorTiesChecked(current.characterFacts, consideredIds),
      };
      const patch = startingRelationshipPatch(relationships, current);
      if (!patch.journal?.length) return {
        ...current, startingRelationshipsDone: true,
        characterFacts: markPriorTiesChecked(current.characterFacts, consideredIds),
      };
      const applied = applyLedgerPatch({ characterFacts: current.characterFacts, ledger: current.ledger }, patch, 1);
      rejected = applied.rejected;
      const rejectedJournalIndexes = new Set(rejected.filter(({ section }) => section === "journal").map(({ index }) => index));
      const accepted = patch.journal?.filter((_, index) => !rejectedJournalIndexes.has(index)) ?? [];
      const opening = current.activeMessages.find(({ role, turnNumber, closingBeat, dialogue }) =>
        role === "gm" && turnNumber === 1 && !closingBeat && !dialogue);
      if (!opening) return null;
      const activeIndex = current.activeMessages.indexOf(opening);
      if (activeIndex < 0) return null;
      const priorPatch = opening.ledgerPatch ?? {};
      const ledgerPatch = { ...priorPatch, journal: [...(priorPatch.journal ?? []), ...accepted] };
      const activeMessages = [...current.activeMessages];
      const memoryRejections = rejected.map((entry) => `${entry.section}[${entry.index}]: ${entry.reason}`);
      activeMessages[activeIndex] = {
        ...opening, ledgerPatch,
        ...(memoryRejections.length ? { memoryRejections: [...(opening.memoryRejections ?? []), ...memoryRejections] } : {}),
      };
      return {
        ...current, startingRelationshipsDone: true,
        characterFacts: markPriorTiesChecked(applied.characterFacts, consideredIds),
        ledger: applied.ledger, activeMessages,
      };
    });
    if (rejected.length) console.warn("Rejected invalid starting relationship entries", rejected);
  } catch (error) {
    console.warn("Starting relationship inference failed", error);
  } finally {
    startingRelationshipInferenceInFlight.delete(key);
  }
}

function hasEstablishedRelationship(session: GameSession, characterId: string): boolean {
  return session.ledger.journal.some((entry) =>
    entry.kind === "relationship" &&
    entry.socialImpact?.targets.some(({ id }) => id === characterId));
}

function arrivalInferenceBlockedByOpening(session: GameSession): boolean {
  const latest = session.activeMessages.findLast(({ role }) => role === "gm");
  return session.startingRelationshipsDone !== true && latest?.turnNumber === 1;
}

function arrivalAnchorSignature(message: ChatMessage): string {
  return `${message.id}\u0000${message.createdAt}\u0000${message.rawText}\u0000${message.prose}\u0000${message.canonIndex ?? 0}`;
}

function eligibleArrivalCharacters(session: GameSession, characterIds: ReadonlySet<string>): CharacterFacts[] {
  return session.characterFacts.filter((character) =>
    !character.isPlayer && characterIds.has(character.id) && !character.priorTieChecked &&
    !hasEstablishedRelationship(session, character.id));
}

function arrivalRelationshipGroups(session: GameSession): {
  anchor: ChatMessage;
  signature: string;
  characters: CharacterFacts[];
  unseenCharacterIds: ReadonlySet<string>;
}[] {
  if (arrivalInferenceBlockedByOpening(session)) return [];
  const messages = session.activeMessages.filter(({ role }) => role === "gm");
  const opening = messages[0];
  if (!opening) return [];
  const candidates = session.characterFacts.filter((character) =>
    !character.isPlayer && !character.priorTieChecked && !hasEstablishedRelationship(session, character.id));
  if (!candidates.length) return [];
  const firstPatchByCharacter = new Map<string, ChatMessage>();
  for (const message of messages) {
    for (const { id } of message.ledgerPatch?.characters ?? []) {
      if (!firstPatchByCharacter.has(id)) firstPatchByCharacter.set(id, message);
    }
  }
  const matcher = createCharacterMatcher(session.characterFacts);
  const mentionedByMessage = new Map(messages.map((message) => [
    message.id,
    new Set(matcher(message.prose).flatMap(({ characterId }) => characterId ? [characterId] : [])),
  ]));
  const groups = new Map<string, {
    anchor: ChatMessage;
    signature: string;
    characters: CharacterFacts[];
    unseenCharacterIds: Set<string>;
  }>();
  for (const character of candidates) {
    const firstPatch = firstPatchByCharacter.get(character.id);
    const firstMention = firstPatch ? undefined : messages.find((message) => mentionedByMessage.get(message.id)?.has(character.id));
    const anchor = firstPatch ?? firstMention ?? opening;
    const group = groups.get(anchor.id) ?? {
      anchor, signature: arrivalAnchorSignature(anchor), characters: [], unseenCharacterIds: new Set<string>(),
    };
    group.characters.push(character);
    if (!firstPatch && !firstMention) group.unseenCharacterIds.add(character.id);
    groups.set(anchor.id, group);
  }
  return [...groups.values()];
}

function arrivalRelationshipPatch(items: StartingRelationship[], characters: CharacterFacts[]): CampaignLedgerPatch {
  const npcs = new Map(characters.filter(({ isPlayer }) => !isPlayer).map((character) => [character.id, character]));
  const journal = items.flatMap((item) => {
    const character = npcs.get(item.characterId);
    if (!character) throw new Error("Arrival relationship references an unknown character.");
    // prior ties are judged on a −2..2 scale; ×2 keeps ±2 at a full tier (Tier 1 / −100) under 25 points per unit
    const trust = Math.max(-2, Math.min(2, item.trust)) * 2;
    const warmth = Math.max(-2, Math.min(2, item.warmth)) * 2;
    const respectFear = Math.max(-2, Math.min(2, item.respect)) * 2;
    const targets = {
      id: item.characterId,
      ...(trust !== 0 ? { trust } : {}),
      ...(warmth !== 0 ? { warmth } : {}),
      ...(respectFear !== 0 ? { respectFear } : {}),
    };
    if (!trust && !warmth && !respectFear && !item.history.trim()) return [];
    return [{
      id: `prior-tie-${item.characterId}`,
      kind: "relationship" as const,
      provenance: "world" as const,
      text: item.history,
      importance: 3,
      witnessIds: [],
      informedIds: [item.characterId],
      tags: [character.name.toLowerCase(), "relationship"],
      locationResolution: "unknown" as const,
      socialImpact: { targets: [targets] },
    }];
  });
  return { journal };
}

const arrivalRelationshipInferenceInFlight = new Set<string>();
const arrivalRelationshipInferenceQueues = new Map<string, Promise<void>>();

async function inferArrivalRelationshipGroup({
  sessionId, anchorId, signature, characterIds, unseenCharacterIds, apiKey, models, read, update,
}: Settings & SessionAccess & {
  sessionId: string;
  anchorId: string;
  signature: string;
  characterIds: ReadonlySet<string>;
  unseenCharacterIds: ReadonlySet<string>;
}): Promise<void> {
  const before = read();
  if (!before || before.id !== sessionId || arrivalInferenceBlockedByOpening(before)) return;
  const anchor = before.activeMessages.find(({ id, role }) => id === anchorId && role === "gm");
  if (!anchor || arrivalAnchorSignature(anchor) !== signature) return;
  const characters = eligibleArrivalCharacters(before, characterIds);
  if (!characters.length) return;
  const relationships = await inferArrivalRelationships({
    apiKey, model: models.mechanicsModel, session: before, characters, anchorMessage: anchor,
    unseenCharacterIds,
    onGenerationCost: costReporter(sessionId, update, anchor.turnNumber),
  });
  let rejected: LedgerRejection[] = [];
  update((current) => {
    if (current.id !== sessionId || arrivalInferenceBlockedByOpening(current)) return null;
    const currentAnchor = current.activeMessages.find(({ id, role }) => id === anchorId && role === "gm");
    if (!currentAnchor || arrivalAnchorSignature(currentAnchor) !== signature) return null;
    const currentCharacters = eligibleArrivalCharacters(current, characterIds);
    if (!currentCharacters.length) return null;
    const currentIds = new Set(currentCharacters.map(({ id }) => id));
    const patch = arrivalRelationshipPatch(
      relationships.filter(({ characterId }) => currentIds.has(characterId)),
      currentCharacters,
    );
    const applied = applyLedgerPatch(
      { characterFacts: current.characterFacts, ledger: current.ledger },
      patch,
      currentAnchor.turnNumber,
    );
    rejected = applied.rejected;
    const rejectedJournalIndexes = new Set(rejected.filter(({ section }) => section === "journal").map(({ index }) => index));
    const accepted = patch.journal?.filter((_, index) => !rejectedJournalIndexes.has(index)) ?? [];
    const activeMessages = accepted.length
      ? current.activeMessages.map((message) => message.id === anchorId ? {
        ...message,
        ledgerPatch: {
          ...(message.ledgerPatch ?? {}),
          journal: [...(message.ledgerPatch?.journal ?? []), ...accepted],
        },
      } : message)
      : current.activeMessages;
    return {
      ...current,
      activeMessages,
      characterFacts: markPriorTiesChecked(applied.characterFacts, currentIds),
      ledger: applied.ledger,
    };
  });
  if (rejected.length) console.warn("Rejected invalid arrival relationship entries", rejected);
}

export async function inferArrivalRelationshipsInBackground({
  session, apiKey, models, read, update,
}: Settings & SessionAccess & { session: GameSession }): Promise<void> {
  const current = read();
  if (!current || current.id !== session.id) return;
  const groups = arrivalRelationshipGroups(current);
  const jobs: Promise<void>[] = [];
  for (const group of groups) {
    const key = JSON.stringify([current.id, group.anchor.id]);
    if (arrivalRelationshipInferenceInFlight.has(key)) continue;
    arrivalRelationshipInferenceInFlight.add(key);
    const previous = arrivalRelationshipInferenceQueues.get(current.id) ?? Promise.resolve();
    const job = previous.catch(() => undefined)
      .then(() => inferArrivalRelationshipGroup({
        sessionId: current.id, anchorId: group.anchor.id, signature: group.signature,
        characterIds: new Set(group.characters.map(({ id }) => id)),
        unseenCharacterIds: group.unseenCharacterIds,
        apiKey, models, read, update,
      }))
      .catch((error) => console.warn("Arrival relationship inference failed", error))
      .finally(() => {
        arrivalRelationshipInferenceInFlight.delete(key);
        if (arrivalRelationshipInferenceQueues.get(current.id) === job) arrivalRelationshipInferenceQueues.delete(current.id);
      });
    arrivalRelationshipInferenceQueues.set(current.id, job);
    jobs.push(job);
  }
  await Promise.all(jobs);
}

function generationEnabled(value: GenerationToggle | undefined): boolean {
  return typeof value === "function" ? value() : value !== false;
}

const chapterCommand = /^\s*\/(compress|end-?chapter)/i;
const oocAside = /^\s*(\(\s*ooc|\[ooc)/i;

/** Mid-encounter an aside stays part of the player's action, since no chapter can end there. */
export function asksToEndChapter(session: GameSession, input: string): boolean {
  return chapterCommand.test(input) || (!inEncounter(session) && oocAside.test(input));
}

export function compressionProposal(session: GameSession, reason: string): PendingCompression {
  return { reason, suggestedTitle: "Chapter " + (session.chapters.length + 1) };
}



function withCurrentReferenceImages(characterFacts: CharacterFacts[], currentFacts: readonly CharacterFacts[]): CharacterFacts[] {
  const currentReferences = new Map(currentFacts.map(({ id, referenceImageId, turnaroundImageIds }) => [id, { referenceImageId, turnaroundImageIds }]));
  return characterFacts.map((character) => {
    const carried = currentReferences.get(character.id);
    const next = { ...character };
    if (carried?.referenceImageId) next.referenceImageId = carried.referenceImageId;
    else delete next.referenceImageId;
    if (carried?.turnaroundImageIds?.length) next.turnaroundImageIds = carried.turnaroundImageIds;
    else delete next.turnaroundImageIds;
    return next;
  });
}


export function replaceTurnMemorySnapshots(session: GameSession, messageId: string, memoryBefore: TurnMemorySnapshot): GameSession {
  return {
    ...session,
    activeMessages: session.activeMessages.map((entry) => {
      // the branch point dies with the snapshot: once memoryBefore is gone there is no faithful
      // rollback, so variants and replay patches are dead weight — canon is solidified forever
      const canon = entry.canonIndex === undefined ? undefined : entry.variants?.[entry.canonIndex];
      const stripped = (entry.memoryBefore || entry.variants) ? {
        ...entry, createdAt: canon?.createdAt ?? entry.createdAt, inlineThoughts: canon?.inlineThoughts ?? entry.inlineThoughts,
        memoryBefore: undefined, variants: undefined, canonIndex: undefined, ledgerPatch: undefined,
      } : entry;
      return entry.id === messageId && entry.role === "gm" ? { ...stripped, memoryBefore } : stripped;
    }),
  };
}

export function turnRollbackBlockReason(session: GameSession, messageId?: string): string | undefined {
  if (session.pendingCompression) return "Choose whether to end the chapter before changing this turn.";
  if (session.activeDialogue) return "Finish the conversation before changing this turn.";
  if (session.pendingDiceCheck) return "Finish the pending dice check before changing this turn.";
  const index = session.activeMessages.findLastIndex(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
  const latest = session.activeMessages[index];
  if (messageId && latest?.id !== messageId) return "This is no longer the latest narration.";
  // a conversation that followed this narration extracted its outcomes at exit — rewinding
  // would erase them from the ledger while the transcript still shows the dialogue
  if (session.activeMessages.slice(index + 1).some(({ dialogue }) => dialogue)) return "A conversation has followed this narration, so the turn can no longer be changed.";
  return undefined;
}

function inlineThoughtSeeds(thoughts: ChatMessage["inlineThoughts"]): ChatMessage["inlineThoughts"] {
  return thoughts?.map(({ id, characterId, text, offset }) => ({ id, characterId, text, offset }));
}

export function buildEditedTurnSession(
  current: GameSession,
  messageId: string,
  replacement: Pick<ChatMessage, "prose" | "rawText"> & { gmTick?: string; vectors?: string[]; vectorKinds?: ChatMessage["vectorKinds"] },
): { session: GameSession; playerInput: string; assetCharacters: CharacterFacts[] } | null {
  if (turnRollbackBlockReason(current, messageId)) return null;
  const index = current.activeMessages.findLastIndex(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
  const latest = current.activeMessages[index];
  if (!latest || latest.id !== messageId) return null;
  const memoryBefore = latest.memoryBefore ?? { characterFacts: current.characterFacts, ledger: current.ledger };
  const rolledBackFacts = withCurrentReferenceImages(memoryBefore.characterFacts, current.characterFacts);
  const edited: ChatMessage = {
    ...latest,
    ...replacement,
    vectorKinds: replacement.vectors === undefined ? replacement.vectorKinds ?? latest.vectorKinds : undefined,
    thoughts: undefined,
    inlineThoughts: replacement.prose === latest.prose ? inlineThoughtSeeds(latest.inlineThoughts) : undefined,
    memoryBefore,
  };
  const playerInput = current.activeMessages.slice(0, index).findLast(
    ({ role, turnNumber }) => role === "player" && turnNumber === latest.turnNumber,
  )?.rawText ?? "";
  const baselineCharacterIds = new Set(memoryBefore.characterFacts.map(({ id }) => id));
  const assetCharacters = current.characterFacts.filter(({ id }) => !baselineCharacterIds.has(id));
  return {
    playerInput,
    assetCharacters,
    session: {
      ...current,
      characterFacts: rolledBackFacts,
      ledger: memoryBefore.ledger,
      declinedDiceChecks: [],
      activeMessages: current.activeMessages.map((entry) => entry.id === latest.id ? edited : entry),
    },
  };
}



function completeAssetCharacterPatches(patch: CampaignLedgerPatch, assetCharacters: readonly CharacterFacts[]): CampaignLedgerPatch {
  if (!patch.characters?.length || !assetCharacters.length) return patch;
  // fill missing names with the character's CURRENT name as of that point in the patch,
  // not their pre-turn one: a rename earlier in the same patch must not be undone by a
  // later nameless update, which the application layer would read as a second rename back
  const namesById = new Map(assetCharacters.map((character) => [character.id, character.name]));
  return {
    ...patch,
    characters: patch.characters.map((characterPatch) => {
      const known = namesById.get(characterPatch.id);
      if (!known) return characterPatch;
      if (characterPatch.name) {
        namesById.set(characterPatch.id, characterPatch.name);
        return characterPatch;
      }
      return { ...characterPatch, name: known };
    }),
  };
}

function describeRejections(rejected: readonly LedgerRejection[]): string {
  return rejected.map((r) => `- ${r.section}[${r.index}]: ${r.reason}`).join("\n");
}

function patchOperationCount(patch: CampaignLedgerPatch, ledger?: GameSession["ledger"]): number {
  // worldTime counts only as an actual change — a repeat of the current time applies nothing
  const timeChange = patch.worldTime && (!ledger || ledger.worldTime !== patch.worldTime.trim()) ? 1 : 0;
  return (patch.locations?.length ?? 0) + (patch.characters?.length ?? 0) + (patch.inventory?.length ?? 0) + (patch.journal?.length ?? 0) + (patch.retractJournalIds?.length ?? 0)
    + (patch.playerLocationId ? 1 : 0) + (patch.clearPlayerLocation ? 1 : 0) + timeChange;
}

const RETRY_DELAY_MS = 700;
/** A failed ranking can still answer from earlier evidence, but a fresh one is worth another try. */
const freshRecall = ({ degraded, failureStage }: { degraded?: boolean; failureStage?: string }) => !degraded && !failureStage;

/** Tries a background step once more when it throws or settles for a fallback. The second result stands, whatever it is. */
async function onceMore<T>(step: () => Promise<T>, onRetry?: () => void, usable: (result: T) => boolean = () => true): Promise<T> {
  const first = await step().catch((error) => {
    console.warn("Background step failed; trying again", error);
    return null;
  });
  if (first !== null && usable(first)) return first;
  onRetry?.();
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  return step();
}

export function startNarrationRecall({
  session, input, apiKey, models, onRetry, onGenerationCost,
}: Settings & { session: GameSession; input: string; onGenerationCost: GenerationCostReporter }): Promise<JournalMemoryRecall> {
  return onceMore(() => recallNarrationJournalMemories({
    apiKey, model: models.decisionModel, session, playerInput: input, onGenerationCost,
  }), onRetry, freshRecall).catch((error) => {
    console.warn("Journal memory recall failed; using precise deterministic recall", error);
    return { memories: retrievePreciseJournal(session, input, 12), degraded: true };
  });
}

async function extractLedgerWithRetry(args: Parameters<typeof extractLedgerUpdate>[0], probeState: { characterFacts: CharacterFacts[]; ledger: GameSession["ledger"] }, turnNumber: number, onRetry?: () => void): Promise<CampaignLedgerPatch> {
  const complete = (patch: CampaignLedgerPatch) => completeAssetCharacterPatches(patch, args.assetCharacters ?? []);
  const probeRejections = (patch: CampaignLedgerPatch): LedgerRejection[] => {
    try {
      return applyLedgerPatch(probeState, complete(patch), turnNumber).rejected;
    } catch {
      return [];
    }
  };
  // net applied operations: a correction wins only when it preserves at least as much
  // valid content as the original — an under-complete or empty retry never discards valid work
  const netApplied = (patch: CampaignLedgerPatch) => patchOperationCount(complete(patch), probeState.ledger) - probeRejections(patch).length;
  // callers apply the returned patch verbatim, so the completion must be part of the
  // return value — an id-only reference to an asset character validates fine once the
  // name is filled in, but applying the raw patch drops the character entirely
  const first = await onceMore(() => extractLedgerUpdate(args), onRetry);
  const firstRejections = probeRejections(first);
  if (!firstRejections.length) return complete(first);
  let corrected: CampaignLedgerPatch;
  try {
    corrected = await extractLedgerUpdate({ ...args, correctionFeedback: describeRejections(firstRejections) });
  } catch {
    return complete(first);
  }
  const firstNet = patchOperationCount(complete(first), probeState.ledger) - firstRejections.length;
  const correctedNet = netApplied(corrected);
  return complete(correctedNet >= firstNet ? corrected : first);
}

export type TurnEditReplacement = Pick<ChatMessage, "prose" | "rawText"> & {
  gmTick?: string;
  vectors?: string[];
  vectorKinds?: ChatMessage["vectorKinds"];
};

export async function rewriteEditedTurnMemory({
  read, update, messageId, replacement, apiKey, models,
}: Settings & SessionAccess & {
  messageId: string;
  replacement: TurnEditReplacement;
}): Promise<{ rejected: LedgerRejection[] }> {
  const current = read();
  if (!current) throw new Error("This campaign is no longer available.");
  const candidate = buildEditedTurnSession(current, messageId, replacement);
  if (!candidate) throw new Error(turnRollbackBlockReason(current, messageId) ?? "This is no longer the latest GM turn.");
  const turnNumber = candidate.session.activeMessages.findLast(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue)?.turnNumber;
  const onGenerationCost = costReporter(current.id, update, turnNumber);
  const before = { ...candidate.session, activeMessages: candidate.session.activeMessages.slice(0, candidate.session.activeMessages.findIndex(({ id }) => id === messageId)) };
  const [reading, ledgerPatch] = await Promise.all([readDanger({
    session: before, input: candidate.playerInput, prose: replacement.prose, apiKey, models, onGenerationCost,
  }), extractLedgerWithRetry({
    apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
    session: candidate.session, latestGmRaw: replacement.rawText, playerInput: candidate.playerInput, assetCharacters: candidate.assetCharacters,
    onGenerationCost,
  }, { characterFacts: candidate.session.characterFacts, ledger: candidate.session.ledger }, turnNumber ?? candidate.session.turnCount)]);
  const original = current.activeMessages.find(({ id }) => id === messageId);
  // an edit rewords the turn without moving it to another scene
  const danger = endedElsewhere(reading, original?.prose === current.currentSceneLabel || Boolean(original?.danger?.newScene));
  let rejected: LedgerRejection[] = [];
  const saved = update((latestCurrent) => {
    const rebuilt = buildEditedTurnSession(latestCurrent, messageId, replacement);
    if (!rebuilt) return null;
    const latest = latestCurrent.activeMessages.findLast(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
    if (!latest) return null;
    const ledgerUpdate = applyLedgerPatch(
      { characterFacts: rebuilt.session.characterFacts, ledger: rebuilt.session.ledger },
      completeAssetCharacterPatches(ledgerPatch, rebuilt.assetCharacters),
      latest.turnNumber,
    );
    rejected = ledgerUpdate.rejected;
    const inventoryDelta = diffInventory(rebuilt.session.ledger.inventory, ledgerUpdate.ledger.inventory);
    return {
      ...rebuilt.session,
      declinedDiceChecks: [],
      activeMessages: rebuilt.session.activeMessages.map((entry) =>
        entry.id === latest.id ? {
          ...entry, danger, inventoryDelta: inventoryDelta.length ? inventoryDelta : undefined,
          memoryRejections: rejected.length ? rejected.map((rejection) => `${rejection.section}[${rejection.index}]: ${rejection.reason}`) : undefined,
          // the edit rewrote this turn's words and memory: any branched variants are answers to
          // the pre-edit fiction and must never be restorable — canon is the edit, solidified
          variants: undefined, canonIndex: undefined, ledgerPatch: undefined, thoughts: undefined,
          inlineThoughts: latest.prose === replacement.prose ? inlineThoughtSeeds(latest.inlineThoughts) : undefined,
        } : entry),
      ...(latest.turnNumber === 1 ? { startingRelationshipsDone: false } : {}),
      characterFacts: withCurrentReferenceImages(ledgerUpdate.characterFacts, latestCurrent.characterFacts),
      ledger: ledgerUpdate.ledger,
      currentSceneLabel: latestCurrent.currentSceneLabel === latest.prose ? replacement.prose : latestCurrent.currentSceneLabel,
    };
  });
  if (!saved) throw new Error("This is no longer the latest GM turn.");
  const editedMessage = saved.activeMessages.find(({ id }) => id === messageId);
  const vectorClassification = editedMessage?.vectors?.length
    ? classifyVectors({ apiKey, model: models.decisionModel, session: saved, narration: editedMessage.prose, vectors: editedMessage.vectors, onGenerationCost })
    : Promise.resolve(null);
  void vectorClassification.then((kinds) => {
    if (kinds && editedMessage) saveVectorClassification(editedMessage, kinds, update);
  }).catch(() => {});
  if (turnNumber === 1) void inferStartingRelationshipsInBackground({ session: saved, apiKey, models, read, update });
  void inferArrivalRelationshipsInBackground({ session: saved, apiKey, models, read, update });
  await pruneImages(current, saved);
  return { rejected };
}

/** Danger survives a failed reading: only a narration that was understood can begin or end it. */
async function readDanger({ session, input, prose, apiKey, models, onGenerationCost }: Settings & {
  /** The story as it stood before the narration being read. */
  session: GameSession;
  input: string;
  prose: string;
  onGenerationCost?: GenerationCostReporter;
}): Promise<DangerReading | undefined> {
  const current = activeDanger(session);
  return assessDanger({ apiKey, model: models.dialogueModel, session, playerInput: input, latestProse: prose, current, onGenerationCost }).catch((error) => {
    console.warn("Danger reading failed", error);
    return current;
  });
}

function rollMayStartDanger(dice?: { plan: DiceCheckPlan; roll: DiceRollResult }): boolean {
  return dice?.plan.outcomes[dice.roll.outcome].mayLeadTo?.kind === "danger";
}

export async function runTurn({
  session, input, typedInput, opening, apiKey, models, read, update, onProse, onFactsError, onRetry, onProgress, onMessage, autoCharacterPortraits = true, dice, recall, startsDanger = false, signal,
}: Settings & {
  session: GameSession;
  input: string;
  typedInput?: string;
  opening: boolean;
  /** The player confirmed an action that leads into danger. */
  startsDanger?: boolean;
  read: () => GameSession | null;
  update: SessionUpdate;
  onProse: (text: string) => void;
  onFactsError: (kind: "extraction-failed" | "validation-rejected") => void;
  onProgress?: TurnProgressHandler;
  onMessage?: (message: ChatMessage, session: GameSession) => void;
  autoCharacterPortraits?: GenerationToggle;
  dice?: { plan: DiceCheckPlan; roll: DiceRollResult };
  recall?: Promise<JournalMemoryRecall>;
  signal?: AbortSignal;
}): Promise<Scene | null> {
  if (session.pendingCompression) return null;
  if (!opening && asksToEndChapter(session, input)) {
    if (session.activeMessages.length) update((current) => inEncounter(current) ? null : {
      ...current, pendingCompression: compressionProposal(current, "Chapter compression requested"),
    });
    return null;
  }

  const turnNumber = session.turnCount + 1;
  const onGenerationCost = costReporter(session.id, update, turnNumber);
  if (!opening) onProgress?.("remembering");
  const recalled: JournalMemoryRecall = opening ? { memories: [] } : await (recall
    ?? startNarrationRecall({ session, input, apiKey, models, onRetry, onGenerationCost }));
  const journalMemories = recalled.memories;
  onProgress?.("planning");
  const { raw, parsed, inlineThoughts, unresolvedThoughts } = await streamVisibleNarration({
    apiKey,
    model: models.narrationModel,
    thinkingLevel: models.narrationThinking,
    systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
    prompt: buildNarrationContext(session, withPlayerWords(input, typedInput), opening, { ...narratorPromptOptions(), journalMemories, mayStartDanger: startsDanger || rollMayStartDanger(dice), ...(recalled.pressures?.length ? { systemPressures: recalled.pressures } : {}), ...(dice ? { diceBinding: diceBindingBlock(dice.plan, dice.roll) } : {}) }),
    onGenerationCost,
    signal,
  }, onProse, onProgress, false, session.characterFacts, onRetry);
  if (!parsed.prose) throw new Error("No visible narration");

  const createdAt = new Date().toISOString();
  const message: ChatMessage = {
    id: crypto.randomUUID(), role: "gm", turnNumber, rawText: raw, prose: parsed.prose, inlineThoughts,
    gmTick: parsed.gmTick ?? undefined, vectors: parsed.vectors, createdAt,
  };
  const diceTranscript = dice ? {
    actionSummary: dice.plan.actionSummary,
    visibility: dice.plan.visibility,
    ...(dice.plan.visibility === "public" ? { outcome: dice.roll.outcome } : {}),
    plan: dice.plan,
    roll: dice.roll,
  } : undefined;
  if (diceTranscript) message.diceCheck = diceTranscript;
  const dangerBefore = activeDanger(session);
  // until this narration has been read, the danger stands where it was
  if (dangerBefore) message.danger = dangerBefore;
  const messages: ChatMessage[] = opening ? [] : [{
    id: crypto.randomUUID(), role: "player", turnNumber, rawText: input, prose: input, createdAt,
    ...(typedInput && typedInput !== input ? { typedInput } : {}),
  }];

  const appendNarration = (current: GameSession) => {
    const next: GameSession = {
      ...current, turnCount: turnNumber, declinedDiceChecks: [], activeMessages: [...current.activeMessages, ...messages, message],
    };
    if (dice) delete next.pendingDiceCheck;
    return next;
  };
  let narrated = update(appendNarration);
  if (!narrated) {
    if (!read() || !driveSyncBusyStore.read()) throw new TurnCommitError("commit-refused");
    if (!await waitForDriveSyncToClear(signal) || signal?.aborted) throw new TurnCommitError("sync-busy");
    const current = read();
    if (!current) throw new TurnCommitError("commit-refused");
    if (!isNarrationSessionCurrent(current, session)) throw new TurnCommitError("stale");
    narrated = update((latest) => isNarrationSessionCurrent(latest, session) ? appendNarration(latest) : null);
    if (!narrated) {
      const latest = read();
      if (!latest) throw new TurnCommitError("commit-refused");
      if (!isNarrationSessionCurrent(latest, session)) throw new TurnCommitError("stale");
      throw new TurnCommitError(driveSyncBusyStore.read() ? "sync-busy" : "commit-refused");
    }
  }

  const vectorClassification = parsed.vectors.length
    ? classifyVectors({ apiKey, model: models.decisionModel, session: narrated, narration: parsed.prose, vectors: parsed.vectors, onGenerationCost }).catch(() => null)
    : Promise.resolve(null);

  onProgress?.("saving");
  const [reading, decisions, ledgerPatch] = await Promise.all([
    readDanger({ session, input, prose: parsed.prose, apiKey, models, onGenerationCost }),
    onceMore(() => evaluateTurnDecisions({
      apiKey, model: models.decisionModel, playerInput: input, previousScene: session.currentSceneLabel,
      latestProse: parsed.prose, isFirstTurn: opening, onGenerationCost,
      chapterContext: chapterDecisionContext(narrated),
      chapterTurnCount: narrated.turnCount - (narrated.chapters.at(-1)?.turnRange[1] ?? 0),
    }), onRetry, ({ degraded }) => !degraded),
    extractLedgerWithRetry({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session: narrated, latestGmRaw: raw, playerInput: withPlayerWords(input, typedInput),
      onGenerationCost,
    }, { characterFacts: narrated.characterFacts, ledger: narrated.ledger }, turnNumber, onRetry).catch((error) => {
      console.warn("Ledger extraction failed entirely", error);
      onFactsError("extraction-failed");
      return null;
    }),
  ]);

  const sceneChanged = opening || decisions.sceneChanged;
  const danger = endedElsewhere(reading, sceneChanged);
  const reason = danger && !danger.ended ? null
    : decisions.isOocCompress ? "Chapter compression requested"
    : decisions.chapterBoundary ? "Chapter/Day boundary detected" : null;
  const next = update((current) => {
    const ledgerUpdate = ledgerPatch ? applyLedgerPatch({ characterFacts: current.characterFacts, ledger: current.ledger }, ledgerPatch, turnNumber) : null;
    const parsedMessage = current.activeMessages.find(({ id }) => id === message.id);
    const resolvedThoughts = ledgerUpdate && parsedMessage?.rawText === message.rawText
      && parsedMessage.createdAt === message.createdAt && parsedMessage.canonIndex === message.canonIndex
      ? resolveUnresolvedThoughts(unresolvedThoughts, ledgerUpdate.characterFacts)
      : [];
    if (ledgerUpdate?.rejected.length) {
      console.warn("Rejected invalid ledger operations", ledgerUpdate.rejected);
      onFactsError("validation-rejected");
    }
    const memoryBefore = { characterFacts: current.characterFacts, ledger: current.ledger, currentSceneLabel: session.currentSceneLabel };
    const withMemorySnapshot = replaceTurnMemorySnapshots(current, message.id, memoryBefore);
    // capture the inventory delta at commit time — render-time diffs would misattribute
    // later dialogue-batch extractions to this narration turn
    const inventoryDelta = ledgerUpdate ? diffInventory(current.ledger.inventory, ledgerUpdate.ledger.inventory) : [];
    const memoryRejections = ledgerUpdate?.rejected.length
      ? ledgerUpdate.rejected.map((rejection) => `${rejection.section}[${rejection.index}]: ${rejection.reason}`)
      : undefined;
    withMemorySnapshot.activeMessages = withMemorySnapshot.activeMessages.map((entry) =>
      entry.id === message.id ? {
        ...entry,
        danger,
        ...(inventoryDelta.length ? { inventoryDelta } : {}),
        ...(memoryRejections ? { memoryRejections } : {}),
        ...(resolvedThoughts.length ? { inlineThoughts: appendThoughtsByOffset(entry.inlineThoughts, resolvedThoughts) } : {}),
        // canon consequences captured at commit time: replaying this patch over memoryBefore
        // restores exactly this generation's world state — the backbone of turn branching
        ...(ledgerPatch ? { ledgerPatch } : {}),
      } : entry);
    return {
      ...withMemorySnapshot,
      characterFacts: ledgerUpdate?.characterFacts ?? current.characterFacts,
      ledger: ledgerUpdate?.ledger ?? current.ledger,
      currentSceneLabel: sceneChanged ? message.prose : current.currentSceneLabel,
      pendingCompression: reason ? compressionProposal(current, reason) : current.pendingCompression,
    };
  });
  if (next) {
    const savedMessage = next.activeMessages.find(({ id }) => id === message.id) ?? message;
    void vectorClassification.then((kinds) => {
      if (kinds) saveVectorClassification(savedMessage, kinds, update);
    }).catch(() => {});
    if (opening) void inferStartingRelationshipsInBackground({ session: next, apiKey, models, read, update });
    void inferArrivalRelationshipsInBackground({ session: next, apiKey, models, read, update });
    await pruneImages(narrated, next);
    onMessage?.(savedMessage, next);
    const match = createCharacterMatcher(next.characterFacts);
    const mentioned = new Set(match(message.prose).flatMap(({ characterId }) => characterId ? [characterId] : []));
    // identity cards are cheap mechanics text, independent of the portrait media toggle:
    // every NPC mentioned in the narration gets a canonical voice and agenda exactly once
    for (const character of next.characterFacts) {
      if (character.isPlayer || (character.characterCard && character.agenda) || !mentioned.has(character.id)) continue;
      void ensureIdentityCard(next.id, character, message.prose, { read, update, apiKey, models }, turnNumber).catch(() => false);
    }
    if (generationEnabled(autoCharacterPortraits)) {
      for (const character of next.characterFacts) {
        if (character.referenceImageId || (!character.isPlayer && !mentioned.has(character.id))) continue;
        void ensureCharacterPortrait(next.id, character, message.prose, { read, update, apiKey, models }, {
          world: next.worldPrompt, physicalProperties: next.playerProperties, turnNumber,
        }).catch(() => false);
      }
    }
  }
  return sceneChanged && next ? { session: next, message: next.activeMessages.find(({ id }) => id === message.id) ?? message } : null;
}



// once per successfully archived chapter, the narrator can propose a durable preference;
// nothing is learned until the player accepts, and a dismissal bars re-proposing it
function observePlayerAfterChapter({ session, chapters, apiKey, models, onGenerationCost }: {
  session: GameSession;
  chapters: GameSession["chapters"];
  apiKey: string;
  models: ModelConfig;
  onGenerationCost?: GenerationCostReporter;
}) {
  const endedChapter = chapters.at(-1);
  if (!endedChapter) return;
  const playerInputs = session.activeMessages
    .filter((message) => message.role === "player")
    .map((message) => message.rawText)
    .slice(-40);
  if (playerInputs.length < 5) return;
  const { persona, profile } = resolveActiveNarrator();
  const existing = profile.notesByNarrator[persona.id] ?? [];
  const declined = profile.recommendations
    .filter((recommendation) => recommendation.narratorId === persona.id && recommendation.status === "dismissed")
    .map(({ note }) => note);
  void observePlayerPreference({
    apiKey,
    model: models.mechanicsModel,
    playerInputs,
    existingNotes: existing.map(({ text }) => text),
    declinedNotes: declined,
    endedChapter: { title: endedChapter.title, summary: endedChapter.summary },
    earlierChapters: chapters.slice(-4, -1).map(({ title, summary }) => ({ title, summary })),
    onGenerationCost,
  }).then((observation) => {
    if (!observation) return;
    const fingerprint = normalizeRecommendationFingerprint(observation.note);
    if (!fingerprint) return;
    const current = loadPlayerProfile();
    if (!canFileRecommendation(current, persona.id, fingerprint)) return;
    savePlayerProfile({
      ...current,
      recommendations: [...current.recommendations, {
        id: crypto.randomUUID(), narratorId: persona.id, proposal: observation.proposal, note: observation.note,
        fingerprint, status: "pending", createdAt: new Date().toISOString(),
      }],
    });
  }).catch(() => undefined);
}

/**
 * Switch which generation of a branched turn is canon. Fully deterministic: rolls the world
 * back to the turn's pre-turn snapshot and replays the target variant's committed extraction
 * patch — no model calls, so arrows are instant and free.
 */
export function switchTurnVariant({ session, messageId, canonIndex }: {
  session: GameSession;
  messageId: string;
  canonIndex: number;
}): GameSession | null {
  if (turnRollbackBlockReason(session, messageId)) return null;
  const index = session.activeMessages.findLastIndex(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
  const latest = session.activeMessages[index];
  if (!latest || latest.id !== messageId) return null;
  if (!latest.memoryBefore || !latest.variants?.length || latest.canonIndex === undefined) return null;
  if (canonIndex < 0 || canonIndex >= latest.variants.length || canonIndex === latest.canonIndex) return null;

  const target = latest.variants[canonIndex];
  const memoryBefore = latest.memoryBefore;
  const rolledBackFacts = withCurrentReferenceImages(memoryBefore.characterFacts, session.characterFacts);
  const ledgerUpdate = target.ledgerPatch
    ? applyLedgerPatch({ characterFacts: rolledBackFacts, ledger: memoryBefore.ledger }, target.ledgerPatch, latest.turnNumber)
    : null;
  if (ledgerUpdate?.rejected.length) {
    console.warn("Rejected invalid ledger operations while switching canon", ledgerUpdate.rejected);
  }
  const finalLedger = ledgerUpdate?.ledger ?? memoryBefore.ledger;
  // identity survives canon switches exactly as it survives regeneration: a portrait or character
  // card generated after the turn is stable identity, not a turn outcome — carry it from the
  // current facts or an NPC existing in only one variant would lose their assets
  // portraits and character cards carry across a switch — surface identity of the same person,
  // generated assets rather than turn outcomes. agendas never carry: they are generated from
  // the discarded telling's own narration, so even the initial want/scheme is colored by events
  // that never happened in the selected branch. a missing agenda is regenerated from canon the
  // next time the character is mentioned — the faithful source for the selected telling
  const currentIdentity = new Map(session.characterFacts.flatMap(({ id, characterCard, referenceImageId, turnaroundImageIds }) =>
    (characterCard || referenceImageId || turnaroundImageIds?.length) ? [[id, { characterCard, referenceImageId, turnaroundImageIds }] as const] : []));
  const finalFacts = (ledgerUpdate?.characterFacts ?? rolledBackFacts).map((character) => {
    const carried = currentIdentity.get(character.id);
    if (!carried) return character;
    return {
      ...character,
      ...(character.referenceImageId || !carried.referenceImageId ? {} : { referenceImageId: carried.referenceImageId }),
      ...(character.turnaroundImageIds?.length || !carried.turnaroundImageIds?.length ? {} : { turnaroundImageIds: carried.turnaroundImageIds }),
      ...(character.characterCard || !carried.characterCard ? {} : { characterCard: carried.characterCard }),
    };
  });
  const inventoryDelta = diffInventory(memoryBefore.ledger.inventory, finalLedger.inventory);

  const message: ChatMessage = {
    ...latest,
    rawText: target.rawText, prose: target.prose, thoughts: undefined, inlineThoughts: target.inlineThoughts,
    gmTick: target.gmTick, vectors: target.vectors, vectorKinds: target.vectorKinds,
    sceneImageId: target.sceneImageId, scenePrompt: target.scenePrompt,
    variants: latest.variants.map((variant, index) => index === latest.canonIndex
      ? { ...variant, sceneImageId: latest.sceneImageId, scenePrompt: latest.scenePrompt }
      : variant),
    canonIndex,
    ledgerPatch: target.ledgerPatch,
    danger: target.danger,
    inventoryDelta: inventoryDelta.length ? inventoryDelta : undefined,
    memoryRejections: ledgerUpdate?.rejected.length
      ? ledgerUpdate.rejected.map((rejection) => `${rejection.section}[${rejection.index}]: ${rejection.reason}`)
      : undefined,
  };
  const activeMessages = session.activeMessages.map((entry) => entry.id === latest.id ? message : entry);
  return {
    ...session,
    ...(latest.turnNumber === 1 ? { startingRelationshipsDone: false } : {}),
    characterFacts: finalFacts,
    ledger: finalLedger,
    declinedDiceChecks: [],
    activeMessages,
    recentSceneImageIds: recentImages(session, activeMessages),
    currentSceneLabel: target.sceneChanged ? target.prose : preTurnSceneLabel(session, latest),
  };
}

function preTurnSceneLabel(session: GameSession, latest: ChatMessage): string {
  return latest.memoryBefore?.currentSceneLabel
    ?? (session.currentSceneLabel === latest.prose || latest.variants?.some(({ prose }) => prose === session.currentSceneLabel)
      ? "" : session.currentSceneLabel);
}

/**
 * Regenerate the latest GM narration in place. The committed dice outcome is
 * preserved unless an edited player input changes the action.
 */
export async function regenerateTurn({
  session, messageId, editedPlayerText, apiKey, models, read, update, onProse, onFactsError, onRetry, onProgress, onMessage, autoCharacterPortraits = true,
}: Settings & {
  session: GameSession;
  messageId: string;
  editedPlayerText?: string;
  read: () => GameSession | null;
  update: SessionUpdate;
  onProse: (text: string) => void;
  onFactsError: (kind: "extraction-failed" | "validation-rejected") => void;
  onProgress?: TurnProgressHandler;
  onMessage?: (message: ChatMessage, session: GameSession) => void;
  autoCharacterPortraits?: GenerationToggle;
}): Promise<(Scene & { sceneChanged: boolean }) | null | "snapshot-unavailable"> {
  if (turnRollbackBlockReason(session, messageId)) return null;
  const index = session.activeMessages.findLastIndex(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
  const latest = session.activeMessages[index];
  if (!latest || latest.id !== messageId) return null;

  // regeneration rewinds to the exact pre-turn snapshot. without it there is no faithful
  // rollback — re-extracting onto post-turn memory would duplicate every consequence the
  // original turn extracted (inventory gains applied twice, journals duplicated).
  if (!latest.memoryBefore) return "snapshot-unavailable";
  const memoryBefore = latest.memoryBefore;
  const rolledBackFacts = withCurrentReferenceImages(memoryBefore.characterFacts, session.characterFacts);
  const precedingMessages = session.activeMessages.slice(0, index);
  const playerMessage = precedingMessages.findLast(
    ({ role, turnNumber }) => role === "player" && turnNumber === latest.turnNumber,
  );
  if (!playerMessage?.rawText || editedPlayerText?.trim() === "") return null;
  const baselineCharacterIds = new Set(memoryBefore.characterFacts.map(({ id }) => id));
  const assetCharacters = session.characterFacts.filter(({ id }) => !baselineCharacterIds.has(id));
  const turnNumber = latest.turnNumber;
  const onGenerationCost = costReporter(session.id, update, turnNumber);
  const preTurn: GameSession = {
    ...session, characterFacts: rolledBackFacts, ledger: memoryBefore.ledger,
    activeMessages: precedingMessages.filter(({ id }) => id !== playerMessage.id),
    currentSceneLabel: preTurnSceneLabel(session, latest), turnCount: turnNumber - 1,
  };
  const changedInput = editedPlayerText !== undefined
    && editedPlayerText.trim() !== (playerMessage.typedInput ?? playerMessage.rawText).trim();
  let playerInput = playerMessage.rawText;
  let dice: { plan: DiceCheckPlan; roll: DiceRollResult } | undefined;
  if (changedInput) {
    onProgress?.("reading");
    const previousGm = preTurn.activeMessages.findLast(({ role }) => role === "gm");
    playerInput = await bakePlayerAction({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
      input: editedPlayerText.trim(), characterName: rolledBackFacts.find(({ isPlayer }) => isPlayer)?.name ?? "the player character",
      sceneExcerpt: previousGm?.prose.slice(-600), suggestedActions: singleActionVectors(previousGm?.vectors ?? []), onGenerationCost,
    }).catch(() => editedPlayerText.trim());
    if (preTurn.difficulty !== "sandbox") {
      const gate = await assessDiceGate({ apiKey, model: models.decisionModel, session: preTurn, playerInput, onGenerationCost });
      if (gate.requiresCheck) {
        const plan = await planDiceCheck({
          apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
          session: preTurn, playerInput, typedInput: editedPlayerText.trim(), turnNumber, gate, onGenerationCost,
        });
        dice = { plan, roll: rollDiceCheck(plan, playerMechanics(preTurn)) };
      }
    }
  } else if (latest.diceCheck) {
    const { plan, roll } = latest.diceCheck;
    dice = { plan, roll };
  }

  const replacementPlayer = changedInput ? {
    ...playerMessage, rawText: playerInput, prose: playerInput,
    typedInput: editedPlayerText.trim() !== playerInput ? editedPlayerText.trim() : undefined,
  } : playerMessage;
  const rollbackBase: GameSession = {
    ...preTurn,
    activeMessages: precedingMessages.map((entry) => entry.id === playerMessage.id ? replacementPlayer : entry),
  };

  onProgress?.("remembering");
  const recall = await startNarrationRecall({ session: rollbackBase, input: playerInput, apiKey, models, onRetry, onGenerationCost });

  onProgress?.("planning");
  const { raw, parsed, inlineThoughts, unresolvedThoughts } = await streamVisibleNarration({
    apiKey,
    model: models.narrationModel,
    thinkingLevel: models.narrationThinking,
    systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
    prompt: buildNarrationContext(rollbackBase, withPlayerWords(playerInput, replacementPlayer.typedInput), false, { ...narratorPromptOptions(), journalMemories: recall.memories, mayStartDanger: (!changedInput && Boolean(latest.danger)) || rollMayStartDanger(dice), ...(recall.pressures?.length ? { systemPressures: recall.pressures } : {}), ...(dice ? { diceBinding: diceBindingBlock(dice.plan, dice.roll) } : {}) }),
    onGenerationCost,
  }, onProse, onProgress, false, rollbackBase.characterFacts, onRetry);
  if (!parsed.prose) throw new Error("No visible narration");

  const createdAt = new Date().toISOString();
  const message: ChatMessage = {
    ...latest,
    rawText: raw, prose: parsed.prose, thoughts: undefined, inlineThoughts,
    gmTick: parsed.gmTick ?? undefined, vectors: parsed.vectors, vectorKinds: undefined, createdAt,
    sceneImageId: undefined, scenePrompt: undefined,
    variants: undefined, canonIndex: undefined, ledgerPatch: undefined,
    diceCheck: changedInput ? (dice ? {
      actionSummary: dice.plan.actionSummary, visibility: dice.plan.visibility,
      ...(dice.plan.visibility === "public" ? { outcome: dice.roll.outcome } : {}),
      plan: dice.plan, roll: dice.roll,
    } : undefined) : latest.diceCheck,
    memoryBefore,
  };

  // nothing is committed before extraction: the patch is authored against the rolled-back
  // probe state, then narration + ledger land in a single atomic write. a crash mid-pipeline
  // leaves the original turn completely intact rather than a narration without consequences.
  onProgress?.("saving");
  const probeSession: GameSession = {
    ...rollbackBase,
    turnCount: turnNumber,
    activeMessages: [...rollbackBase.activeMessages, message],
  };
  const vectorClassification = parsed.vectors.length
    ? classifyVectors({ apiKey, model: models.decisionModel, session: probeSession, narration: parsed.prose, vectors: parsed.vectors, onGenerationCost }).catch(() => null)
    : Promise.resolve(null);
  const [reading, decisions, ledgerPatch] = await Promise.all([
    readDanger({ session: rollbackBase, input: playerInput, prose: parsed.prose, apiKey, models, onGenerationCost }),
    onceMore(() => evaluateTurnDecisions({
      apiKey, model: models.decisionModel, playerInput, previousScene: rollbackBase.currentSceneLabel,
      latestProse: parsed.prose, isFirstTurn: false, onGenerationCost,
    }), onRetry, ({ degraded }) => !degraded),
    extractLedgerWithRetry({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session: probeSession, latestGmRaw: raw, playerInput: withPlayerWords(playerInput, replacementPlayer.typedInput),
      onGenerationCost, assetCharacters,
    }, { characterFacts: rolledBackFacts, ledger: memoryBefore.ledger }, turnNumber, onRetry).catch((error) => {
      if (editedPlayerText !== undefined) throw error;
      console.warn("Ledger extraction failed entirely", error);
      onFactsError("extraction-failed");
      return null;
    }),
  ]);

  const ledgerUpdate = ledgerPatch ? applyLedgerPatch({ characterFacts: rolledBackFacts, ledger: memoryBefore.ledger }, ledgerPatch, turnNumber) : null;
  if (ledgerUpdate?.rejected.length) {
    console.warn("Rejected invalid ledger operations", ledgerUpdate.rejected);
    onFactsError("validation-rejected");
  }
  const finalLedger = ledgerUpdate?.ledger ?? memoryBefore.ledger;
  const inventoryDelta = diffInventory(memoryBefore.ledger.inventory, finalLedger.inventory);
  // the replacement message copied the old inventory delta and rejection details with the rest
  // of the fields — recompute both from the regenerated extraction so details never report the
  // discarded outcome (and stale rejections drop when the regenerated extraction is clean)
  message.inventoryDelta = inventoryDelta.length ? inventoryDelta : undefined;
  const danger = endedElsewhere(reading, decisions.sceneChanged);
  message.danger = danger;
  message.memoryRejections = ledgerUpdate?.rejected.length
    ? ledgerUpdate.rejected.map((rejection) => `${rejection.section}[${rejection.index}]: ${rejection.reason}`)
    : undefined;

  // branching: the previous canon becomes a navigable variant and the new generation takes
  // canon. branching requires the canon to be faithfully replayable — a turn that predates
  // patch capture has consequences in the ledger that no patch can restore, so its original
  // generation can never be a restorable variant and regeneration replaces in place, exactly
  // as before branching existed. turns created or regenerated after patch capture always carry one.
  message.ledgerPatch = ledgerPatch ?? undefined;

  let beforeCommit = session;
  const next = update((current) => {
    const currentIndex = current.activeMessages.findLastIndex(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
    const currentLatest = current.activeMessages[currentIndex];
    if (!currentLatest || currentLatest.id !== latest.id || currentLatest.rawText !== latest.rawText
      || currentLatest.createdAt !== latest.createdAt || currentLatest.canonIndex !== latest.canonIndex
      || !current.activeMessages.some(({ id, rawText, typedInput }) => id === playerMessage.id && rawText === playerMessage.rawText && typedInput === playerMessage.typedInput)
      || current.pendingCompression || current.activeDialogue || current.pendingDiceCheck
      || current.activeMessages.slice(currentIndex + 1).some(({ dialogue }) => dialogue)) return null;
    beforeCommit = current;
    const resolvedThoughts = ledgerUpdate ? resolveUnresolvedThoughts(unresolvedThoughts, ledgerUpdate.characterFacts) : [];
    let committedMessage: ChatMessage = {
      ...message,
      inlineThoughts: appendThoughtsByOffset(message.inlineThoughts, resolvedThoughts),
    };
    if (!changedInput && (currentLatest.variants !== undefined || currentLatest.ledgerPatch !== undefined)) {
      const priorCanon: TurnVariant = {
        rawText: currentLatest.rawText, prose: currentLatest.prose, gmTick: currentLatest.gmTick, vectors: currentLatest.vectors, vectorKinds: currentLatest.vectorKinds,
        ledgerPatch: currentLatest.ledgerPatch, danger: currentLatest.danger, createdAt: currentLatest.createdAt,
        inlineThoughts: currentLatest.inlineThoughts,
        sceneImageId: currentLatest.sceneImageId, scenePrompt: currentLatest.scenePrompt,
        sceneChanged: current.currentSceneLabel === currentLatest.prose,
      };
      const priorVariants = currentLatest.variants?.map((variant, index) => index === currentLatest.canonIndex
        ? { ...variant, sceneImageId: priorCanon.sceneImageId, scenePrompt: priorCanon.scenePrompt }
        : variant) ?? [priorCanon];
      const variants = [...priorVariants, {
        rawText: raw, prose: parsed.prose, gmTick: message.gmTick, vectors: message.vectors, vectorKinds: message.vectorKinds,
        ledgerPatch: message.ledgerPatch, danger, createdAt, sceneChanged: decisions.sceneChanged,
        inlineThoughts: committedMessage.inlineThoughts,
      }].slice(-8);
      committedMessage = { ...committedMessage, variants, canonIndex: variants.length - 1 };
    }
    // stable identity survives regeneration: characters re-extracted under the same id keep
    // their reference image AND character card — both are identity, not turn outcomes. the
    // carry-forward reads the CURRENT facts inside the atomic updater — a portrait or voice
    // card that finished saving while extraction was in flight must not be clobbered
    const carriedFacts = withCurrentReferenceImages(ledgerUpdate?.characterFacts ?? rolledBackFacts, current.characterFacts);
    const currentIdentity = new Map(current.characterFacts.flatMap(({ id, characterCard, agenda }) => (characterCard || agenda) ? [[id, { characterCard, agenda }] as const] : []));
    const finalFacts = carriedFacts.map((character) => {
      if (character.isPlayer) return character;
      const carried = currentIdentity.get(character.id);
      if (!carried) return character;
      // character cards are stable identity; agenda carries forward as the pre-regeneration
      // baseline — extraction still overwrites it whenever the regenerated fiction advances
      // it, so nothing freezes. without the carry, an NPC introduced in this turn whose
      // re-extraction omits agenda would lose it permanently: identity-card generation
      // skips characters that already have a character card
      return {
        ...character,
        ...(character.characterCard || !carried.characterCard ? {} : { characterCard: carried.characterCard }),
      };
    });
    const activeMessages = current.activeMessages.map((entry) => entry.id === latest.id ? committedMessage
      : changedInput && entry.id === playerMessage.id ? replacementPlayer : entry);
    return {
      ...current,
      ...(turnNumber === 1 ? { startingRelationshipsDone: false } : {}),
      characterFacts: finalFacts,
      ledger: finalLedger,
      declinedDiceChecks: [],
      activeMessages,
      recentSceneImageIds: recentImages(current, activeMessages),
      currentSceneLabel: decisions.sceneChanged ? message.prose : rollbackBase.currentSceneLabel,
    };
  });
  if (!next) return null;
  if (turnNumber === 1) void inferStartingRelationshipsInBackground({ session: next, apiKey, models, read, update });
  void inferArrivalRelationshipsInBackground({ session: next, apiKey, models, read, update });

  await pruneImages(beforeCommit, next);
  const savedMessage = next.activeMessages.find(({ id }) => id === message.id) ?? message;
  void vectorClassification.then((kinds) => {
    if (kinds) saveVectorClassification(savedMessage, kinds, update);
  }).catch(() => {});
  onMessage?.(savedMessage, next);
  const match = createCharacterMatcher(next.characterFacts);
  const mentioned = new Set(match(message.prose).flatMap(({ characterId }) => characterId ? [characterId] : []));
  for (const character of next.characterFacts) {
    if (character.isPlayer || (character.characterCard && character.agenda) || !mentioned.has(character.id)) continue;
    void ensureIdentityCard(next.id, character, message.prose, { read, update, apiKey, models }, turnNumber).catch(() => false);
  }
  if (generationEnabled(autoCharacterPortraits)) {
    for (const character of next.characterFacts) {
      if (character.referenceImageId || (!character.isPlayer && !mentioned.has(character.id))) continue;
      void ensureCharacterPortrait(next.id, character, message.prose, { read, update, apiKey, models }, {
        world: next.worldPrompt, physicalProperties: next.playerProperties, turnNumber,
      }).catch(() => false);
    }
  }
  // success is reported whenever the message was replaced — sceneChanged only decides
  // whether the caller should repaint the scene image, not whether the turn regenerated
  return { session: next, message: savedMessage, sceneChanged: decisions.sceneChanged } as Scene & { sceneChanged: boolean };
}


type Absences = NonNullable<ActiveDialogue["absences"]>;

/** Ends each person's time away at the last thing said without them. */
function endAbsences(absences: Absences, ids: string[], lastSpoken: string): Absences {
  return { ...absences, ...Object.fromEntries(ids.flatMap((id) => absences[id]
    ? [[id, absences[id].map((away) => away.until ? away : { ...away, until: lastSpoken })]] : [])) };
}

export async function enterDialogue({
  read, update, apiKey, models, participantIds,
}: Settings & SessionAccess & { participantIds: string[] }): Promise<boolean> {
  const session = read();
  if (!session || session.activeDialogue || session.pendingDiceCheck?.status === "awaiting-confirmation") return false;
  const reachable = new Set(session.characterFacts.filter((character) => character.presentInScene !== false && !character.isPlayer).map(({ id }) => id));
  const valid = participantIds.filter((id) => reachable.has(id));
  if (!valid.length) return false;
  // volatility: calm scenes can run for hours, volatile ones can interrupt
  const volatile = await assessSceneVolatility({
    apiKey, model: models.decisionModel, session,
    onGenerationCost: costReporter(session.id, update, session.turnCount),
  }).catch(() => false);
  const blockId = crypto.randomUUID();
  const saved = update((current) => {
    if (current.activeDialogue || current.pendingDiceCheck?.status === "awaiting-confirmation") return null;
    const missed = current.storyBlocks?.findLast(({ kind }) => kind === "talk")?.absences;
    const lastSpoken = current.activeMessages.findLast((message) => message.dialogue)?.id;
    const absences = missed && lastSpoken ? endAbsences(missed, valid, lastSpoken) : undefined;
    return {
      ...current,
      storyBlocks: [...(current.storyBlocks ?? []), { id: blockId, kind: "talk", people: valid }],
      // presence in conversation is canonical fact: participants are in the scene while the dialogue lasts
      characterFacts: current.characterFacts.map((character) =>
        valid.includes(character.id) && character.presentInScene !== true ? { ...character, presentInScene: true } : character),
      activeDialogue: { blockId, participantIds: valid, startedAtTurn: current.turnCount, volatility: volatile ? "volatile" : "calm", exchangesSinceExtraction: 0, ...(absences ? { absences } : {}) },
    };
  });
  return Boolean(saved);
}

/** Changes who is in the conversation. What was said so far is remembered first, so it is credited only to the people who heard it. */
export async function changeDialogueParticipants({
  read, update, apiKey, models, onRetry, joining, leaving,
}: Settings & SessionAccess & { joining: string[]; leaving: string[] }): Promise<boolean> {
  if (!read()?.activeDialogue || !await extractDialogueBatch({ read, update, apiKey, models, onRetry })) return false;
  return Boolean(update((current) => {
    const dialogue = current.activeDialogue;
    if (!dialogue) return null;
    const known = new Set(current.characterFacts.filter((character) => !character.isPlayer).map(({ id }) => id));
    const arriving = joining.filter((id) => known.has(id) && !dialogue.participantIds.includes(id));
    const departing = dialogue.participantIds.filter((id) => leaving.includes(id));
    const participantIds = [...dialogue.participantIds.filter((id) => !leaving.includes(id)), ...arriving];
    if (!participantIds.length) return null;
    const lastSpoken = current.activeMessages.findLast((message) => message.dialogue && message.turnNumber > dialogue.startedAtTurn)?.id;
    let absences = { ...dialogue.absences };
    if (lastSpoken) {
      for (const id of departing) absences[id] = [...(absences[id] ?? []), { after: lastSpoken }];
      const beforeThisTalk = current.activeMessages.findLast((message) => message.dialogue && message.turnNumber <= dialogue.startedAtTurn)?.id;
      for (const id of arriving) {
        if (!absences[id]?.some(({ until }) => !until)) absences[id] = [...(absences[id] ?? []), beforeThisTalk ? { after: beforeThisTalk } : {}];
      }
      absences = endAbsences(absences, arriving, lastSpoken);
    }
    return {
      ...current, activeDialogue: { ...dialogue, participantIds, absences },
      characterFacts: current.characterFacts.map((character) =>
        arriving.includes(character.id) && character.presentInScene !== true ? { ...character, presentInScene: true } : character),
      storyBlocks: current.storyBlocks?.map((block) => block.id === dialogue.blockId ? { ...block, people: [...new Set([...block.people, ...arriving])] } : block),
    };
  }));
}

type ConversationAccess = Settings & SessionAccess & { shift: ConversationShift };

/** Applied before the action plays: people arrive, or the conversation ends. Safe to repeat when a failed turn is retried. */
export async function openConversationShift({ shift, ...access }: ConversationAccess): Promise<{ memoriesPreserved: boolean }> {
  const dialogue = access.read()?.activeDialogue;
  if (shift.ends) {
    // the player's own action is the way out, so no closing beat is written before it
    return dialogue ? exitDialogue({ ...access, closingBeat: false }) : { memoriesPreserved: true };
  }
  const joining = shift.joining.filter((id) => !dialogue?.participantIds.includes(id));
  if (joining.length && !(dialogue ? await changeDialogueParticipants({ ...access, joining, leaving: [] })
    : await enterDialogue({ ...access, participantIds: joining }))) throw new Error("The conversation could not be changed.");
  return { memoriesPreserved: true };
}

/** Applied after the action plays, so whoever is sent away still hears it and can answer. A failed roll means they stayed. */
export async function closeConversationShift({ shift, roll, ...access }: ConversationAccess & { roll?: DiceRollResult }): Promise<boolean> {
  if (roll?.outcome === "failure" || roll?.outcome === "criticalFailure") return true;
  const present = access.read()?.activeDialogue?.participantIds ?? [];
  const leaving = shift.leaving.filter((id) => present.includes(id));
  return !leaving.length || changeDialogueParticipants({ ...access, joining: [], leaving });
}

export async function runDialogueExchange({
  session, input, typedInput, apiKey, models, read, update, onProse, onMessage, onRetry, onProgress, dice, recall,
}: Settings & SessionAccess & {
  session: GameSession;
  input: string;
  typedInput?: string;
  onProse: (prose: string) => void;
  onMessage?: (message: ChatMessage, session: GameSession) => void;
  onProgress?: TurnProgressHandler;
  dice?: { plan: DiceCheckPlan; roll: DiceRollResult };
  recall?: Promise<JournalMemoryRecall>;
}): Promise<{ interrupted: boolean }> {
  const dialogue = read()?.activeDialogue;
  if (!dialogue) throw new Error("No active dialogue.");
  const turnNumber = session.turnCount + 1;
  const onGenerationCost = costReporter(session.id, update, turnNumber);
  onProgress?.("remembering");
  const recalled = await (recall ?? startNarrationRecall({ session, input, apiKey, models, onRetry, onGenerationCost }));
  const journalMemories = recalled.memories;
  onProgress?.("planning");
  // volatile scenes: does the world interrupt this exchange?
  // assessed every exchange — dice-resolved chaos is exactly when interruption is likeliest,
  // and danger can erupt mid-conversation in a scene calm when the dialogue started
  const interrupt = await assessDialogueInterruption({
    apiKey, model: models.decisionModel, session, playerInput: input, onGenerationCost,
    ...(recalled.pressures?.length ? { systemPressures: recalled.pressures } : {}),
  }).catch(() => false);
  const { parsed: reply, proseWithThoughts } = await streamVisibleNarration({
    apiKey,
    model: models.dialogueModel,
    thinkingLevel: "low",
    systemInstruction: DIALOGUE_SYSTEM_PROMPT,
    prompt: buildDialogueContext(session, withPlayerWords(input, typedInput), dialogue, {
      journalMemories,
      interrupt,
      ...(recalled.pressures?.length ? { systemPressures: recalled.pressures } : {}),
      ...(dice ? { diceBinding: diceBindingBlock(dice.plan, dice.roll) } : {}),
    }),
    onGenerationCost,
  }, onProse, onProgress, true, session.characterFacts, onRetry);
  const dialogueWithSingleLineThoughts = proseWithThoughts.replace(
    /(<thought\b[^>]*>)([\s\S]*?)(<\/thought>)/gi,
    (_match, opening: string, body: string, closing: string) => `${opening}${body.replace(/\s+/g, " ").trim()}${closing}`,
  );
  const dialogueReply = stripDialogueMarkup(dialogueWithSingleLineThoughts).trim() || dialogueWithSingleLineThoughts;
  // the narrator voices the player's intent as a YOU: line — surface it as the player's rendered line
  const { voicedIntent, rest } = splitVoicedIntent(dialogueReply);
  const visibleVoicedIntent = voicedIntent ? extractInlineThoughts(voicedIntent, session.characterFacts).prose : undefined;
  const extracted = extractInlineThoughts(rest, session.characterFacts);
  const text = extracted.prose;
  const inlineThoughts = extracted.thoughts.map((thought) => ({ ...thought, id: crypto.randomUUID() }));
  // later turns and memory read rawText as what happened, and nobody heard a dead character's wish
  const spoken = session.characterFacts.some(({ isPlayer, healthState }) => isPlayer && isDead(healthState)) ? visibleVoicedIntent || "…" : input;
  const playerMessage: ChatMessage = {
    id: crypto.randomUUID(), role: "player", turnNumber, rawText: spoken, prose: visibleVoicedIntent || spoken, dialogue: true, blockId: dialogue.blockId, createdAt: new Date().toISOString(),
    ...((typedInput ?? input) !== spoken ? { typedInput: typedInput ?? input } : {}),
  };
  const gmMessage: ChatMessage = {
    id: crypto.randomUUID(), role: "gm", turnNumber, rawText: reply.prose, prose: text, dialogue: true, blockId: dialogue.blockId, createdAt: new Date().toISOString(),
    inlineThoughts,
    ...(reply.vectors.length && !interrupt ? { vectors: reply.vectors } : {}),
    ...(dice ? { diceCheck: {
      actionSummary: dice.plan.actionSummary, visibility: dice.plan.visibility,
      ...(dice.plan.visibility === "public" ? { outcome: dice.roll.outcome } : {}),
      plan: dice.plan, roll: dice.roll,
    } } : {}),
  };
  const vectorClassification = gmMessage.vectors?.length
    ? classifyVectors({ apiKey, model: models.decisionModel, session, narration: text, vectors: gmMessage.vectors, onGenerationCost }).catch(() => null)
    : Promise.resolve(null);
  const next = update((current) => {
    if (!current.activeDialogue) return null;
    const updated: GameSession = {
      ...current,
      declinedDiceChecks: [],
      activeMessages: [...current.activeMessages, playerMessage, gmMessage],
      turnCount: turnNumber,
      activeDialogue: { ...current.activeDialogue, exchangesSinceExtraction: current.activeDialogue.exchangesSinceExtraction + 1 },
    };
    // the committed roll is consumed by this exchange — leaving it pending would lock the composer and trap the player
    if (dice) delete updated.pendingDiceCheck;
    return updated;
  });
  if (!next) throw new Error("Dialogue was interrupted.");
  const savedMessage = next.activeMessages.find(({ id }) => id === gmMessage.id) ?? gmMessage;
  void vectorClassification.then((kinds) => {
    if (kinds) saveVectorClassification(savedMessage, kinds, update);
  }).catch(() => {});
  onMessage?.(savedMessage, next);
  const itemsChanged = interrupt || next.activeDialogue?.itemsUnsaved ? false
    : assessItemsChanged({ apiKey, model: models.decisionModel, session: next, onGenerationCost });
  // a lost roll or a lie gone wrong can turn the talk dangerous in ways nobody could foresee before the reply
  if (!interrupt) {
    const danger = await readDanger({ session, input, prose: text, apiKey, models, onGenerationCost });
    if (danger && !danger.ended) return { interrupted: true };
  }
  // what changes hands is saved right away, and stays marked until it is; the rest of a long
  // conversation is saved every 10 exchanges without leaving dialogue mode
  if (await itemsChanged) {
    update((current) => current.activeDialogue ? { ...current, activeDialogue: { ...current.activeDialogue, itemsUnsaved: true } } : null);
  }
  const talk = read()?.activeDialogue;
  if (!interrupt && talk && (talk.itemsUnsaved || talk.exchangesSinceExtraction >= 10)) {
    onProgress?.("saving");
    await extractDialogueBatch({ read, update, apiKey, models, onRetry }).catch(() => {});
  }
  return { interrupted: interrupt };
}

export async function extractDialogueBatch({ read, update, apiKey, models, onRetry }: Settings & SessionAccess): Promise<boolean> {
  const session = read();
  const dialogue = session?.activeDialogue;
  if (!session || !dialogue) return true;
  if (!dialogue.exchangesSinceExtraction) return true;
  // only the exchanges since the previous extraction — each exchange appends exactly one player + one gm message
  const dialogueMessages = session.activeMessages.filter((message) => message.dialogue).slice(-dialogue.exchangesSinceExtraction * 2);
  if (!dialogueMessages.length) return true;
  const transcript = dialogueMessages.map((message) => `${message.role}: ${stripDialogueMarkup(message.rawText)}`).join("\n");
  const participantNames = dialogue.participantIds.map((id) => session.characterFacts.find((c) => c.id === id)?.name ?? id).join(", ");
  const turnNumber = session.turnCount;
  try {
    const ledgerPatch = await extractLedgerWithRetry({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
      session, latestGmRaw: `The conversation transcript may include characters entering or leaving and movement between locations. Update the player location and each character's location and scene presence from what the transcript establishes; do not assume everyone stayed in one scene or was present throughout. Participants: the player and ${participantNames}.\nConversation transcript:\n${transcript}`,
      playerInput: `an extended conversation with ${participantNames}`,
      onGenerationCost: costReporter(session.id, update, turnNumber),
    }, { characterFacts: session.characterFacts, ledger: session.ledger }, turnNumber, onRetry);
    const written = update((current) => {
      const ledgerUpdate = applyLedgerPatch({ characterFacts: current.characterFacts, ledger: current.ledger }, ledgerPatch, turnNumber);
      if (ledgerUpdate.rejected.length) console.warn("Rejected invalid ledger operations", ledgerUpdate.rejected);
      const inventoryDelta = diffInventory(current.ledger.inventory, ledgerUpdate.ledger.inventory);
      const memoryRejections = ledgerUpdate.rejected.length
        ? ledgerUpdate.rejected.map((rejection) => `${rejection.section}[${rejection.index}]: ${rejection.reason}`)
        : undefined;
      let activeMessages = current.activeMessages;
      if (inventoryDelta.length || memoryRejections) {
        const lastDialogueId = [...current.activeMessages].reverse().find((message) => message.role === "gm" && message.dialogue)?.id;
        if (lastDialogueId) {
          activeMessages = activeMessages.map((entry) =>
            entry.id === lastDialogueId ? {
              ...entry,
              ...(inventoryDelta.length ? { inventoryDelta: [...(entry.inventoryDelta ?? []), ...inventoryDelta] } : {}),
              ...(memoryRejections ? { memoryRejections: [...(entry.memoryRejections ?? []), ...memoryRejections] } : {}),
            } : entry);
        }
      }
      return {
        ...current,
        activeMessages,
        characterFacts: ledgerUpdate.characterFacts,
        ledger: ledgerUpdate.ledger,
        ...(current.activeDialogue ? { activeDialogue: { ...current.activeDialogue, exchangesSinceExtraction: 0, itemsUnsaved: undefined } } : {}),
      };
    });
    // NPCs in the conversation — or first introduced by this batch (arrivals mid-dialogue) — earn identity cards
    if (written) {
      void inferArrivalRelationshipsInBackground({ session: written, apiKey, models, read, update });
      const priorIds = new Set(session.characterFacts.map(({ id }) => id));
      for (const character of written.characterFacts) {
        if (!character.isPlayer && (dialogue.participantIds.includes(character.id) || !priorIds.has(character.id))) {
          void ensureIdentityCard(session.id, character, session.currentSceneLabel, { apiKey, models, read, update }, turnNumber).catch(() => undefined);
        }
      }
    }
    return true;
  } catch (error) {
    // the watermark survives a failed batch — the exchanges stay pending for a retry instead of being silently lost
    console.warn("Dialogue extraction batch failed", error);
    return false;
  }
}

export async function exitDialogue({ read, update, apiKey, models, onRetry, closingBeat = true, interrupted = false }: Settings & SessionAccess & {
  closingBeat?: boolean;
  /** The scene broke in, so what follows may already be danger. */
  interrupted?: boolean;
}): Promise<{ exited: boolean; memoriesPreserved: boolean }> {
  const session = read();
  if (!session?.activeDialogue) return { exited: false, memoriesPreserved: true };
  const blockId = session.activeDialogue.blockId;
  const brokeIn = interrupted || session.activeDialogue.interrupted;
  if (interrupted) {
    update((current) => current.activeDialogue ? { ...current, activeDialogue: { ...current.activeDialogue, interrupted: true } } : null);
  }
  const spoken = session.activeMessages.filter((message) => blockId && message.blockId === blockId);
  const summarizing = spoken.length ? summarizeConversation({
    apiKey, model: models.dialogueModel, onGenerationCost: costReporter(session.id, update, session.turnCount),
    transcript: spoken.map((message) => `${message.role}: ${stripDialogueMarkup(message.prose)}`).join("\n").slice(-60_000),
  }).catch(() => undefined) : undefined;
  const memoriesPreserved = await extractDialogueBatch({ read, update, apiKey, models, onRetry }).catch(() => false);
  if (!memoriesPreserved) return { exited: false, memoriesPreserved: false };

  // closing beat: the narrator compresses the conversation into the scene's timeflow so
  // narration mode resumes from a coherent present instead of the last compact exchange
  const preExit = read();
  let closingProse = "";
  if (preExit && closingBeat) {
    const transcript = preExit.activeMessages.filter((message) => message.dialogue).slice(-12).map((message) => message.prose).join("\n");
    try {
      closingProse = (await streamNarration({
        apiKey, model: models.narrationModel, thinkingLevel: models.narrationThinking,
        systemInstruction: "You write the brief closing beat when a conversation ends inside a larger scene. One or two short sentences of narrative prose, past tense, 30 words at most: the moment of parting, or what breaks in, ending on the present tension of the scene. What was said is already on the page. No lists, no headers, no meta text.",
        prompt: `Scene: ${preExit.currentSceneLabel}\nDifficulty: ${preExit.difficulty}\nThe conversation just ended. Recent exchanges:\n${transcript.slice(-1800)}`,
        onChunk: () => {},
        onGenerationCost: costReporter(preExit.id, update, preExit.turnCount),
      } as never)).trim();
    } catch {
      closingProse = "";
    }
  }

  const [summary, danger] = await Promise.all([summarizing, preExit && brokeIn && closingProse ? readDanger({
    session: preExit, input: preExit.activeMessages.findLast(({ role }) => role === "player")?.prose ?? "",
    prose: `${preExit.activeMessages.findLast(({ role }) => role === "gm")?.prose ?? ""}\n\n${closingProse}`,
    apiKey, models, onGenerationCost: costReporter(preExit.id, update, preExit.turnCount),
  }) : undefined]);
  const saved = update((current) => {
    if (!current.activeDialogue) return null;
    const next = { ...current };
    delete next.activeDialogue;
    next.declinedDiceChecks = [];
    // a conversation that never got a word in leaves nothing to fold
    next.storyBlocks = current.storyBlocks?.flatMap((block): StoryBlock[] => block.id !== blockId ? [block]
      : spoken.length || closingProse ? [{ ...block, ended: true, ...(current.activeDialogue?.absences ? { absences: current.activeDialogue.absences } : {}), ...(summary ? { summary } : {}) }] : []);
    if (closingProse) {
      next.activeMessages = [...next.activeMessages, {
        id: crypto.randomUUID(), role: "gm" as const, turnNumber: current.turnCount,
        rawText: closingProse, prose: closingProse, closingBeat: true, ...(danger ? { danger } : { blockId }), createdAt: new Date().toISOString(),
      }];
    }
    return next;
  });
  return { exited: Boolean(saved), memoriesPreserved };
}

export type DicePreparation =
  | { kind: "no-check" }
  | { kind: "pending"; pending: PendingDiceCheck }
  | { kind: "resolved"; plan: DiceCheckPlan; roll: DiceRollResult };

export async function prepareDiceForTurn({
  session, input, typedInput, conversationShift, apiKey, models, update, onProgress,
}: Settings & {
  session: GameSession;
  input: string;
  typedInput?: string;
  conversationShift?: ConversationShift;
  update: SessionUpdate;
  onProgress?: TurnProgressHandler;
}): Promise<DicePreparation> {
  if (session.difficulty === "sandbox") return { kind: "no-check" };
  const anchorMessageId = session.activeMessages.at(-1)?.id;
  const rawInput = (typedInput ?? input).trim().replace(/\s+/g, " ");
  const declined = anchorMessageId && rawInput
    ? session.declinedDiceChecks?.find((entry) =>
      entry.anchorMessageId === anchorMessageId && entry.rawInput === rawInput && entry.difficulty === session.difficulty)
    : undefined;
  if (declined) {
    const replayedTypedInput = typedInput ?? declined.typedInput;
    const pending: PendingDiceCheck = {
      plan: declined.plan,
      status: "awaiting-confirmation",
      ...(replayedTypedInput && replayedTypedInput !== declined.plan.playerInput ? { typedInput: replayedTypedInput } : {}),
      ...(conversationShift ? { conversationShift } : {}),
    };
    const saved = update((current) => {
      const currentDeclined = current.declinedDiceChecks ?? [];
      if (current.pendingDiceCheck || current.difficulty !== session.difficulty || current.activeMessages.at(-1)?.id !== anchorMessageId
        || !currentDeclined.some((entry) =>
          entry.anchorMessageId === anchorMessageId && entry.rawInput === rawInput && entry.difficulty === current.difficulty)) return null;
      return {
        ...current,
        pendingDiceCheck: pending,
        declinedDiceChecks: currentDeclined.filter((entry) => !(entry.anchorMessageId === anchorMessageId && entry.rawInput === rawInput)),
      };
    });
    if (saved) return { kind: "pending", pending };
  }
  onProgress?.("reading");
  const turnNumber = session.turnCount + 1;
  const onGenerationCost = costReporter(session.id, update, turnNumber);
  const gate = await assessDiceGate({
    apiKey, model: models.decisionModel, session, playerInput: input, onGenerationCost,
  });
  if (!gate.requiresCheck) return { kind: "no-check" };
  const plan = await planDiceCheck({
    apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
    session, playerInput: input, typedInput, turnNumber, gate, onGenerationCost,
  });
  if (gate.passive) {
    const roll = rollDiceCheck(plan, playerMechanics(session));
    return { kind: "resolved", plan, roll };
  }
  const pending: PendingDiceCheck = { plan, status: "awaiting-confirmation", ...(typedInput && typedInput !== input ? { typedInput } : {}), ...(conversationShift ? { conversationShift } : {}) };
  const saved = update((current) => current.pendingDiceCheck ? null : { ...current, pendingDiceCheck: pending });
  if (!saved) throw new Error("A dice check is already pending.");
  return { kind: "pending", pending };
}

export function commitDiceRoll(session: GameSession, update: SessionUpdate): { plan: DiceCheckPlan; roll: DiceRollResult; typedInput?: string } | null {
  const pending = session.pendingDiceCheck;
  if (!pending) return null;
  if (pending.status === "awaiting-narration" && pending.roll) return { plan: pending.plan, roll: pending.roll, typedInput: pending.typedInput };
  const roll = rollDiceCheck(pending.plan, playerMechanics(session));
  const saved = update((current) => {
    if (current.pendingDiceCheck?.plan.id !== pending.plan.id || current.pendingDiceCheck.status !== "awaiting-confirmation") return null;
    return { ...current, pendingDiceCheck: { ...pending, status: "awaiting-narration", roll } };
  });
  if (!saved) return null;
  return { plan: pending.plan, roll, typedInput: pending.typedInput };
}

export function cancelDiceCheck(update: SessionUpdate): void {
  update((current) => {
    const pending = current.pendingDiceCheck;
    if (pending?.status !== "awaiting-confirmation") return null;
    const next = { ...current };
    delete next.pendingDiceCheck;
    const anchorMessageId = current.activeMessages.at(-1)?.id;
    const rawInput = (pending.typedInput ?? pending.plan.playerInput).trim().replace(/\s+/g, " ");
    if (anchorMessageId && rawInput) {
      next.declinedDiceChecks = [
        ...(current.declinedDiceChecks ?? []).filter((entry) =>
          entry.anchorMessageId === anchorMessageId && entry.rawInput !== rawInput),
        { anchorMessageId, rawInput, ...(pending.typedInput ? { typedInput: pending.typedInput } : {}), difficulty: current.difficulty, plan: pending.plan },
      ].slice(-6);
    }
    return next;
  });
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
        // a replacement portrait invalidates turnaround views generated from the old one —
        // they are appearance references of that portrait's identity, so keeping them would
        // paint the previous face into future scenes. the player regenerates views on demand.
        character.id === characterId ? { ...character, referenceImageId, turnaroundImageIds: undefined } : character
      )),
    } : null);
  } finally {
    if (!next) await deleteSceneImages([referenceImageId]).catch(() => {});
  }
  if (next) await pruneImages(before, next);
  return Boolean(next);
}

const turnaroundInFlight = new Set<string>();
let turnaroundInFlightSnapshot: readonly string[] = Object.freeze([]);
const turnaroundListeners = new Set<() => void>();

export function turnaroundGenerationKey(sessionId: string, characterId: string): string {
  return JSON.stringify([sessionId, characterId]);
}

function markTurnaroundInFlight(key: string, active: boolean) {
  if (turnaroundInFlight.has(key) === active) return;
  if (active) turnaroundInFlight.add(key);
  else turnaroundInFlight.delete(key);
  turnaroundInFlightSnapshot = Object.freeze([...turnaroundInFlight]);
  for (const listener of turnaroundListeners) listener();
}

export function subscribeTurnaroundGeneration(listener: () => void) {
  turnaroundListeners.add(listener);
  return () => turnaroundListeners.delete(listener);
}

export function readTurnaroundGeneration(): readonly string[] {
  return turnaroundInFlightSnapshot;
}

export function turnaroundGenerationActive(sessionId: string, characterId: string): boolean {
  return turnaroundInFlight.has(turnaroundGenerationKey(sessionId, characterId));
}

/** Generates the three full-body turnaround reference views for a character and stores them on
 *  their facts. Uses the face portrait as identity reference; inventorySummary keeps signature
 *  gear visible. On regeneration the old views are orphaned and pruned. Concurrent calls for the
 *  same character collapse to a no-op — the first generation owns the write. */
export async function generateCharacterTurnarounds({ read, update, characterId, subject, ...request }: SessionAccess & {
  apiKey: string; model: string; costKind?: string;
  onGenerationCost?: import("../lib/generationCosts").GenerationCostReporter;
  characterId: string;
  subject: {
    name?: string; role?: string; visualAnchor?: string; world?: string; scene?: string;
    physicalProperties?: Record<string, unknown>; inventorySummary?: string;
  };
}): Promise<boolean> {
  const session = read();
  if (!session) return false;
  const lockId = turnaroundGenerationKey(session.id, characterId);
  if (turnaroundInFlight.has(lockId)) return false;
  const target = session.characterFacts.find(({ id }) => id === characterId);
  if (!target?.referenceImageId) return false;
  markTurnaroundInFlight(lockId, true);
  try {
    const portrait = await loadSceneImage(target.referenceImageId).catch(() => null);
    if (!portrait) return false;
    const views = await generateTurnaroundReferences({ ...request, subject, portrait } as Parameters<typeof generateTurnaroundReferences>[0]);
    const before = read();
    if (!before || !before.characterFacts.some(({ id }) => id === characterId)) return false;
    const ids: string[] = [];
    try {
      for (const view of views) {
        const imageId = crypto.randomUUID();
        await saveSceneImage(imageId, view);
        ids.push(imageId);
      }
    } catch (failure) {
      await deleteSceneImages(ids).catch(() => {});
      throw failure;
    }
    let next: GameSession | null = null;
    try {
      next = update((current) => current.characterFacts.some(({ id }) => id === characterId) ? {
        ...current,
        characterFacts: current.characterFacts.map((character) => (
          character.id === characterId ? { ...character, turnaroundImageIds: [...ids] } : character
        )),
      } : null);
    } finally {
      if (!next) await deleteSceneImages(ids).catch(() => {});
    }
    if (next) await pruneImages(before, next);
    return Boolean(next);
  } finally {
    markTurnaroundInFlight(lockId, false);
  }
}


export async function confirmChapter({ read, update, apiKey, models }: Settings & SessionAccess): Promise<void> {
  const session = read();
  if (!session?.pendingCompression || session.activeMessages.length === 0) return;
  // captured before any async work: if the player cancels or the proposal changes mid-flush, the archive guard must abort
  const pending = session.pendingCompression;
  if (inEncounter(session)) {
    update((current) => ({ ...current, pendingCompression: null }));
    return;
  }
  const compressible = read() ?? session;
  const { title, summary } = await compressChapter({ apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session: compressible, onGenerationCost: costReporter(compressible.id, update, compressible.turnCount) });
  // awards are computed outside the write but applied inside the guarded archive update:
  // growth and archiving are atomic, so a rejected archive can never leave growth behind to be awarded twice
  let awards: import("../lib/geminiClient").ChapterGrowthAward[] = [];
  if (session.difficulty !== "sandbox" && session.playerMechanics) {
    try {
      const chapterText = compressible.activeMessages.map((message) => `${message.role}: ${stripDialogueMarkup(message.rawText)}`).join("\n\n");
      awards = await assessChapterGrowth({
        apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
        session: compressible, chapterText, onGenerationCost: costReporter(compressible.id, update, compressible.turnCount),
      });
    } catch {
      console.warn("Chapter growth assessment failed");
    }
  }
  const before = read();
  const next = update((current) => {
    if (current.pendingCompression !== pending || current.turnCount !== session.turnCount || inEncounter(current)) return null;
    let playerMechanicsNext = current.playerMechanics;
    let growthCompleted: import("../lib/dice").GrowthEntry[] = [];
    if (awards.length && current.playerMechanics) {
      const applied = applyChapterGrowth(playerMechanics(current), awards, current.difficulty, current.turnCount, current.chapters.length + 1);
      playerMechanicsNext = applied.mechanics;
      growthCompleted = applied.completed;
    }
    const growthNote: ChatMessage[] = growthCompleted.length ? [{
      // numbered as the first beat of the new chapter so archived turn ranges never overlap the previous chapter
      id: crypto.randomUUID(), role: "system" as const, turnNumber: current.turnCount + 1,
      rawText: growthCompleted.map((entry) => `${entry.rationale} (${entry.before} → ${entry.after})`).join("\n"),
      prose: growthCompleted.map((entry) => `${entry.rationale} (${entry.before} → ${entry.after})`).join("\n"),
      createdAt: new Date().toISOString(),
    }] : [];
    return {
      ...current,
      chapters: [...current.chapters, {
        id: crypto.randomUUID(), chapterNumber: current.chapters.length + 1, title, summary,
        compressedAt: new Date().toISOString(),
        turnRange: [current.activeMessages[0].turnNumber, current.turnCount],
      }],
      activeMessages: growthNote,
      storyBlocks: [],
      pendingCompression: null,
      ...(playerMechanicsNext ? { playerMechanics: playerMechanicsNext } : {}),
    };
  });
  if (next) {
    observePlayerAfterChapter({
      session: compressible,
      chapters: next.chapters,
      apiKey,
      models,
      onGenerationCost: costReporter(compressible.id, update, compressible.turnCount),
    });
  }
  if (before && next) await pruneImages(before, next);
}

function recentImages(current: GameSession, messages: ChatMessage[]): string[] {
  const oldActiveIds = new Set(current.activeMessages.flatMap(messageSceneImageIds));
  const archived = current.recentSceneImageIds.filter((id) => !oldActiveIds.has(id));
  const active = messages.flatMap(({ sceneImageId }) => sceneImageId ? [sceneImageId] : []);
  return [...new Set([...archived, ...active])].slice(-3);
}

const characterPortraitJobs = new Map<string, Promise<boolean>>();
const characterPortraitFailures = new Set<string>();

const identityCardJobs = new Map<string, Promise<boolean>>();
const identityCardQueues = new Map<string, Promise<unknown>>();

export function ensureIdentityCard(sessionId: string, character: CharacterFacts, scene: string, { read, update, apiKey, models }: SessionAccess & Settings, turnNumber?: number) {
  if (character.isPlayer || (character.characterCard && character.agenda)) return Promise.resolve(false);
  const key = JSON.stringify([sessionId, character.id]);
  const pending = identityCardJobs.get(key);
  if (pending) return pending;
  // one at a time per campaign: each card is written to stand apart from the ones already there
  const queue = identityCardQueues.get(sessionId);
  const job = (async () => {
    await queue;
    const session = read();
    if (!session) return false;
    const latest = session.characterFacts.find(({ id }) => id === character.id);
    if (!latest || (latest.characterCard && latest.agenda)) return false;
    try {
      const card = await generateIdentityCard({
        apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session,
        characterId: latest.id, characterName: latest.name, characterRole: latest.role, characterFacts: latest.knownFacts,
        sceneSnippet: stripDialogueMarkup(scene).slice(0, 800),
        onGenerationCost: costReporter(sessionId, update, turnNumber ?? session.turnCount),
      });
      const saved = update((current) => {
        const facts = current.characterFacts.find(({ id }) => id === character.id);
        if (!facts || (facts.characterCard && facts.agenda)) return current;
        return {
          ...current,
          characterFacts: current.characterFacts.map((entry) => entry.id === character.id ? { ...entry, characterCard: entry.characterCard ?? card.characterCard, agenda: entry.agenda ?? card.agenda } : entry),
        };
      });
      return Boolean(saved);
    } catch {
      return false;
    }
  })();
  job.finally(() => {
    identityCardJobs.delete(key);
    if (identityCardQueues.get(sessionId) === job) identityCardQueues.delete(sessionId);
  });
  identityCardJobs.set(key, job);
  identityCardQueues.set(sessionId, job);
  return job;
}

/** Writes and saves one character's thought behind a committed GM message; null when they were not part of it. */
const deeperThoughtJobs = new Map<string, Promise<string | null>>();

export function deepenInlineThought(sessionId: string, messageId: string, thoughtId: string, { read, update, apiKey, models }: SessionAccess & Settings): Promise<string | null> {
  const key = JSON.stringify([sessionId, messageId, thoughtId]);
  const pending = deeperThoughtJobs.get(key);
  if (pending) return pending;
  const session = read();
  const message = session?.activeMessages.find(({ id, role }) => id === messageId && role === "gm");
  const thought = message?.inlineThoughts?.find(({ id }) => id === thoughtId);
  const character = thought && session?.characterFacts.find(({ id, isPlayer }) => id === thought.characterId && !isPlayer);
  if (!session || !message || !thought || !character) return Promise.reject(new Error("This moment is no longer part of the story."));
  if (thought.monologue) return Promise.resolve(thought.monologue);
  const job = (async () => {
    const monologue = await deepenNpcThought({
      apiKey, model: models.narrationModel, thinkingLevel: "low", session, message, character, thought,
      onGenerationCost: costReporter(sessionId, update, message.turnNumber),
    });
    if (!monologue.trim()) throw new Error("Google AI returned an invalid thought.");
    let saved = false;
    update((current) => {
      const active = current.activeMessages.find(({ id, role }) => id === messageId && role === "gm");
      const seed = active?.inlineThoughts?.find(({ id }) => id === thoughtId);
      if (!active || !seed || seed.monologue) return current;
      saved = true;
      const inlineThoughts = active.inlineThoughts!.map((entry) => entry.id === thoughtId ? { ...entry, monologue } : entry);
      const variants = active.variants?.map((variant, index) => index === active.canonIndex && variant.inlineThoughts?.some(({ id }) => id === thoughtId)
        ? { ...variant, inlineThoughts: variant.inlineThoughts.map((entry) => entry.id === thoughtId ? { ...entry, monologue } : entry) }
        : variant);
      return {
        ...current,
        activeMessages: current.activeMessages.map((entry) => entry.id === messageId
          ? { ...entry, inlineThoughts, ...(variants ? { variants } : {}) } : entry),
      };
    });
    return saved ? monologue : null;
  })();
  deeperThoughtJobs.set(key, job);
  void job.then(() => {
    if (deeperThoughtJobs.get(key) === job) deeperThoughtJobs.delete(key);
  }, () => {
    if (deeperThoughtJobs.get(key) === job) deeperThoughtJobs.delete(key);
  });
  return job;
}

const shownThoughtJobs = new Map<string, Promise<string | null>>();

export function revealInlineThought(sessionId: string, messageId: string, thoughtId: string, { read, update, apiKey, models }: SessionAccess & Settings): Promise<string | null> {
  const key = JSON.stringify([sessionId, messageId, thoughtId]);
  const pending = shownThoughtJobs.get(key);
  if (pending) return pending;
  const session = read();
  const message = session?.activeMessages.find(({ id, role }) => id === messageId && role === "gm");
  const thought = message?.inlineThoughts?.find(({ id }) => id === thoughtId);
  const character = thought && session?.characterFacts.find(({ id, isPlayer }) => id === thought.characterId && !isPlayer);
  if (!session || !message || !thought || !character) return Promise.reject(new Error("This moment is no longer part of the story."));
  if (thought.shown) return Promise.resolve(thought.shown);
  const job = (async () => {
    const shown = await revealNpcThought({
      apiKey, model: models.narrationModel, thinkingLevel: "low", session, message, character, thought,
      onGenerationCost: costReporter(sessionId, update, message.turnNumber),
    });
    let saved: string | null = null;
    update((current) => {
      const active = current.activeMessages.find(({ id, role }) => id === messageId && role === "gm");
      const seed = active?.inlineThoughts?.find(({ id }) => id === thoughtId);
      if (!active || !seed) return current;
      if (seed.shown) {
        saved = seed.shown;
        return current;
      }
      const inlineThoughts = active.inlineThoughts!.map((entry) => entry.id === thoughtId ? { ...entry, shown } : entry);
      const variants = active.variants?.map((variant, index) => index === active.canonIndex && variant.inlineThoughts?.some(({ id }) => id === thoughtId)
        ? { ...variant, inlineThoughts: variant.inlineThoughts.map((entry) => entry.id === thoughtId ? { ...entry, shown } : entry) }
        : variant);
      saved = shown;
      return {
        ...current,
        activeMessages: current.activeMessages.map((entry) => entry.id === messageId
          ? { ...entry, inlineThoughts, ...(variants ? { variants } : {}) } : entry),
      };
    });
    return saved;
  })();
  shownThoughtJobs.set(key, job);
  void job.then(() => {
    if (shownThoughtJobs.get(key) === job) shownThoughtJobs.delete(key);
  }, () => {
    if (shownThoughtJobs.get(key) === job) shownThoughtJobs.delete(key);
  });
  return job;
}

export function ensureCharacterPortrait(sessionId: string, character: CharacterFacts, scene: string, { read, update, apiKey, models }: SessionAccess & Settings, context?: {
  world?: string;
  physicalProperties?: GameSession["playerProperties"];
  turnNumber?: number;
}, force = false) {
  const key = JSON.stringify([sessionId, character.id]);
  const pending = characterPortraitJobs.get(key);
  if (pending) return pending;
  if (characterPortraitFailures.has(key)) {
    if (!force) return Promise.resolve(false);
    characterPortraitFailures.delete(key);
  }
  const job = setCharacterPortrait({
    read, update, characterId: character.id,
    load: () => generateReferencePortrait({
      apiKey, model: models.imageModel,
      onGenerationCost: costReporter(sessionId, update, context?.turnNumber ?? read()?.turnCount),
      subject: {
        name: character.name, role: character.role, world: context?.world, physicalProperties: character.isPlayer ? context?.physicalProperties : undefined,
        ...(character.visualAnchor?.trim() ? { visualAnchor: character.visualAnchor } : { scene: stripDialogueMarkup(scene) }),
      },
    }),
  }).then((saved) => {
    if (saved) characterPortraitFailures.delete(key);
    else characterPortraitFailures.add(key);
    return saved;
  }).catch((error: unknown) => {
    characterPortraitFailures.add(key);
    if (force) throw error;
    return false;
  }).finally(() => characterPortraitJobs.delete(key));
  characterPortraitJobs.set(key, job);
  return job;
}

export async function paintScene({
  session, message, read, update, apiKey, models, autoCharacterPortraits = true, autoSceneImages = true,
}: Settings & Scene & SessionAccess & { autoCharacterPortraits?: GenerationToggle; autoSceneImages?: GenerationToggle }): Promise<void> {
  const activeVariantIndex = message.canonIndex;
  const generation = (entry: ChatMessage) => (entry.canonIndex === undefined ? undefined : entry.variants?.[entry.canonIndex]?.createdAt) ?? entry.createdAt;
  const sameTurn = (entry: ChatMessage) => entry.id === message.id && entry.prose === message.prose
    && (!entry.variants || entry.canonIndex === activeVariantIndex) && generation(entry) === generation(message);
  const hasTarget = () => read()?.activeMessages.some(sameTurn);
  if (!hasTarget() || !generationEnabled(autoSceneImages)) return;

  const onGenerationCost = costReporter(session.id, update, message.turnNumber);
  const direction = await directSceneImagePrompt({
    apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session, latestProse: message.prose,
    onGenerationCost,
  });
  const latest = read();
  if (!latest || !hasTarget() || !generationEnabled(autoSceneImages)) return;
  const match = createCharacterMatcher(latest.characterFacts);
  const mentioned = new Set(match(message.prose + "\n" + direction.primaryPrompt).flatMap(({ characterId }) => characterId ? [characterId] : []));
  const npcs = latest.characterFacts.filter(({ isPlayer, id }) => !isPlayer && mentioned.has(id));
  if (generationEnabled(autoCharacterPortraits)) {
    await Promise.allSettled(npcs.filter(({ referenceImageId }) => !referenceImageId).map((character) =>
      ensureCharacterPortrait(latest.id, character, message.prose, { read, update, apiKey, models }, {
        world: latest.worldPrompt, physicalProperties: latest.playerProperties, turnNumber: message.turnNumber,
      }),
    ));
  }
  const ready = read();
  if (!ready || !hasTarget()) return;
  const matching = [
    ...ready.characterFacts.filter(({ isPlayer }) => isPlayer),
    ...ready.characterFacts.filter(({ isPlayer, id }) => !isPlayer && mentioned.has(id)),
  ];
  const portraits: { name: string; image: string; id: string; visualAnchor?: string }[] = [];
  for (const { name, referenceImageId, turnaroundImageIds, visualAnchor } of matching) {
    // full-body turnaround views are the stronger scene reference when they exist — wardrobe,
    // build, and equipment continuity — otherwise fall back to the face portrait
    const ids = turnaroundImageIds?.length ? turnaroundImageIds : referenceImageId ? [referenceImageId] : [];
    for (const id of ids) {
      const image = await loadSceneImage(id).catch(() => null);
      if (image) portraits.push({ name, image, id, visualAnchor });
      if (portraits.length === 14) break;
    }
    if (portraits.length === 14) break;
  }
  const recentLimit = Math.min(3, Math.max(0, 14 - portraits.length));
  const recentIds = recentLimit ? ready.recentSceneImageIds.filter((id) => !portraits.some((portrait) => portrait.id === id)).slice(-recentLimit) : [];
  const recent = recentIds.length ? await Promise.all(recentIds.map((id) => loadSceneImage(id).catch(() => null))) : [];
  const styleImages = recent.filter((image) => image !== null);
  const referenceImages = [...portraits.map(({ image }) => image), ...styleImages];
  const restyle = Boolean(loadUiConfig().imageStyleContract?.trim());
  const mediumClause = restyle
    ? " Render them in the scene's declared style even where it departs from the portrait's medium — the style instruction wins over medium continuity."
    : " — and match the portrait's artistic medium, rendering technique, and lighting treatment exactly, so the scene looks painted by the same hand.";
  const labels = portraits.map(({ name, visualAnchor }, index) =>
    `Reference image ${index + 1}: appearance of ${name}${visualAnchor?.trim() ? ` — ${visualAnchor.trim()}` : ""}. Match their face, species, build, wardrobe, and relative scale when depicted${mediumClause} Do not add them if they are not in the scene or copy the portrait's staging.`,
  );
  if (styleImages.length) {
    const first = portraits.length + 1;
    const last = portraits.length + styleImages.length;
    labels.push(restyle
      ? `Reference image${styleImages.length > 1 ? "s" : ""} ${first}${last > first ? `–${last}` : ""}: prior campaign scene art, for content and composition continuity only — render in the scene's declared style even where it departs from their medium. Never copy absent content.`
      : `Reference image${styleImages.length > 1 ? "s" : ""} ${first}${last > first ? `–${last}` : ""}: prior campaign scene art for consistent medium, palette, lighting, and rendering treatment. Use them for look-and-feel continuity, not as a reason to copy absent content.`);
  }
  const primaryPrompt = [
    direction.primaryPrompt,
    ...(ready.playerProperties ? [
      "If the player character is depicted, preserve these character properties and their proportions relative to the scene. Do not add the player if absent: " + JSON.stringify(ready.playerProperties),
    ] : []),
    ...labels,
  ].join("\n");
  if (!hasTarget() || !generationEnabled(autoSceneImages)) return;
  const dataUrl = await generateSceneImage({
    apiKey, model: models.imageModel, primaryPrompt,
    referenceImages, onGenerationCost,
  });
  if (!hasTarget()) return;

  const imageId = crypto.randomUUID();
  await saveSceneImage(imageId, dataUrl);

  const before = read();
  let next: GameSession | null = null;
  try {
    next = update((current) => {
      if (!current.activeMessages.some(sameTurn)) return null;
      const art = { sceneImageId: imageId, scenePrompt: primaryPrompt };
      const activeMessages = current.activeMessages.map((entry) => entry.id === message.id
        ? { ...entry, ...art, variants: entry.variants?.map((variant, index) => index === activeVariantIndex ? { ...variant, ...art } : variant) }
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
