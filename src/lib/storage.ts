import { PLAYTEST, PLAYTEST_KEY } from "./playtest";
import { record as recordPlaytest, recordSave } from "./playtestRecorder";
import { validDangerReading } from "./danger";
import { validDiceCheckPlan, validDiceRoll, validPendingDiceCheck } from "./dice";
import { parseCampaignLedgerPatch } from "./ledger";
import { defaultPlayerProfile, validPlayerProfile, type PlayerProfile } from "./narrator";
import { DEFAULT_MODEL_CONFIG, DEFAULT_UI_CONFIG, GENERATION_COST_KINDS, type ActiveDialogue, type CampaignLedger, type CharacterFacts, type GameSession, type GenerationCostEntry, type InlineThought, type InventoryHolder, type ModelConfig, type MusicTheme, type UiConfig } from "./types";
import { ownedImageIds } from "./sessionImages";
import { ownedAudioIds } from "./sessionAudio";

const modelKeys = ["narrationModel", "mechanicsModel", "dialogueModel", "decisionModel", "imageModel", "ttsModel", "sttModel", "musicModel"] as const;
const thinkingKeys = ["narrationThinking", "mechanicsThinking"] as const;
const thinkingPreferences = new Set(["auto", "low", "medium", "high"]);

const keys = {
  apiKey: "litednd:apiKey",
  apiKeyUpdatedAt: "litednd:apiKeyUpdatedAt",
  models: "litednd:models",
  ui: "litednd:ui",
  deletedSessions: "litednd:deleted-sessions",
  activeSessionId: "litednd:activeSessionId",
  campaignSync: "litednd:campaign-sync",
  playerProfile: "litednd:player-profile",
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
  return PLAYTEST ? PLAYTEST_KEY : read(keys.apiKey);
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
    models[key] = model.trim().replace(/^models\//, "");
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
  const style: unknown = (value as Record<string, unknown>).imageStyleContract;
  if (typeof style === "string" && style.length <= 4000) {
    const trimmed = style.trim();
    if (trimmed) config.imageStyleContract = trimmed;
  }
  return config;
}

const actionDeckKey = "litednd:actionDeckOpen";

/** Persisted open/collapsed state of the suggested-actions deck — survives remounts
 *  and reloads so the deck never reopens on its own after the player collapses it. */
export function loadActionDeckOpen(): boolean {
  return read(actionDeckKey) !== "false";
}

export function saveActionDeckOpen(open: boolean): void {
  write(actionDeckKey, open ? "true" : "false");
}

const suggestionCombineHintKey = "litednd:suggestion-combine-hint-dismissed";

export function loadSuggestionCombineHintDismissed(): boolean {
  return read(suggestionCombineHintKey) === "true";
}

export function saveSuggestionCombineHintDismissed(dismissed: boolean): void {
  write(suggestionCombineHintKey, dismissed ? "true" : null);
}

const actionDraftsKey = "litednd:action-drafts";

function readActionDrafts(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(read(actionDraftsKey) ?? "{}");
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, string> : {};
  } catch {
    return {};
  }
}

export function loadActionDraft(sessionId: string): string {
  const draft: unknown = readActionDrafts()[sessionId];
  return typeof draft === "string" ? draft : "";
}

export function saveActionDraft(sessionId: string, text: string): void {
  const drafts = readActionDrafts();
  if (text.trim()) drafts[sessionId] = text;
  else delete drafts[sessionId];
  try {
    write(actionDraftsKey, Object.keys(drafts).length ? JSON.stringify(drafts) : null);
  } catch (error) {
    console.error("The typed action could not be saved", error);
  }
}

