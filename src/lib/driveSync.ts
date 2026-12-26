import { applyDriveBackup, createLocalBackup, mergeDriveBackups, mergeRemoteDriveBackups, offeredApiKey, parseDriveBackupDetails, sameDriveBackupContent, type DriveBackup, type SyncedApiKey } from "./driveBackup";
import type { DriveSyncState } from "./driveSyncState";
import { mergePlayerProfiles } from "./driveBackup";
import { downloadDriveBackup, driveBackupFileName, findDriveBackups, uploadDriveBackup, type DriveFileMetadata } from "./googleDrive";
import { loadPlayerProfile } from "./storage";
import type { PlayerProfile } from "./narrator";
import type { GameSession } from "./types";

export interface DriveSyncResult {
  sessions: GameSession[];
  playerProfile?: PlayerProfile;
  backup: DriveBackup;
  file: DriveFileMetadata | null;
  remoteExisted: boolean;
  hasLegacyKeyVault: boolean;
  offeredKey?: SyncedApiKey;
}

export interface DriveSyncApiKeyOptions {
  localKey?: SyncedApiKey;
}

export async function synchronizeDrive(
  accessToken: string,
  state: DriveSyncState,
  localSessions: readonly GameSession[],
  apiKeySync: DriveSyncApiKeyOptions = {},
): Promise<DriveSyncResult> {
  const files = await findDriveBackups(accessToken);
  const parsedRemotes = await Promise.all(files.map(async (file) => parseDriveBackupDetails(await downloadDriveBackup(accessToken, file.id))));
  const remote = mergeRemoteDriveBackups(parsedRemotes.map(({ backup }) => backup));
  const uploadKey = state.apiKeyUpload ? apiKeySync.localKey : undefined;
  const localProfile = loadPlayerProfile();
  const local = await createLocalBackup(localSessions, state.deviceId, state.tombstones, uploadKey, localProfile);
  const merged = mergeDriveBackups(local, remote);
  const fileName = driveBackupFileName(state.deviceId);
  const ownFile = files.find((file) => file.name === fileName) ?? null;
  const ownKey = parsedRemotes[ownFile ? files.indexOf(ownFile) : -1]?.backup.syncedApiKey;
  const needsUpload = !remote || !sameDriveBackupContent(merged, { ...remote, syncedApiKey: ownKey });
  const file = needsUpload ? await uploadDriveBackup(accessToken, ownFile?.id ?? null, merged, fileName) : ownFile ?? files[0] ?? null;
  const sessions = await applyDriveBackup(merged, localSessions, local);
  const offeredKey = state.apiKeyUpload ? offeredApiKey(parsedRemotes.map(({ backup }) => backup), apiKeySync.localKey, state.declinedApiKeyAt) : undefined;
  return {
    sessions,
    playerProfile: mergePlayerProfiles(localProfile, merged.playerProfile),
    backup: merged,
    file,
    remoteExisted: Boolean(remote),
    ...(offeredKey ? { offeredKey } : {}),
    hasLegacyKeyVault: parsedRemotes.some(({ hasLegacyKeyVault }) => hasLegacyKeyVault),
  };
}
