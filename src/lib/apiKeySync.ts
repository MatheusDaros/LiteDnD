import type { SyncedApiKey } from "./driveBackup";
import { loadApiKeyState, saveApiKey } from "./storage";

export function readLocalApiKeyForSync(): SyncedApiKey | undefined {
  const stored = loadApiKeyState();
  if (!stored) return undefined;

  const value = stored.value?.trim() ?? null;
  if (value !== stored.value) saveApiKey(value, stored.updatedAt);
  return { value, updatedAt: stored.updatedAt };
}

export function sameSyncedApiKey(first: SyncedApiKey | undefined, second: SyncedApiKey | undefined): boolean {
  return first?.value === second?.value && first?.updatedAt === second?.updatedAt;
}
