import { ownedAudioIds } from "./sessionAudio";
import { ownedImageIds } from "./sessionImages";
import {
  loadSessions,
  deleteAudioAssets,
  deleteSceneImages,
  exportSessionBundle,
  loadAudioAsset,
  loadSceneImage,
  saveAudioAsset,
  saveSceneImage,
  markSessionDeleted,
  saveSessions,
  validBundleSession,
} from "./storage";
import type { GameSession } from "./types";

const backupFormat = "litednd-drive-backup";
import { DEFAULT_NARRATORS, validPlayerProfile, type PlayerProfile } from "./narrator";

const backupVersion = 1;

export interface SessionBackup {
  session: GameSession;
  images: Record<string, string>;
  audio: Record<string, string>;
}

export interface SyncedApiKey {
  value: string | null;
  updatedAt: string;
}

export interface ApiKeySyncConsent {
  enabled: boolean;
  updatedAt: string;
}

export interface DriveBackup {
  format: typeof backupFormat;
  version: typeof backupVersion;
  exportedAt: string;
  deviceId: string;
  revision: number;
  sessions: SessionBackup[];
  tombstones: Record<string, string>;
  syncedApiKey?: SyncedApiKey;
  apiKeySyncConsent?: ApiKeySyncConsent;
  keyVault?: Record<string, unknown>;
  playerProfile?: PlayerProfile;
  narratorPortraits?: Record<string, string>;
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const assetData = /^data:(?:image|audio)\/[\w.+-]+;base64,[a-z0-9+/]+={0,2}$/i;
const isoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const assetMap = (value: unknown): value is Record<string, string> =>
  record(value) && Object.values(value).every((entry) => text(entry) && assetData.test(entry));

function validTimestamp(value: string): boolean {
  if (!isoDateTime.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function validSyncedApiKey(value: unknown): value is SyncedApiKey {
  return record(value) && text(value.updatedAt) && validTimestamp(value.updatedAt) &&
    (value.value === null || (text(value.value) && value.value.length <= 1024 && /^\S+$/u.test(value.value)));
}

function validApiKeySyncConsent(value: unknown): value is ApiKeySyncConsent {
  return record(value) && typeof value.enabled === "boolean" && text(value.updatedAt) && validTimestamp(value.updatedAt);
}

function validSessionBackup(value: unknown): value is SessionBackup {
  return record(value) && validBundleSession(value.session) && assetMap(value.images) && assetMap(value.audio);
}

export function validDriveBackup(value: unknown): value is DriveBackup {
  if (!record(value) || !Array.isArray(value.sessions) || !record(value.tombstones)) return false;
  const sessionIds = new Set<string>();
  const validSessions = value.sessions.every((entry) => {
    if (!validSessionBackup(entry) || sessionIds.has(entry.session.id)) return false;
    sessionIds.add(entry.session.id);
    return true;
  });
  return value.format === backupFormat && value.version === backupVersion && validSessions &&
    text(value.exportedAt) && text(value.deviceId) &&
    typeof value.revision === "number" && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    Object.values(value.tombstones).every(text) &&
    (value.syncedApiKey === undefined || validSyncedApiKey(value.syncedApiKey)) &&
    (value.apiKeySyncConsent === undefined || validApiKeySyncConsent(value.apiKeySyncConsent)) &&
    (value.keyVault === undefined || record(value.keyVault)) &&
    (value.playerProfile === undefined || validPlayerProfile(value.playerProfile)) &&
    (value.narratorPortraits === undefined || assetMap(value.narratorPortraits));
}

export function parseDriveBackupDetails(jsonText: string): { backup: DriveBackup; hasLegacyKeyVault: boolean } {
  let value: unknown;
  try { value = JSON.parse(jsonText); } catch { throw new Error("The Google Drive backup is not valid JSON."); }
  const hasLegacyKeyVault = record(value) && value.keyVault !== undefined;
  if (!validDriveBackup(value)) throw new Error("The Google Drive backup is damaged or uses an unsupported format.");
  return {
    backup: {
      format: value.format,
      version: value.version,
      exportedAt: value.exportedAt,
      deviceId: value.deviceId,
      revision: value.revision,
      sessions: value.sessions,
      tombstones: { ...value.tombstones },
      ...(value.syncedApiKey ? { syncedApiKey: { ...value.syncedApiKey } } : {}),
      ...(value.apiKeySyncConsent ? { apiKeySyncConsent: { ...value.apiKeySyncConsent } } : {}),
      ...(record(value.keyVault) ? { keyVault: value.keyVault } : {}),
      ...(validPlayerProfile(value.playerProfile) ? { playerProfile: value.playerProfile } : {}),
      ...(assetMap(value.narratorPortraits) ? { narratorPortraits: value.narratorPortraits } : {}),
    },
    hasLegacyKeyVault,
  };
}

export function parseDriveBackup(jsonText: string): DriveBackup {
  return parseDriveBackupDetails(jsonText).backup;
}

async function backupSession(session: GameSession): Promise<SessionBackup> {
  const bundle = JSON.parse(await exportSessionBundle(session)) as {
    session: GameSession;
    images: Record<string, string>;
    audio?: Record<string, string>;
  };
  return { session: bundle.session, images: bundle.images, audio: bundle.audio ?? {} };
}

export async function createLocalBackup(
  sessions: readonly GameSession[],
  deviceId: string,
  tombstones: Record<string, string>,
  syncedApiKey?: SyncedApiKey,
  apiKeySyncConsent?: ApiKeySyncConsent,
  playerProfile?: PlayerProfile,
): Promise<DriveBackup> {
  if (playerProfile
    && !playerProfile.customNarrators.length
    && !Object.keys(playerProfile.notesByNarrator).length
    && !playerProfile.recommendations.length
    && !Object.keys(playerProfile.deletedNarrators ?? {}).length
    && !playerProfile.activeNarratorUpdatedAt
    && playerProfile.activeNarratorId === "narrator-chronicler") {
    playerProfile = undefined;
  }
  // narrator portraits live in the shared image store outside any session — they travel
  // with the profile they belong to so a restored narrator keeps their face
  const narratorPortraits: Record<string, string> = {};
  if (playerProfile) {
    const ids = new Set([...DEFAULT_NARRATORS.map(({ id }) => id), ...playerProfile.customNarrators.map(({ id }) => id)]);
    for (const id of ids) {
      const data = await loadSceneImage(`narrator-portrait-${id}`);
      if (data) narratorPortraits[id] = data;
    }
  }
  return {
    format: backupFormat,
    version: backupVersion,
    exportedAt: new Date().toISOString(),
    deviceId,
    revision: 0,
    sessions: await Promise.all(sessions.map(backupSession)),
    tombstones: { ...tombstones },
    ...(syncedApiKey ? { syncedApiKey } : {}),
    ...(apiKeySyncConsent ? { apiKeySyncConsent } : {}),
    ...(playerProfile ? { playerProfile } : {}),
    ...(Object.keys(narratorPortraits).length ? { narratorPortraits } : {}),
  };
}

function newerTombstones(first: Record<string, string>, second: Record<string, string>): Record<string, string> {
  const merged = { ...first };
  for (const [id, deletedAt] of Object.entries(second)) {
    if (!merged[id] || deletedAt > merged[id]) merged[id] = deletedAt;
  }
  return merged;
}

function deleted(tombstones: Record<string, string>, session: GameSession): boolean {
  const deletedAt = tombstones[session.id];
  return Boolean(deletedAt && deletedAt >= session.updatedAt);
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (!record(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([first], [second]) => first.localeCompare(second)).map(([key, entry]) => [key, canonicalValue(entry)]));
}

export function sameDriveBackupContent(first: DriveBackup, second: DriveBackup): boolean {
  return JSON.stringify(canonicalValue({
    sessions: first.sessions,
    tombstones: first.tombstones,
    syncedApiKey: first.syncedApiKey,
    apiKeySyncConsent: first.apiKeySyncConsent,
    keyVault: first.keyVault,
    playerProfile: first.playerProfile,
    narratorPortraits: first.narratorPortraits,
  })) === JSON.stringify(canonicalValue({
    sessions: second.sessions,
    tombstones: second.tombstones,
    syncedApiKey: second.syncedApiKey,
    apiKeySyncConsent: second.apiKeySyncConsent,
    keyVault: second.keyVault,
    playerProfile: second.playerProfile,
    narratorPortraits: second.narratorPortraits,
  }));
}

export function mergeSyncedApiKeys(first: SyncedApiKey | undefined, second: SyncedApiKey | undefined): SyncedApiKey | undefined {
  if (!first) return second;
  if (!second) return first;
  if (first.updatedAt !== second.updatedAt) return first.updatedAt > second.updatedAt ? first : second;
  if (first.value === second.value) return first;
  if (first.value === null) return first;
  if (second.value === null) return second;
  return first.value >= second.value ? first : second;
}

export function mergeApiKeySyncConsents(first: ApiKeySyncConsent | undefined, second: ApiKeySyncConsent | undefined): ApiKeySyncConsent | undefined {
  if (!first) return second;
  if (!second) return first;
  if (first.updatedAt !== second.updatedAt) return first.updatedAt > second.updatedAt ? first : second;
  if (first.enabled === second.enabled) return first;
  // Equal-time conflicting writes prefer the privacy-preserving choice.
  return first.enabled ? second : first;
}

function legacyKeyVaultSecretUpdatedAt(value: Record<string, unknown> | undefined): string {
  if (!value) return "";
  if (text(value.secretUpdatedAt)) return value.secretUpdatedAt;
  if (text(value.updatedAt)) return value.updatedAt;
  return text(value.createdAt) ? value.createdAt : "";
}

function mergeLegacyKeyVaults(
  first: Record<string, unknown> | undefined,
  second: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!first) return second;
  if (!second) return first;
  return legacyKeyVaultSecretUpdatedAt(second) > legacyKeyVaultSecretUpdatedAt(first) ? second : first;
}

function enforceApiKeySyncConsent(backup: DriveBackup): DriveBackup {
  if (backup.apiKeySyncConsent?.enabled || !backup.syncedApiKey) return backup;
  const next = { ...backup };
  delete next.syncedApiKey;
  return next;
}

export function mergeRemoteDriveBackups(backups: readonly DriveBackup[]): DriveBackup | null {
  let merged: DriveBackup | null = null;
  for (const original of backups) {
    const backup = enforceApiKeySyncConsent(original);
    merged = merged ? mergeDriveBackups(merged, backup) : backup;
  }
  return merged;
}

export function mergeDriveBackups(local: DriveBackup, remote: DriveBackup | null): DriveBackup {
  const tombstones = newerTombstones(local.tombstones, remote?.tombstones ?? {});
  const merged = new Map<string, SessionBackup>();
  for (const entry of local.sessions) merged.set(entry.session.id, entry);
  for (const entry of remote?.sessions ?? []) {
    const existing = merged.get(entry.session.id);
    if (!existing || entry.session.updatedAt > existing.session.updatedAt) merged.set(entry.session.id, entry);
  }
  const sessions = [...merged.values()].filter(({ session }) => !deleted(tombstones, session));
  const apiKeySyncConsent = mergeApiKeySyncConsents(local.apiKeySyncConsent, remote?.apiKeySyncConsent);
  const syncedApiKey = apiKeySyncConsent?.enabled ? mergeSyncedApiKeys(local.syncedApiKey, remote?.syncedApiKey) : undefined;
  const keyVault = syncedApiKey ? undefined : mergeLegacyKeyVaults(local.keyVault, remote?.keyVault);
  const playerProfile = mergePlayerProfiles(local.playerProfile, remote?.playerProfile);
  const narratorPortraits = { ...remote?.narratorPortraits, ...local.narratorPortraits };
  return {
    format: backupFormat,
    version: backupVersion,
    exportedAt: new Date().toISOString(),
    deviceId: local.deviceId,
    revision: Math.max(local.revision, remote?.revision ?? 0) + 1,
    sessions,
    tombstones,
    ...(syncedApiKey ? { syncedApiKey } : {}),
    ...(apiKeySyncConsent ? { apiKeySyncConsent } : {}),
    ...(keyVault ? { keyVault } : {}),
    ...(playerProfile ? { playerProfile } : {}),
    ...(Object.keys(narratorPortraits).length ? { narratorPortraits } : {}),
  };
}

export function mergePlayerProfiles(first: PlayerProfile | undefined, second: PlayerProfile | undefined): PlayerProfile | undefined {
  if (!first) return second;
  if (!second) return first;
  // per-field independence: a selection is not a narrator edit, and a deletion is forever.
  // timestamps scope each conflict to the exact field that changed — a newer selection never
  // resurrects a stale narrator definition, and tombstones win over any copy of the deleted
  const tombstones: Record<string, string> = {};
  for (const source of [first.deletedNarrators ?? {}, second.deletedNarrators ?? {}]) {
    for (const [id, deletedAt] of Object.entries(source)) {
      if (!tombstones[id] || deletedAt > tombstones[id]) tombstones[id] = deletedAt;
    }
  }
  const narratorVersions = new Map<string, PlayerProfile["customNarrators"][number]>();
  for (const narrator of [...second.customNarrators, ...first.customNarrators]) {
    const existing = narratorVersions.get(narrator.id);
    const stamp = narrator.updatedAt || narrator.createdAt;
    const existingStamp = existing ? (existing.updatedAt || existing.createdAt) : "";
    if (!existing || stamp >= existingStamp) narratorVersions.set(narrator.id, narrator);
  }
  const customNarrators = [...narratorVersions.values()].filter((narrator) => {
    const deletedAt = tombstones[narrator.id];
    return !deletedAt || deletedAt < (narrator.updatedAt || narrator.createdAt);
  });
  const narratorIds = new Set([...Object.keys(first.notesByNarrator), ...Object.keys(second.notesByNarrator)]);
  const notesByNarrator: PlayerProfile["notesByNarrator"] = {};
  for (const id of narratorIds) {
    const notes = new Map<string, PlayerProfile["notesByNarrator"][string][number]>();
    for (const note of second.notesByNarrator[id] ?? []) notes.set(note.id, note);
    for (const note of first.notesByNarrator[id] ?? []) notes.set(note.id, note);
    if (notes.size) notesByNarrator[id] = [...notes.values()];
  }
  const recommendations = new Map<string, PlayerProfile["recommendations"][number]>();
  for (const entry of [...second.recommendations, ...first.recommendations]) {
    const existing = recommendations.get(entry.id);
    if (!existing || existing.status === "pending") recommendations.set(entry.id, entry);
  }
  const firstSelectionStamp = first.activeNarratorUpdatedAt ?? "";
  const secondSelectionStamp = second.activeNarratorUpdatedAt ?? "";
  const selectionWinner = firstSelectionStamp >= secondSelectionStamp ? first : second;
  const knownIds = new Set([...customNarrators.map(({ id }) => id), "narrator-chronicler", "narrator-wit", "narrator-poet", "narrator-blade", "narrator-hangman", "narrator-confidant"]);
  const activeNarratorId = knownIds.has(selectionWinner.activeNarratorId) ? selectionWinner.activeNarratorId : "narrator-chronicler";
  return {
    version: 1,
    customNarrators,
    activeNarratorId,
    activeNarratorUpdatedAt: selectionWinner.activeNarratorUpdatedAt,
    ...(Object.keys(tombstones).length ? { deletedNarrators: tombstones } : {}),
    notesByNarrator,
    recommendations: [...recommendations.values()],
    updatedAt: first.updatedAt >= second.updatedAt ? first.updatedAt : second.updatedAt,
  };
}

function collectAssets(entries: readonly SessionBackup[], kind: "images" | "audio"): Map<string, string> {
  const assets = new Map<string, string>();
  for (const entry of entries) {
    for (const [id, data] of Object.entries(entry[kind])) {
      const existing = assets.get(id);
      if (existing && existing !== data) throw new Error("The Google Drive backup contains conflicting asset data.");
      assets.set(id, data);
    }
  }
  return assets;
}

async function rollbackAssets(
  images: Map<string, string | null>,
  audio: Map<string, string | null>,
): Promise<void> {
  await Promise.all([
    ...[...images].map(async ([id, previous]) => previous === null ? deleteSceneImages([id]) : saveSceneImage(id, previous)),
    ...[...audio].map(async ([id, previous]) => previous === null ? deleteAudioAssets([id]) : saveAudioAsset(id, previous)),
  ]).catch(() => {});
}

export async function applyDriveBackup(backup: DriveBackup, localSessions: readonly GameSession[]): Promise<GameSession[]> {
  const sessions = backup.sessions.map(({ session }) => session);
  const images = collectAssets(backup.sessions, "images");
  const audio = collectAssets(backup.sessions, "audio");
  const previousImages = new Map<string, string | null>();
  const previousAudio = new Map<string, string | null>();
  try {
    for (const id of images.keys()) previousImages.set(id, await loadSceneImage(id));
    for (const [narratorId, data] of Object.entries(backup.narratorPortraits ?? {})) {
      await saveSceneImage(`narrator-portrait-${narratorId}`, data);
    }
    for (const id of audio.keys()) previousAudio.set(id, await loadAudioAsset(id));
    for (const [id, data] of images) {
      if (previousImages.get(id) !== data) await saveSceneImage(id, data);
    }
    for (const [id, data] of audio) {
      if (previousAudio.get(id) !== data) await saveAudioAsset(id, data);
    }
    const backupIds = new Set(sessions.map(({ id }) => id));
    for (const local of localSessions) {
      if (backupIds.has(local.id)) continue;
      const cloudDeletedAt = backup.tombstones[local.id] ? Date.parse(backup.tombstones[local.id]) : Number.NaN;
      markSessionDeleted(local.id, Number.isFinite(cloudDeletedAt) ? cloudDeletedAt : Date.now());
    }
    await saveSessions(sessions);
  } catch (error) {
    await rollbackAssets(previousImages, previousAudio);
    throw error;
  }

  // merge-on-write can preserve local campaigns missing from the backup (edited after the cloud
  // deletion); their assets must survive cleanup, so compute keep-sets from the final stored state.
  const surviving = await loadSessions();
  const keepImages = new Set(surviving.flatMap(ownedImageIds));
  for (const narratorId of Object.keys(backup.narratorPortraits ?? {})) keepImages.add(`narrator-portrait-${narratorId}`);
  const keepAudio = new Set(surviving.flatMap(ownedAudioIds));
  const staleImages = [...new Set(localSessions.flatMap(ownedImageIds))].filter((id) => !keepImages.has(id));
  const staleAudio = [...new Set(localSessions.flatMap(ownedAudioIds))].filter((id) => !keepAudio.has(id));
  await deleteSceneImages(staleImages).catch(() => {});
  await deleteAudioAssets(staleAudio).catch(() => {});
  return sessions;
}
