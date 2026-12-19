import type { SyncedApiKey } from "./driveBackup";
import { loadApiKey, loadApiKeyState, saveApiKey } from "./storage";

const legacyKeyUpdatedAt = "1970-01-01T00:00:00.000Z";

export function readLocalApiKeyForSync(): SyncedApiKey | undefined {
  const stored = loadApiKeyState();
  if (!stored) {
    const legacy = loadApiKey()?.trim();
    if (!legacy) return undefined;
    saveApiKey(legacy, legacyKeyUpdatedAt);
    const migrated = loadApiKeyState();
    return migrated ? { value: migrated.value, updatedAt: migrated.updatedAt } : undefined;
  }

  const value = stored.value?.trim() ?? null;
  if (value !== stored.value) saveApiKey(value, stored.updatedAt);
  return { value, updatedAt: stored.updatedAt };
}

export function sameSyncedApiKey(first: SyncedApiKey | undefined, second: SyncedApiKey | undefined): boolean {
  return first?.value === second?.value && first?.updatedAt === second?.updatedAt;
}

export type SyncedApiKeyResolution = "apply-remote" | "up-to-date" | "local-changed" | "no-key";

export function resolveSyncedApiKey(
  beforeSync: SyncedApiKey | undefined,
  currentLocal: SyncedApiKey | undefined,
  syncedRemote: SyncedApiKey | undefined,
): SyncedApiKeyResolution {
  if (!sameSyncedApiKey(currentLocal, beforeSync)) return "local-changed";
  if (syncedRemote && !sameSyncedApiKey(syncedRemote, beforeSync)) return "apply-remote";
  if (syncedRemote?.value) return "up-to-date";
  return "no-key";
}

export function advanceLocalApiKeyPastSynced(
  currentLocal: SyncedApiKey | undefined,
  syncedRemote: SyncedApiKey | undefined,
): SyncedApiKey | undefined {
  if (!currentLocal || !syncedRemote || currentLocal.updatedAt > syncedRemote.updatedAt) return currentLocal;
  const updatedAt = new Date(Date.parse(syncedRemote.updatedAt) + 1).toISOString();
  saveApiKey(currentLocal.value, updatedAt);
  return { value: currentLocal.value, updatedAt };
}