export function saveUiConfig(config: UiConfig | null): void {
  write(keys.ui, config === null ? null : JSON.stringify({
    storyFontScale: clampStoryFontScale(config.storyFontScale),
    autoCharacterPortraits: config.autoCharacterPortraits,
    autoSceneImages: config.autoSceneImages,
    autoNarrationSpeech: config.autoNarrationSpeech,
    diceConfirmMode: config.diceConfirmMode,
    diceConfirmSeconds: config.diceConfirmSeconds,
    ...(config.imageStyleContract?.trim() ? { imageStyleContract: config.imageStyleContract.trim() } : {}),
  }));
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

const campaignDatabase = "litednd-campaigns";
const campaignObjectStore = "campaigns";
const campaignChannelName = "litednd:campaigns";
const browserTabId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random()}`;

let campaignWriteQueue: Promise<void> = Promise.resolve();
const activeCampaignWrites = new Set<Promise<void>>();
const queuedCampaignSaves = new Map<string, { session: GameSession; result: Promise<void> }>();
let campaignBroadcastChannel: BroadcastChannel | null | undefined;
let campaignNotificationSequence = 0;

function openCampaignDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(campaignDatabase, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(campaignObjectStore)) db.createObjectStore(campaignObjectStore, { keyPath: "id" });
    };
    request.onerror = () => reject(request.error ?? new Error("Campaign IndexedDB could not be opened"));
    request.onsuccess = () => resolve(request.result);
  });
}

async function campaignTransaction(mode: IDBTransactionMode, operate: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openCampaignDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(campaignObjectStore, mode);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Campaign IndexedDB transaction failed"));
      transaction.onabort = () => reject(transaction.error ?? new Error("Campaign IndexedDB transaction aborted"));
      try {
        operate(transaction.objectStore(campaignObjectStore));
      } catch (error) {
        try {
          transaction.abort();
        } catch {
          // already finished
        }
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

function campaignTimestamp(session: GameSession): number {
  const time = Date.parse(session.updatedAt ?? "");
  return Number.isFinite(time) ? time : 0;
}

function tombstoneDrops(session: GameSession, tombstones: Record<string, number>): boolean {
  const deletedAt = tombstones[session.id];
  return typeof deletedAt === "number" && deletedAt >= campaignTimestamp(session);
}

function mergeCampaignRecord(store: IDBObjectStore, incoming: GameSession, existing: GameSession | undefined, tombstones: Record<string, number>): void {
  const existingIsNewer = existing !== undefined && campaignTimestamp(existing) > campaignTimestamp(incoming);
  const winner = existingIsNewer ? existing : incoming;
  if (tombstoneDrops(winner, tombstones)) {
    if (existing) store.delete(incoming.id);
    return;
  }
  if (!existingIsNewer) store.put(incoming);
}

async function writeCampaignRecords(sessions: readonly GameSession[], enforceTombstones = false): Promise<void> {
  const tombstones = readTombstones();
  await campaignTransaction("readwrite", (store) => {
    const validSessions = sessions.filter((session) => session && typeof session.id === "string" && session.id);
    const sweepTombstones = () => {
      if (!enforceTombstones || Object.keys(tombstones).length === 0) return;
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const existing = cursor.value as GameSession;
        if (existing && typeof existing.id === "string" && tombstoneDrops(existing, tombstones)) cursor.delete();
        cursor.continue();
      };
    };

    // Open the sweep only after every merge has queued its replacement. Keeping both in one
    // transaction preserves rollback atomicity while preventing the cursor from reading stale rows.
    let pendingMerges = validSessions.length;
    if (!pendingMerges) {
      sweepTombstones();
      return;
    }
    for (const session of validSessions) {
      const request = store.get(session.id);
      request.onsuccess = () => {
        mergeCampaignRecord(store, session, request.result as GameSession | undefined, tombstones);
        pendingMerges -= 1;
        if (pendingMerges === 0) sweepTombstones();
      };
    }
  });
}

function campaignBroadcast(): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  if (campaignBroadcastChannel === undefined) {
    try {
      campaignBroadcastChannel = new BroadcastChannel(campaignChannelName);
    } catch {
      campaignBroadcastChannel = null;
    }
  }
  return campaignBroadcastChannel;
}

function notifyCampaignsChanged(): void {
  if (typeof window === "undefined") return;
  const message = { source: browserTabId, at: Date.now(), sequence: ++campaignNotificationSequence };
  const channel = campaignBroadcast();
  if (channel) {
    try {
      channel.postMessage(message);
      return;
    } catch {
      // fall through to the storage-event pulse
    }
  }
  try {
    write(keys.campaignSync, JSON.stringify(message));
  } catch {
    // the campaign write itself already succeeded; cross-tab notification is best-effort here
  }
}

export function subscribeCampaignChanges(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const channel = campaignBroadcast();
  const onMessage = () => listener();
  channel?.addEventListener("message", onMessage);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== keys.campaignSync && event.key !== keys.deletedSessions) return;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    channel?.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  };
}

// Writes are serialized so every mutation merges against the newest stored record while
// the synchronous turn pipeline can keep updating memory optimistically.
function enqueueCampaignWrite(operation: (() => Promise<void>) | GameSession): Promise<void> {
  if (typeof operation === "function") {
    queuedCampaignSaves.clear();
    return scheduleCampaignWrite(operation);
  }
  const { id } = operation;
  const existing = queuedCampaignSaves.get(id);
  if (existing) {
    if (campaignTimestamp(operation) >= campaignTimestamp(existing.session)) existing.session = operation;
    return existing.result;
  }
  const result = scheduleCampaignWrite(async () => {
    if (queuedCampaignSaves.get(id) === pending) queuedCampaignSaves.delete(id);
    await writeCampaignRecords([pending.session]);
    recordSave(pending.session);
  });
  const pending = { session: operation, result };
  queuedCampaignSaves.set(id, pending);
  return result;
}

function scheduleCampaignWrite(operation: () => Promise<void>): Promise<void> {
  const run = async () => {
    await operation();
    notifyCampaignsChanged();
  };
  const result = campaignWriteQueue.then(run, run);
  activeCampaignWrites.add(result);
  const forgetWrite = () => activeCampaignWrites.delete(result);
  void result.then(forgetWrite, forgetWrite);
  campaignWriteQueue = result.then(() => undefined, () => undefined);
  return result;
}

export function saveSession(session: GameSession): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return enqueueCampaignWrite(session);
}

export function saveSessions(sessions: GameSession[]): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return enqueueCampaignWrite(() => writeCampaignRecords(sessions, true));
}

function deleteStoredSession(id: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  return enqueueCampaignWrite(async () => {
    await campaignTransaction("readwrite", (store) => {
      store.delete(id);
    });
    recordPlaytest("delete", { campaignId: id });
  });
}

function compareSessions(first: GameSession, second: GameSession): number {
  const updated = campaignTimestamp(second) - campaignTimestamp(first);
  if (updated) return updated;
  const created = Date.parse(second.createdAt ?? "") - Date.parse(first.createdAt ?? "");
  if (Number.isFinite(created) && created) return created;
  return first.id.localeCompare(second.id);
}

/** Records that fail validation stay untouched in IndexedDB; they are only withheld from the app. */
export async function loadSessions(onUnreadable?: (count: number) => void): Promise<GameSession[]> {
  if (typeof window === "undefined") return [];
  await campaignWriteQueue;
  let stored: unknown[] = [];
  await campaignTransaction("readonly", (store) => {
    const request = store.getAll();
    request.onsuccess = () => {
      stored = request.result;
    };
  });
  const tombstones = readTombstones();
  const readable = stored.filter(validBundleSession).map((session) => {
    const anchorMessageId = session.activeMessages.at(-1)?.id;
    if (!Array.isArray(session.declinedDiceChecks)) {
      return session.declinedDiceChecks === undefined ? session : { ...session, declinedDiceChecks: [] };
    }
    const declinedDiceChecks = session.declinedDiceChecks
      .filter((entry) => validDeclinedDiceCheckEntry(entry, anchorMessageId))
      .slice(-6);
    return declinedDiceChecks.length === session.declinedDiceChecks.length
      ? session
      : { ...session, declinedDiceChecks };
  });
  const unreadable = stored.filter((record) => !validBundleSession(record) && !tombstoneDrops(record as GameSession, tombstones));
  if (unreadable.length) console.warn("Saved campaigns failed validation and were set aside", unreadable.map((record) => (record as GameSession).id));
  onUnreadable?.(unreadable.length);
  return readable
    .filter((session) => !tombstoneDrops(session, tombstones))
    .sort(compareSessions);
}

export function loadActiveSessionId(): string | null {
  return read(keys.activeSessionId);
}

export function saveActiveSessionId(id: string | null): void {
  write(keys.activeSessionId, id);
}

// the player profile is above-campaign state: narrators, their knowledge of the player,
// and pending recommendations live across every session. it is small and synchronous —
// unlike campaigns it never needs IndexedDB
// cached so useSyncExternalStore receives a referentially stable snapshot — the cache is
// invalidated on every write, and the raw string comparison covers writes from other tabs
let playerProfileCache: { raw: string | null; profile: PlayerProfile } | null = null;

export function loadPlayerProfile(): PlayerProfile {
  const raw = read(keys.playerProfile);
  if (playerProfileCache && playerProfileCache.raw === raw) return playerProfileCache.profile;
  let profile = defaultPlayerProfile();
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (validPlayerProfile(parsed)) profile = parsed;
    } catch { /* fall through to default */ }
  }
  playerProfileCache = { raw, profile };
  return profile;
}

export function savePlayerProfile(profile: PlayerProfile): void {
  write(keys.playerProfile, JSON.stringify({ ...profile, updatedAt: new Date().toISOString() }));
  playerProfileCache = null;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("litednd:player-profile"));
}

export function subscribePlayerProfile(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onEvent = () => listener();
  window.addEventListener("litednd:player-profile", onEvent);
  return () => window.removeEventListener("litednd:player-profile", onEvent);
}

const imageStore = "images";
const memoryImages = new Map<string, string>();
const imageReadCaches = new WeakMap<IDBFactory, Map<string, Promise<string | null>>>();
const imageReadCacheLimit = 128;

function imageReadCache() {
  let cache = imageReadCaches.get(indexedDB);
  if (!cache) {
    cache = new Map();
    imageReadCaches.set(indexedDB, cache);
  }
  return cache;
}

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
  return saveSceneImages(new Map([[id, dataUrl]]));
}

export async function saveSceneImages(entries: ReadonlyMap<string, string>): Promise<void> {
  if (typeof window === "undefined" || !entries.size) return;
  if (typeof indexedDB === "undefined") {
    for (const [id, data] of entries) memoryImages.set(id, data);
    return;
  }
  const cache = imageReadCache();
  await imageTransaction("readwrite", (store) => {
    for (const [id, data] of entries) store.put(data, id);
    return () => undefined;
  });
  for (const id of entries.keys()) cache.delete(id);
}

function readAssetBatch(store: IDBObjectStore, ids: ReadonlySet<string>) {
  const requests = [...ids].map((id) => [id, store.get(id)] as const);
  return () => new Map(requests.map(([id, request]) => [id, typeof request.result === "string" ? request.result : null]));
}

export async function loadSceneImages(ids: Iterable<string>): Promise<Map<string, string | null>> {
  const distinct = new Set(ids);
  if (typeof window === "undefined" || !distinct.size) return new Map();
  if (typeof indexedDB === "undefined") return new Map([...distinct].map((id) => [id, memoryImages.get(id) ?? null]));
  return imageTransaction("readonly", (store) => readAssetBatch(store, distinct));
}

export async function loadSceneImage(id: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (typeof indexedDB === "undefined") return memoryImages.get(id) ?? null;

  const cache = imageReadCache();
  const cached = cache.get(id);
  if (cached) {
    cache.delete(id);
    cache.set(id, cached);
    return cached;
  }
  const forget = () => {
    if (cache.get(id) === pending) cache.delete(id);
  };
  const pending = imageTransaction("readonly", (store) => {
    const request = store.get(id);
    return () => (typeof request.result === "string" ? request.result : null);
  }).then((image) => {
    if (image === null) forget();
    return image;
  }, (error: unknown) => {
    forget();
    throw error;
  });
  cache.set(id, pending);
  const oldest = cache.keys().next();
  if (cache.size > imageReadCacheLimit && !oldest.done) cache.delete(oldest.value);
  return pending;
}

export async function deleteSceneImages(ids: readonly string[]): Promise<void> {
  if (typeof window === "undefined" || ids.length === 0) return;
  // Compression and portrait replacement prune assets immediately after an optimistic campaign
  // write. Wait for writes already in flight; if one fails, durable state may still reference these.
  const pendingWrites = [...activeCampaignWrites];
  if (pendingWrites.length) {
    const results = await Promise.allSettled(pendingWrites);
    if (results.some((result) => result.status === "rejected")) {
      throw new Error("Campaign changes could not be saved; images were kept");
    }
  }
  if (typeof indexedDB === "undefined") {
    for (const id of ids) memoryImages.delete(id);
    return;
  }
  const cache = imageReadCache();
  await imageTransaction("readwrite", (store) => {
    for (const id of ids) store.delete(id);
    return () => undefined;
  });
  for (const id of ids) cache.delete(id);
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
  return saveAudioAssets(new Map([[id, dataUrl]]));
}

export async function saveAudioAssets(entries: ReadonlyMap<string, string>): Promise<void> {
  if (typeof window === "undefined" || !entries.size) return;
  if (typeof indexedDB === "undefined") {
    for (const [id, data] of entries) memoryAudio.set(id, data);
    return;
  }
  await audioTransaction("readwrite", (store) => {
    for (const [id, data] of entries) store.put(data, id);
    return () => undefined;
  });
}

export async function loadAudioAsset(id: string): Promise<string | null> {
  return (await loadAudioAssets([id])).get(id) ?? null;
}

export async function loadAudioAssets(ids: Iterable<string>): Promise<Map<string, string | null>> {
  const distinct = new Set(ids);
  if (typeof window === "undefined" || !distinct.size) return new Map();
  if (typeof indexedDB === "undefined") return new Map([...distinct].map((id) => [id, memoryAudio.get(id) ?? null]));
  return audioTransaction("readonly", (store) => readAssetBatch(store, distinct));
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

const validInventoryDeltaHolder = (holder: unknown): boolean => {
  if (!record(holder)) return false;
  if (holder.type === "player") return true;
  if (holder.type === "character" || holder.type === "location") {
    return typeof (holder.type === "character" ? holder.characterId : holder.locationId) === "string";
  }
  return false;
};

const validInventoryDeltaLine = (line: unknown): boolean => {
  if (!record(line) || !text(line.name)) return false;
  if (line.kind === "added" || line.kind === "moved") return validInventoryDeltaHolder(line.holder) && (line.kind === "moved" || count(line.quantity));
  if (line.kind === "removed") return count(line.quantity);
  if (line.kind === "quantity") return count(line.before) && count(line.after);
  return false;
};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
function validInlineThought(value: unknown): value is InlineThought {
  return record(value) && text(value.id) && text(value.characterId) && text(value.text) &&
    typeof value.offset === "number" && Number.isInteger(value.offset) && value.offset >= 0 &&
    (value.monologue === undefined || text(value.monologue)) &&
    (value.shown === undefined || text(value.shown));
}
const validLedgerPatch = (value: unknown) => {
  try {
    parseCampaignLedgerPatch(value);
    return true;
  } catch {
    return false;
  }
};
const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const optionalText = (value: unknown) => value === undefined || text(value);
const validVectorKinds = (value: unknown, vectors: unknown) => value === undefined || (
  Array.isArray(value) && Array.isArray(vectors) && value.length === vectors.length &&
  value.every((kind) => kind === null || kind === "talk" || kind === "danger")
);
const records = (value: unknown, valid: (entry: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every((entry) => record(entry) && valid(entry));

const validMusicThemes = (value: unknown): value is MusicTheme[] =>
  Array.isArray(value) && records(value, (theme) =>
    [theme.id, theme.assetId, theme.prompt, theme.createdAt].every(text) &&
    (theme.mood === "calm" || theme.mood === "tension")) &&
  new Set(value.map((theme) => theme.mood)).size === value.length;


const generationCostKinds = new Set<string>(GENERATION_COST_KINDS);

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
  if (value.worldTime !== undefined && !text(value.worldTime)) return false;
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


function validCharacterCard(value: unknown): boolean {
  return record(value) && [value.lesson, value.wantAndFear, value.attention, value.talk, value.contradiction, value.selfControl].every(text) &&
    records(value.reactions, (reaction) => text(reaction.when) && text(reaction.does)) && strings(value.memories);
}

function validCharacterFacts(value: unknown): value is CharacterFacts[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  for (const character of value) {
    if (!record(character) || !text(character.id) || ids.has(character.id) || !text(character.name) ||
      (character.isPlayer !== undefined && typeof character.isPlayer !== "boolean") ||
      ![character.role, character.visualAnchor, character.referenceImageId, character.locationId].every(optionalText) ||
      (character.turnaroundImageIds !== undefined && (!Array.isArray(character.turnaroundImageIds) ||
        character.turnaroundImageIds.length > 3 || !character.turnaroundImageIds.every((id: unknown) => typeof id === "string" && id.length > 0))) ||
      (character.presentInScene !== undefined && typeof character.presentInScene !== "boolean") ||
      (character.priorTieChecked !== undefined && character.priorTieChecked !== true) ||
      (character.characterCard !== undefined && !validCharacterCard(character.characterCard)) ||
      (character.agenda !== undefined && (!record(character.agenda) ||
        ![character.agenda.want, character.agenda.scheme, character.agenda.leverage, character.agenda.progress].every(text))) ||
      (character.healthState !== undefined && !text(character.healthState)) ||
      (character.conditions !== undefined && !strings(character.conditions)) ||
      !strings(character.knownFacts) || !strings(character.ignorantOf)) return false;
    ids.add(character.id);
  }
  return true;
}

function validTurnMemorySnapshot(value: unknown): boolean {
  if (!record(value) || !validCharacterFacts(value.characterFacts)) return false;
  const snapshotIds = new Set(value.characterFacts.map(({ id }) => id));
  return optionalText(value.currentSceneLabel) && validCampaignLedger(value.ledger, snapshotIds);
}

function validAbsences(value: unknown): boolean {
  return value === undefined || (record(value) && Object.values(value).every((spans) =>
    Array.isArray(spans) && spans.every((span) => record(span) && [span.after, span.until].every((id) => id === undefined || typeof id === "string"))));
}

function validDeclinedDiceCheckEntry(value: unknown, anchorMessageId: string | undefined): value is NonNullable<GameSession["declinedDiceChecks"]>[number] {
  if (!record(value) || typeof anchorMessageId !== "string" || value.anchorMessageId !== anchorMessageId ||
      typeof value.rawInput !== "string" || !value.rawInput.trim() ||
      typeof value.difficulty !== "string" || !["sandbox", "easy", "normal", "hard"].includes(value.difficulty) ||
      !optionalText(value.typedInput) || Object.hasOwn(value, "roll")) return false;
  return validPendingDiceCheck({ plan: value.plan, status: "awaiting-confirmation" });
}

export function validBundleSession(value: unknown): value is GameSession {
  if (!record(value)) return false;
  const { chapters, activeMessages, characterFacts, pendingCompression, gmChat, narrationTweaks, musicThemes, ledger, generationCosts } = value;
  const validFacts = validCharacterFacts(characterFacts);
  const characterIds = new Set(validFacts ? characterFacts.map(({ id }) => id) : []);
  return [value.id, value.title, value.createdAt, value.updatedAt, value.worldPrompt, value.characterPrompt,
    value.visualContinuityLedger, value.currentSceneLabel].every(text) &&
    (value.systemPressures === undefined || (Array.isArray(value.systemPressures) && value.systemPressures.length <= 4 &&
      value.systemPressures.every((pressure: unknown) => record(pressure) &&
        text((pressure as Record<string, unknown>).name) && text((pressure as Record<string, unknown>).trigger) &&
        text((pressure as Record<string, unknown>).mechanics) && optionalText((pressure as Record<string, unknown>).id)))) &&
    (value.activeDialogue === undefined || value.activeDialogue === null || (record(value.activeDialogue) &&
      Array.isArray(value.activeDialogue.participantIds) && value.activeDialogue.participantIds.every((id: unknown) => typeof id === "string") &&
      typeof value.activeDialogue.startedAtTurn === "number" &&
      (value.activeDialogue.volatility === "calm" || value.activeDialogue.volatility === "volatile") &&
      typeof value.activeDialogue.exchangesSinceExtraction === "number" &&
      (value.activeDialogue.itemsUnsaved === undefined || value.activeDialogue.itemsUnsaved === true) &&
      (value.activeDialogue.interrupted === undefined || value.activeDialogue.interrupted === true) &&
      validAbsences(value.activeDialogue.absences))) &&
    (value.playerProperties === undefined || (record(value.playerProperties) &&
      [value.playerProperties.name, value.playerProperties.gender, value.playerProperties.age,
        value.playerProperties.height, value.playerProperties.weight].every(optionalText))) &&
    optionalText(value.worldFitNote) &&
    (!Array.isArray(activeMessages) || activeMessages.every((message) => !record(message) || message.danger === undefined || validDangerReading(message.danger))) &&
    (value.storyBlocks === undefined || records(value.storyBlocks, (block) => text(block.id) && block.kind === "talk" && strings(block.people) &&
      (block.summary === undefined || text(block.summary)) && validAbsences(block.absences))) &&
    ["sandbox", "easy", "normal", "hard"].includes(String(value.difficulty)) &&
    (value.playerMechanics === undefined || record(value.playerMechanics)) &&
    (value.pendingDiceCheck === undefined || validPendingDiceCheck(value.pendingDiceCheck)) &&
    (value.startingRelationshipsDone === undefined || typeof value.startingRelationshipsDone === "boolean") &&
    count(value.turnCount) && strings(value.recentSceneImageIds) &&
    (pendingCompression === null || (record(pendingCompression) && text(pendingCompression.reason) && text(pendingCompression.suggestedTitle))) &&
    records(chapters, (chapter) => [chapter.id, chapter.title, chapter.summary, chapter.compressedAt].every(text) &&
      count(chapter.chapterNumber) && Array.isArray(chapter.turnRange) && chapter.turnRange.length === 2 && chapter.turnRange.every(count)) &&
    records(activeMessages, (message) => [message.id, message.rawText, message.prose, message.createdAt].every(text) &&
      count(message.turnNumber) && (message.role === "player" || message.role === "gm" || message.role === "system") &&
      [message.gmTick, message.sceneImageId, message.scenePrompt, message.typedInput].every(optionalText) &&
      (message.vectors === undefined || strings(message.vectors)) &&
      validVectorKinds(message.vectorKinds, message.vectors) &&
      (message.memoryRejections === undefined || strings(message.memoryRejections)) &&
      (message.diceCheck === undefined || (record(message.diceCheck) && text(message.diceCheck.actionSummary) && ["public", "secret"].includes(String(message.diceCheck.visibility)) &&
        validDiceCheckPlan(message.diceCheck.plan) && validDiceRoll(message.diceCheck.roll))) &&
      (message.memoryBefore === undefined || validTurnMemorySnapshot(message.memoryBefore)) &&
      (message.inventoryDelta === undefined || (Array.isArray(message.inventoryDelta) && message.inventoryDelta.every(validInventoryDeltaLine))) &&
      // branched variants carry replay data — malformed saves must be rejected, never replayed
      (message.variants === undefined || (Array.isArray(message.variants) && message.variants.every((variant: unknown) => {
        if (!record(variant)) return false;
        return text(variant.rawText) && text(variant.prose) && text(variant.createdAt) &&
          [variant.gmTick, variant.sceneImageId, variant.scenePrompt].every(optionalText) &&
          (variant.sceneChanged === undefined || typeof variant.sceneChanged === "boolean") &&
          (variant.vectors === undefined || strings(variant.vectors)) &&
          validVectorKinds(variant.vectorKinds, variant.vectors) &&
          (variant.inlineThoughts === undefined || records(variant.inlineThoughts, validInlineThought)) &&
          (variant.ledgerPatch === undefined || validLedgerPatch(variant.ledgerPatch)) &&
          (variant.danger === undefined || validDangerReading(variant.danger));
      }))) &&
      (message.canonIndex === undefined || count(message.canonIndex)) &&
      (message.thoughts === undefined || records(message.thoughts, (thought) => text(thought.characterId) && text(thought.text))) &&
      (message.inlineThoughts === undefined || records(message.inlineThoughts, validInlineThought)) &&
      (message.ledgerPatch === undefined || validLedgerPatch(message.ledgerPatch))) &&
    validFacts &&
    validCampaignLedger(ledger, characterIds) &&
    records(gmChat, (message) => text(message.id) && text(message.text) &&
      count(message.createdAt) && (message.role === "user" || message.role === "gm") && optionalText(message.appliedTweak) &&
      (message.appliedTweaks === undefined || strings(message.appliedTweaks))) &&
    strings(narrationTweaks) &&
    (generationCosts === undefined || validGenerationCosts(generationCosts)) &&
    (musicThemes === undefined || validMusicThemes(musicThemes));
}

export type SessionBundleAssets = {
  images: ReadonlyMap<string, string | null>;
  audio: ReadonlyMap<string, string | null>;
};

export async function buildSessionBundle(session: GameSession, prefetched?: SessionBundleAssets) {
  const imageIds = ownedImageIds(session);
  const audioIds = ownedAudioIds(session);
  const [images, audio] = prefetched ? [prefetched.images, prefetched.audio]
    : await Promise.all([loadSceneImages(imageIds), loadAudioAssets(audioIds)]);
  function bundleAssets(ids: string[], assets: ReadonlyMap<string, string | null>): Record<string, string> {
    const output: Record<string, string> = Object.create(null);
    for (const id of ids) {
      const data = assets.get(id);
      if (data) output[id] = data;
    }
    return output;
  }
  return { format: "litednd", version: 1, session, images: bundleAssets(imageIds, images), audio: bundleAssets(audioIds, audio) };
}

export async function exportSessionBundle(session: GameSession): Promise<string> {
  return JSON.stringify(await buildSessionBundle(session));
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
  const session = bundle.session;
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
  const messageIds = new Map(session.activeMessages.map(({ id }) => [id, crypto.randomUUID()]));
  const lastMessageId = session.activeMessages.at(-1)?.id;
  const declinedDiceChecks = (Array.isArray(session.declinedDiceChecks) ? session.declinedDiceChecks : [])
    .filter((entry) => validDeclinedDiceCheckEntry(entry, lastMessageId))
    .slice(-6)
    .flatMap((entry) => {
      const anchorMessageId = messageIds.get(entry.anchorMessageId);
      return anchorMessageId
        ? [{ ...entry, anchorMessageId, plan: { ...entry.plan, campaignId: restoredId } }]
        : [];
    });
  const remapAbsences = (absences: NonNullable<ActiveDialogue["absences"]>) => Object.fromEntries(Object.entries(absences).map(([characterId, spans]) => [
    characterId,
    // a span with an unresolvable end is dropped: blanking the id would widen what was missed
    spans.filter(({ after, until }) => [after, until].every((id) => id === undefined || messageIds.has(id)))
      .map(({ after, until }) => ({
        ...(after === undefined ? {} : { after: messageIds.get(after) }),
        ...(until === undefined ? {} : { until: messageIds.get(until) }),
      })),
  ]));
  const restored: GameSession = {
    ...session,
    ...(session.activeDialogue?.absences ? { activeDialogue: { ...session.activeDialogue, absences: remapAbsences(session.activeDialogue.absences) } } : {}),
    id: restoredId,
    ...(session.pendingDiceCheck ? {
      pendingDiceCheck: {
        ...session.pendingDiceCheck,
        plan: { ...session.pendingDiceCheck.plan, campaignId: restoredId },
      },
    } : {}),
    declinedDiceChecks,
    chapters: session.chapters.map((chapter) => ({ ...chapter, id: crypto.randomUUID() })),
    activeMessages: session.activeMessages.map((message) => ({
      ...message,
      id: messageIds.get(message.id)!,
      sceneImageId: remap(message.sceneImageId),
      variants: message.variants?.map((variant) => ({ ...variant, sceneImageId: remap(variant.sceneImageId) })),
      memoryBefore: message.memoryBefore ? {
        ...message.memoryBefore,
        characterFacts: message.memoryBefore.characterFacts.map((character) => ({ ...character, referenceImageId: remap(character.referenceImageId), turnaroundImageIds: character.turnaroundImageIds?.map(remap).filter((id): id is string => Boolean(id)) })),
      } : undefined,
    })),
    characterFacts: session.characterFacts.map((character) => ({ ...character, referenceImageId: remap(character.referenceImageId), turnaroundImageIds: character.turnaroundImageIds?.map(remap).filter((id): id is string => Boolean(id)) })),
    gmChat: session.gmChat.map((message) => ({ ...message, id: crypto.randomUUID() })),
    recentSceneImageIds: session.recentSceneImageIds.flatMap((id) => remap(id) ?? []),
    musicThemes: session.musicThemes?.flatMap((theme) => {
      const assetId = remapAudio(theme.assetId);
      return assetId ? [{ ...theme, id: crypto.randomUUID(), assetId }] : [];
    }),
  };
  let sessionWritten = false;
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
    await saveSession(restored);
    sessionWritten = true;
    saveActiveSessionId(restored.id);
    return restored;
  } catch (error) {
    if (sessionWritten) await deleteStoredSession(restored.id).catch(() => {});
    await deleteSceneImages(written).catch(() => {});
    await deleteAudioAssets(writtenAudio).catch(() => {});
    throw error;
  }
}
