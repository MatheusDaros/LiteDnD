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
