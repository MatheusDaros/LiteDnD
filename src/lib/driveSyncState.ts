import type { ApiKeySyncConsent } from "./driveBackup";

const key = "litednd:driveSync";

export interface DriveSyncState {
  accountEmail?: string;
  deviceId: string;
  tombstones: Record<string, string>;
  lastSyncAt?: string;
  apiKeySyncConsent?: ApiKeySyncConsent;
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";

function validTombstones(value: unknown): value is Record<string, string> {
  return record(value) && Object.values(value).every(text);
}

const isoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function validTimestamp(value: string): boolean {
  if (!isoDateTime.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function validApiKeySyncConsent(value: unknown): value is ApiKeySyncConsent {
  return record(value) && typeof value.enabled === "boolean" && text(value.updatedAt) && validTimestamp(value.updatedAt);
}

function validState(value: unknown): value is DriveSyncState {
  if (!record(value)) return false;
  return text(value.deviceId) && validTombstones(value.tombstones) &&
    (value.accountEmail === undefined || text(value.accountEmail)) &&
    (value.lastSyncAt === undefined || text(value.lastSyncAt)) &&
    (value.apiKeySyncConsent === undefined || validApiKeySyncConsent(value.apiKeySyncConsent));
}

export function loadDriveSyncState(): DriveSyncState | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!validState(value)) return null;
    return {
      deviceId: value.deviceId,
      tombstones: { ...value.tombstones },
      ...(typeof value.accountEmail === "string" ? { accountEmail: value.accountEmail } : {}),
      ...(typeof value.lastSyncAt === "string" ? { lastSyncAt: value.lastSyncAt } : {}),
      ...(value.apiKeySyncConsent ? { apiKeySyncConsent: { ...value.apiKeySyncConsent } } : {}),
    };
  } catch {
    return null;
  }
}

export function saveDriveSyncState(state: DriveSyncState): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, JSON.stringify(state));
}

export function ensureDriveSyncState(): DriveSyncState {
  const existing = loadDriveSyncState();
  if (existing) return existing;
  const state: DriveSyncState = { deviceId: crypto.randomUUID(), tombstones: {} };
  saveDriveSyncState(state);
  return state;
}

export function updateDriveSyncState(update: (current: DriveSyncState) => DriveSyncState): DriveSyncState {
  const next = update(ensureDriveSyncState());
  saveDriveSyncState(next);
  return next;
}
