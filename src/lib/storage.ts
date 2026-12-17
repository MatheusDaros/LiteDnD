import { DEFAULT_MODEL_CONFIG, type GameSession, type ModelConfig } from "./types";

const keys = {
  apiKey: "litednd:apiKey",
  models: "litednd:models",
  sessions: "litednd:sessions",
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

export function loadApiKey(): string | null {
  return read(keys.apiKey);
}

export function saveApiKey(apiKey: string | null): void {
  write(keys.apiKey, apiKey);
}

export function loadModelConfig(): ModelConfig {
  const raw = read(keys.models);
  const models = { ...DEFAULT_MODEL_CONFIG };
  if (raw === null) return models;
  const value: unknown = JSON.parse(raw);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid saved model configuration");
  }
  for (const key of Object.keys(models) as (keyof ModelConfig)[]) {
    if (!Object.hasOwn(value, key)) continue;
    const model: unknown = (value as Record<string, unknown>)[key];
    if (typeof model !== "string" || !model.trim()) {
      throw new Error("Invalid saved model configuration");
    }
    models[key] = model;
  }
  return models;
}

export function saveModelConfig(config: ModelConfig | null): void {
  write(keys.models, config === null ? null : JSON.stringify(config));
}

export function loadSessions(): GameSession[] {
  const raw = read(keys.sessions);
  if (raw === null) return [];
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value)) throw new Error("Invalid saved sessions");
  return value;
}

export function saveSessions(sessions: GameSession[]): void {
  write(keys.sessions, JSON.stringify(sessions));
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
