import { validPendingDiceCheck } from "./dice";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, DEFAULT_UI_CONFIG, type CampaignLedger, type CharacterFacts, type GameSession, type GenerationCostEntry, type InventoryHolder, type ModelConfig, type MusicTheme, type UiConfig } from "./types";
import { ownedImageIds } from "./sessionImages";
import { ownedAudioIds } from "./sessionAudio";

const legacyHydrogenModels = new Set(["gemini-4-hydrogen"]);
const unsupportedPreviewTtsModels = new Set(["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"]);
const modelKeys = ["narrationModel", "mechanicsModel", "dialogueModel", "decisionModel", "imageModel", "ttsModel", "sttModel", "musicModel"] as const;
const thinkingKeys = ["narrationThinking", "mechanicsThinking"] as const;
const thinkingPreferences = new Set(["auto", "low", "medium", "high"]);

function migrateModelId(model: string): string {
  const id = model.trim().replace(/^models\//, "");
  if (legacyHydrogenModels.has(id)) return "gemini-helium";
  if (unsupportedPreviewTtsModels.has(id)) return DEFAULT_MODEL_CONFIG.ttsModel;
  return id;
}

const keys = {
  apiKey: "litednd:apiKey",
  apiKeyUpdatedAt: "litednd:apiKeyUpdatedAt",
  models: "litednd:models",
  ui: "litednd:ui",
  sessions: "litednd:sessions",
  deletedSessions: "litednd:deleted-sessions",
  activeSessionId: "litednd:activeSessionId",
};

function read(key: string): string | null {
  return typeof window === "undefined" ? null : window.localStorage.getItem(key);
}

function write(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  if (value === null) window.localStorage.removeItem(key);
  else window.localStorage.setItem(key, value);
}

export interface StoredApiKeyState {
  value: string | null;
  updatedAt: string;
}

export function loadApiKey(): string | null {
  return read(keys.apiKey);
}

export function loadApiKeyState(): StoredApiKeyState | null {
  const updatedAt = read(keys.apiKeyUpdatedAt);
  if (!updatedAt) return null;
  return { value: loadApiKey(), updatedAt };
}

function nextLocalApiKeyTimestamp(previousUpdatedAt: string | null): string {
  const now = Date.now();
  const previous = previousUpdatedAt ? Date.parse(previousUpdatedAt) : Number.NaN;
  return new Date(Number.isFinite(previous) ? Math.max(now, previous + 1) : now).toISOString();
}

export function saveApiKey(apiKey: string | null, updatedAt?: string): void {
  const previous = read(keys.apiKey);
  const previousUpdatedAt = read(keys.apiKeyUpdatedAt);
  if (apiKey === null && previous === null && updatedAt === undefined && previousUpdatedAt === null) return;
  const unchanged = previous === apiKey;
  const nextUpdatedAt = updatedAt ?? (unchanged ? previousUpdatedAt : null) ?? nextLocalApiKeyTimestamp(previousUpdatedAt);
  write(keys.apiKey, apiKey);
  write(keys.apiKeyUpdatedAt, nextUpdatedAt);
}

export function loadModelConfig(): ModelConfig {
  const raw = read(keys.models);
  const models = { ...DEFAULT_MODEL_CONFIG };
  if (raw === null) return models;
  const value: unknown = JSON.parse(raw);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid saved model configuration");
  }
  for (const key of modelKeys) {
    if (!Object.hasOwn(value, key)) continue;
    const model: unknown = (value as Record<string, unknown>)[key];
    if (typeof model !== "string" || !model.trim()) {
      throw new Error("Invalid saved model configuration");
    }
    models[key] = migrateModelId(model);
  }
  for (const key of thinkingKeys) {
    if (!Object.hasOwn(value, key)) continue;
    const preference: unknown = (value as Record<string, unknown>)[key];
    if (typeof preference !== "string" || !thinkingPreferences.has(preference)) {
      throw new Error("Invalid saved model configuration");
    }
    models[key] = preference as ModelConfig[typeof key];
  }
  if (Object.hasOwn(value, "narratorVoice")) {
    const voice: unknown = (value as Record<string, unknown>).narratorVoice;
    if (typeof voice !== "string" || !voice.trim()) throw new Error("Invalid saved model configuration");
    models.narratorVoice = voice.trim();
  }
  return models;
}

export function saveModelConfig(config: ModelConfig | null): void {
  write(keys.models, config === null ? null : JSON.stringify(config));
}

function clampStoryFontScale(value: number): number {
  return Math.min(125, Math.max(85, Math.round(value)));
}

const uiToggleKeys = ["autoCharacterPortraits", "autoSceneImages", "autoNarrationSpeech"] as const;

export function loadUiConfig(): UiConfig {
  const raw = read(keys.ui);
  if (raw === null) return { ...DEFAULT_UI_CONFIG };
  const value: unknown = JSON.parse(raw);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid saved interface configuration");
  }
  const scale: unknown = (value as Record<string, unknown>).storyFontScale;
  if (typeof scale !== "number" || !Number.isFinite(scale)) {
    throw new Error("Invalid saved interface configuration");
  }
  const config = { ...DEFAULT_UI_CONFIG, storyFontScale: clampStoryFontScale(scale) };
  for (const key of uiToggleKeys) {
    if (!Object.hasOwn(value, key)) continue;
    const enabled: unknown = (value as Record<string, unknown>)[key];
    if (typeof enabled !== "boolean") throw new Error("Invalid saved interface configuration");
    config[key] = enabled;
  }
  const mode: unknown = (value as Record<string, unknown>).diceConfirmMode;
  if (mode !== undefined) {
    if (mode !== "auto" && mode !== "wait" && mode !== "countdown") throw new Error("Invalid saved interface configuration");
    config.diceConfirmMode = mode;
  }
  const seconds: unknown = (value as Record<string, unknown>).diceConfirmSeconds;
  if (seconds !== undefined) {
    if (typeof seconds !== "number" || ![3, 5, 10].includes(seconds)) throw new Error("Invalid saved interface configuration");
    config.diceConfirmSeconds = seconds;
  }
  return config;
}

export function saveUiConfig(config: UiConfig | null): void {
  write(keys.ui, config === null ? null : JSON.stringify({
    storyFontScale: clampStoryFontScale(config.storyFontScale),
    autoCharacterPortraits: config.autoCharacterPortraits,
    autoSceneImages: config.autoSceneImages,
    autoNarrationSpeech: config.autoNarrationSpeech,
    diceConfirmMode: config.diceConfirmMode,
    diceConfirmSeconds: config.diceConfirmSeconds,
  }));
}

export function loadSessions(): GameSession[] {
  const raw = read(keys.sessions);
  if (raw === null) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value)) throw new Error("Invalid saved sessions");
  return (value as GameSession[]).map(withGmTools);
}

function readTombstones(): Record<string, number> {
  try {
    const raw = read(keys.deletedSessions);
    if (raw === null) return {};
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, number> : {};
  } catch {
    return {};
  }
}

export function markSessionDeleted(id: string, asOf?: number): void {
  write(keys.deletedSessions, JSON.stringify({ ...readTombstones(), [id]: asOf ?? Date.now() }));
}

// Deleting a campaign must defeat even a future-dated record (clock skew, synced timestamps):
// the tombstone is clamped just past the record's own updatedAt.
export function retireSession(id: string, updatedAt: string | undefined): void {
  markSessionDeleted(id, Math.max(Date.now(), (Date.parse(updatedAt ?? "") || 0) + 1));
}

export function clearSessionDeleted(id: string): void {
  const tombstones = { ...readTombstones() };
  delete tombstones[id];
  write(keys.deletedSessions, JSON.stringify(tombstones));
}

// Cross-tab safety: another open tab may hold a stale copy of the sessions array. Merging per
// session id (newer updatedAt wins, tombstoned deletions drop) instead of blindly overwriting
// prevents a stale tab from erasing campaigns created or progressed elsewhere.
function mergeSessionsForWrite(incoming: GameSession[]): GameSession[] {
  let stored: GameSession[] = [];
  try {
    const raw = read(keys.sessions);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) stored = parsed as GameSession[];
    }
  } catch {
    stored = [];
  }
  const tombstones = readTombstones();
  const byId = new Map<string, GameSession>();
  for (const session of stored) {
    if (session && typeof session.id === "string") byId.set(session.id, session);
  }
  for (const session of incoming) {
    const existing = byId.get(session.id);
    if (!existing || Date.parse(session.updatedAt) >= Date.parse(existing.updatedAt ?? "")) {
      byId.set(session.id, session);
    }
  }
  return [...byId.values()].filter((session) => {
    const deletedAt = tombstones[session.id];
    return typeof deletedAt !== "number" || deletedAt < Date.parse(session.updatedAt ?? "");
  });
}

export function saveSessions(sessions: GameSession[]): void {
  write(keys.sessions, JSON.stringify(mergeSessionsForWrite(sessions)));
}

export function loadActiveSessionId(): string | null {
  return read(keys.activeSessionId);
}

export function saveActiveSessionId(id: string | null): void {
  write(keys.activeSessionId, id);
}

const imageStore = "images";
const memoryImages = new Map<string, string>();

function openImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("litednd-images", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(imageStore);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function imageTransaction<T>(
  mode: IDBTransactionMode,
  operate: (store: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await openImageDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(imageStore, mode);
      transaction.onabort = () => reject(transaction.error ?? new Error("Image transaction aborted"));
      try {
        const result = operate(transaction.objectStore(imageStore));
        transaction.oncomplete = () => resolve(result());
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export async function saveSceneImage(id: string, dataUrl: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (typeof indexedDB === "undefined") {
    memoryImages.set(id, dataUrl);
    return;
  }
  await imageTransaction("readwrite", (store) => {
    store.put(dataUrl, id);
    return () => undefined;
  });
}

export async function loadSceneImage(id: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (typeof indexedDB === "undefined") return memoryImages.get(id) ?? null;

  return imageTransaction("readonly", (store) => {
    const request = store.get(id);
    return () => (typeof request.result === "string" ? request.result : null);
  });
}

export async function deleteSceneImages(ids: readonly string[]): Promise<void> {
  if (typeof window === "undefined" || ids.length === 0) return;
  if (typeof indexedDB === "undefined") {
    for (const id of ids) memoryImages.delete(id);
    return;
  }
  await imageTransaction("readwrite", (store) => {
    for (const id of ids) store.delete(id);
    return () => undefined;
  });
}

const audioStore = "audio";
const memoryAudio = new Map<string, string>();

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("litednd-audio", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(audioStore);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function audioTransaction<T>(
  mode: IDBTransactionMode,
  operate: (store: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await openAudioDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(audioStore, mode);
      transaction.onabort = () => reject(transaction.error ?? new Error("Audio transaction aborted"));
      try {
        const result = operate(transaction.objectStore(audioStore));
        transaction.oncomplete = () => resolve(result());
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export async function saveAudioAsset(id: string, dataUrl: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (typeof indexedDB === "undefined") {
    memoryAudio.set(id, dataUrl);
    return;
  }
  await audioTransaction("readwrite", (store) => {
    store.put(dataUrl, id);
    return () => undefined;
  });
}

export async function loadAudioAsset(id: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (typeof indexedDB === "undefined") return memoryAudio.get(id) ?? null;
  return audioTransaction("readonly", (store) => {
    const request = store.get(id);
    return () => (typeof request.result === "string" ? request.result : null);
  });
}

export async function deleteAudioAssets(ids: readonly string[]): Promise<void> {
  if (typeof window === "undefined" || ids.length === 0) return;
  if (typeof indexedDB === "undefined") {
    for (const id of ids) memoryAudio.delete(id);
    return;
  }
  await audioTransaction("readwrite", (store) => {
    for (const id of ids) store.delete(id);
    return () => undefined;
  });
}

function withGmTools(session: GameSession): GameSession {
  return {
    ...session,
    gmChat: session.gmChat ?? [],
    narrationTweaks: session.narrationTweaks ?? [],
    ledger: session.ledger ?? createEmptyCampaignLedger(),
    difficulty: session.difficulty ?? "normal",
  };
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const optionalText = (value: unknown) => value === undefined || text(value);
const records = (value: unknown, valid: (entry: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every((entry) => record(entry) && valid(entry));

const validMusicThemes = (value: unknown): value is MusicTheme[] =>
  Array.isArray(value) && records(value, (theme) =>
    [theme.id, theme.assetId, theme.prompt, theme.createdAt].every(text) &&
    (theme.mood === "calm" || theme.mood === "tension")) &&
  new Set(value.map((theme) => theme.mood)).size === value.length;


const generationCostKinds = new Set([
  "narration", "memory-gate", "memory-rank", "turn-decisions", "ledger-extraction", "chapter-compression",
  "gm-chat", "speech-script", "speech-audio", "image-direction", "scene-image", "portrait-image", "music-theme",
  "transcription", "campaign-title", "dice-check-assessment", "dice-check-plan", "dice-outcome-validation", "identity-card", "other",
]);

function validGenerationCosts(value: unknown): value is GenerationCostEntry[] {
  if (!Array.isArray(value) || value.length > 300) return false;
  const ids = new Set<string>();
  return records(value, (entry) => {
    if (![entry.id, entry.model, entry.createdAt].every(text) || ids.has(String(entry.id))) return false;
    if (!text(entry.kind) || !generationCostKinds.has(entry.kind)) return false;
    if (!text(entry.costBasis) || !["token-usage", "fixed-rate", "unpriced", "unmetered"].includes(entry.costBasis)) return false;
    if (![entry.inputTokens, entry.outputTokens, entry.thinkingTokens, entry.totalTokens].every(count)) return false;
    if (entry.turnNumber !== undefined && !count(entry.turnNumber)) return false;
    if (entry.costUsd !== undefined && !(typeof entry.costUsd === "number" && Number.isFinite(entry.costUsd) && entry.costUsd >= 0)) return false;
    if (!optionalText(entry.detail)) return false;
    ids.add(String(entry.id));
    return true;
  });
}

function validInventoryHolder(value: unknown, characterIds: Set<string>, locationIds: Set<string>): value is InventoryHolder {
  if (!record(value) || !text(value.type)) return false;
  if (value.type === "player") return true;
  if (value.type === "character") return text(value.characterId) && characterIds.has(value.characterId);
  if (value.type === "location") return text(value.locationId) && locationIds.has(value.locationId);
  return false;
}

function validCampaignLedger(value: unknown, characterIds: Set<string>): value is CampaignLedger {
  if (!record(value) || !Array.isArray(value.locations) || !Array.isArray(value.inventory) || !Array.isArray(value.journal)) return false;
  if (!records(value.locations, (location) => [location.id, location.label].every(text) && count(location.firstTurn) && count(location.updatedTurn))) return false;
  const locationIds = new Set(value.locations.map((location) => String((location as Record<string, unknown>).id)));
  if (locationIds.size !== value.locations.length) return false;
  if (value.playerLocationId !== undefined && !(text(value.playerLocationId) && locationIds.has(value.playerLocationId))) return false;
  if (!records(value.inventory, (item) =>
    [item.id, item.name].every(text) && count(item.quantity) && Number(item.quantity) > 0 &&
    count(item.firstTurn) && count(item.updatedTurn) && optionalText(item.state) &&
    validInventoryHolder(item.holder, characterIds, locationIds))) return false;
  const inventoryIds = new Set(value.inventory.map((item) => String((item as Record<string, unknown>).id)));
  if (inventoryIds.size !== value.inventory.length) return false;

  const journalIds = new Set<string>();
  const provenances = new Set(["observed", "testimony", "rumor", "world"]);
  const kinds = new Set(["event", "dialogue", "joke", "promise", "secret", "inventory", "location", "relationship", "lore"]);
  for (const entry of value.journal) {
    if (!record(entry) || ![entry.id, entry.text, entry.createdAt].every(text) || journalIds.has(String(entry.id)) ||
      !count(entry.turnNumber) || !count(entry.importance) || Number(entry.importance) < 1 || Number(entry.importance) > 5 ||
      !text(entry.kind) || !kinds.has(entry.kind) || !text(entry.provenance) || !provenances.has(entry.provenance) ||
      !text(entry.status) || !["active", "superseded", "revoked"].includes(entry.status) ||
      ![entry.actorIds, entry.witnessIds, entry.informedIds, entry.tags, entry.aboutEntryIds, entry.supersedes].every(strings) ||
      (entry.locationId !== undefined && !(text(entry.locationId) && locationIds.has(entry.locationId))) ||
      (entry.supersededBy !== undefined && !text(entry.supersededBy))) return false;
    const characterRefs = [...(entry.actorIds as string[]), ...(entry.witnessIds as string[]), ...(entry.informedIds as string[])];
    if (characterRefs.some((id) => !characterIds.has(id))) return false;
    journalIds.add(String(entry.id));
  }
  return value.journal.every((entry) => {
    if (!record(entry)) return false;
    const linkedIds = [...(entry.aboutEntryIds as string[]), ...(entry.supersedes as string[])];
    return linkedIds.every((id) => journalIds.has(id)) &&
      (entry.supersededBy === undefined || journalIds.has(String(entry.supersededBy)));
  });
}


function validCharacterFacts(value: unknown): value is CharacterFacts[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  for (const character of value) {
    if (!record(character) || !text(character.id) || ids.has(character.id) || !text(character.name) ||
      (character.isPlayer !== undefined && typeof character.isPlayer !== "boolean") ||
      ![character.role, character.visualAnchor, character.referenceImageId, character.locationId].every(optionalText) ||
      (character.presentInScene !== undefined && typeof character.presentInScene !== "boolean") ||
      (character.voiceCard !== undefined && (!record(character.voiceCard) ||
        ![character.voiceCard.speechPattern, character.voiceCard.verbalTics, character.voiceCard.sampleLine].every(text))) ||
      (character.agenda !== undefined && (!record(character.agenda) ||
        ![character.agenda.want, character.agenda.scheme, character.agenda.leverage, character.agenda.progress].every(text))) ||
      !strings(character.knownFacts) || !strings(character.ignorantOf)) return false;
    ids.add(character.id);
  }
  return true;
}

function validTurnMemorySnapshot(value: unknown): boolean {
  if (!record(value) || !validCharacterFacts(value.characterFacts)) return false;
  const snapshotIds = new Set(value.characterFacts.map(({ id }) => id));
  return validCampaignLedger(value.ledger, snapshotIds);
}

export function validBundleSession(value: unknown): value is GameSession {
  if (!record(value)) return false;
  const { chapters, activeMessages, characterFacts, pendingCompression, gmChat, narrationTweaks, musicThemes, ledger, generationCosts } = value;
  const validFacts = validCharacterFacts(characterFacts);
  const characterIds = new Set(validFacts ? characterFacts.map(({ id }) => id) : []);
  return [value.id, value.title, value.createdAt, value.updatedAt, value.worldPrompt, value.characterPrompt,
    value.visualContinuityLedger, value.currentSceneLabel].every(text) &&
    (value.activeDialogue === undefined || value.activeDialogue === null || (record(value.activeDialogue) &&
      Array.isArray(value.activeDialogue.participantIds) && value.activeDialogue.participantIds.every((id: unknown) => typeof id === "string") &&
      typeof value.activeDialogue.startedAtTurn === "number" &&
      (value.activeDialogue.volatility === "calm" || value.activeDialogue.volatility === "volatile") &&
      typeof value.activeDialogue.exchangesSinceExtraction === "number")) &&
    (value.playerProperties === undefined || (record(value.playerProperties) &&
      [value.playerProperties.name, value.playerProperties.gender, value.playerProperties.age,
        value.playerProperties.height, value.playerProperties.weight].every(optionalText))) &&
    optionalText(value.worldFitNote) &&
    (value.difficulty === undefined || ["sandbox", "easy", "normal", "hard"].includes(String(value.difficulty))) &&
    (value.playerMechanics === undefined || record(value.playerMechanics)) &&
    (value.pendingDiceCheck === undefined || validPendingDiceCheck(value.pendingDiceCheck)) &&
    count(value.turnCount) && strings(value.recentSceneImageIds) &&
    (pendingCompression === null || (record(pendingCompression) && text(pendingCompression.reason) && text(pendingCompression.suggestedTitle))) &&
    records(chapters, (chapter) => [chapter.id, chapter.title, chapter.summary, chapter.compressedAt].every(text) &&
      count(chapter.chapterNumber) && Array.isArray(chapter.turnRange) && chapter.turnRange.length === 2 && chapter.turnRange.every(count)) &&
    records(activeMessages, (message) => [message.id, message.rawText, message.prose, message.createdAt].every(text) &&
      count(message.turnNumber) && (message.role === "player" || message.role === "gm" || message.role === "system") &&
      [message.gmTick, message.sceneImageId, message.scenePrompt].every(optionalText) &&
      (message.vectors === undefined || strings(message.vectors)) &&
      (message.diceCheck === undefined || (record(message.diceCheck) && text(message.diceCheck.actionSummary) && ["public", "secret"].includes(String(message.diceCheck.visibility)))) &&
      (message.memoryBefore === undefined || validTurnMemorySnapshot(message.memoryBefore))) &&
    validFacts &&
    (ledger === undefined || validCampaignLedger(ledger, characterIds)) &&
    (gmChat === undefined || records(gmChat, (message) => text(message.id) && text(message.text) &&
      count(message.createdAt) && (message.role === "user" || message.role === "gm") && optionalText(message.appliedTweak) &&
      (message.appliedTweaks === undefined || strings(message.appliedTweaks)))) &&
    (narrationTweaks === undefined || strings(narrationTweaks)) &&
    (generationCosts === undefined || validGenerationCosts(generationCosts)) &&
    (musicThemes === undefined || validMusicThemes(musicThemes));
}

export async function exportSessionBundle(session: GameSession): Promise<string> {
  const images: Record<string, string> = Object.create(null);
  for (const id of ownedImageIds(session)) {
    const image = await loadSceneImage(id);
    if (image) images[id] = image;
  }
  const audio: Record<string, string> = Object.create(null);
  for (const id of ownedAudioIds(session)) {
    const asset = await loadAudioAsset(id);
    if (asset) audio[id] = asset;
  }
  return JSON.stringify({ format: "litednd", version: 1, session: withGmTools(session), images, audio });
}

const bundleImage = /^data:image\/[\w.+-]+;base64,[a-z0-9+/]+={0,2}$/i;
const bundleAudio = /^data:audio\/[\w.+-]+;base64,[a-z0-9+/]+={0,2}$/i;

export async function importSessionBundle(jsonText: string): Promise<GameSession> {
  if (typeof window === "undefined") throw new Error("Importing a save requires a browser.");
  let bundle: unknown;
  try { bundle = JSON.parse(jsonText); } catch { throw new Error("Invalid LiteDnD save: not valid JSON."); }
  if (!record(bundle) || bundle.format !== "litednd" || bundle.version !== 1 ||
      !validBundleSession(bundle.session) || !record(bundle.images) ||
      (bundle.audio !== undefined && !record(bundle.audio))) throw new Error("Invalid LiteDnD save or unsupported version.");
  const session = withGmTools(bundle.session);
  const bundledAudio = record(bundle.audio) ? bundle.audio : {};
  const images = new Map<string, { id: string; data: string }>();
  for (const key of ownedImageIds(session)) {
    if (!Object.hasOwn(bundle.images, key)) continue;
    const data = bundle.images[key];
    if (!text(data) || !bundleImage.test(data)) throw new Error("Invalid LiteDnD save: damaged image data.");
    images.set(key, { id: crypto.randomUUID(), data });
  }
  const audioAssets = new Map<string, { id: string; data: string }>();
  for (const key of ownedAudioIds(session)) {
    if (!Object.hasOwn(bundledAudio, key)) continue;
    const data = bundledAudio[key];
    if (!text(data) || !bundleAudio.test(data)) throw new Error("Invalid LiteDnD save: damaged audio data.");
    audioAssets.set(key, { id: crypto.randomUUID(), data });
  }
  const remap = (id: string | undefined) => id ? images.get(id)?.id : undefined;
  const remapAudio = (id: string) => audioAssets.get(id)?.id;
  const restoredId = crypto.randomUUID();
  const restored: GameSession = {
    ...session,
    id: restoredId,
    ...(session.pendingDiceCheck ? {
      pendingDiceCheck: {
        ...session.pendingDiceCheck,
        plan: { ...session.pendingDiceCheck.plan, campaignId: restoredId },
      },
    } : {}),
    chapters: session.chapters.map((chapter) => ({ ...chapter, id: crypto.randomUUID() })),
    activeMessages: session.activeMessages.map((message) => ({
      ...message,
      id: crypto.randomUUID(),
      sceneImageId: remap(message.sceneImageId),
      memoryBefore: message.memoryBefore ? {
        ...message.memoryBefore,
        characterFacts: message.memoryBefore.characterFacts.map((character) => ({ ...character, referenceImageId: remap(character.referenceImageId) })),
      } : undefined,
    })),
    characterFacts: session.characterFacts.map((character) => ({ ...character, referenceImageId: remap(character.referenceImageId) })),
    gmChat: session.gmChat.map((message) => ({ ...message, id: crypto.randomUUID() })),
    recentSceneImageIds: session.recentSceneImageIds.flatMap((id) => remap(id) ?? []),
    musicThemes: session.musicThemes?.flatMap((theme) => {
      const assetId = remapAudio(theme.assetId);
      return assetId ? [{ ...theme, id: crypto.randomUUID(), assetId }] : [];
    }),
  };
  let persisted = false;
  const written: string[] = [];
  const writtenAudio: string[] = [];
  try {
    for (const { id, data } of images.values()) {
      await saveSceneImage(id, data);
      written.push(id);
    }
    for (const { id, data } of audioAssets.values()) {
      await saveAudioAsset(id, data);
      writtenAudio.push(id);
    }
    const current = loadSessions();
    const previous = read(keys.sessions);
    write(keys.sessions, JSON.stringify([restored, ...current]));
    persisted = true;
    try {
      saveActiveSessionId(restored.id);
    } catch (error) {
      write(keys.sessions, previous);
      persisted = false;
      throw error;
    }
    return restored;
  } finally {
    if (!persisted) {
      await deleteSceneImages(written).catch(() => {});
      await deleteAudioAssets(writtenAudio).catch(() => {});
    }
  }
}
