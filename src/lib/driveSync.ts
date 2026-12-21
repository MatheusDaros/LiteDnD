import { applyDriveBackup, createLocalBackup, mergeDriveBackups, mergeRemoteDriveBackups, parseDriveBackupDetails, sameDriveBackupContent, type ApiKeySyncConsent, type DriveBackup, type SyncedApiKey } from "./driveBackup";
import type { DriveSyncState } from "./driveSyncState";
import { downloadDriveBackup, driveBackupFileName, findDriveBackups, uploadDriveBackup, type DriveFileMetadata } from "./googleDrive";
import type { GameSession } from "./types";

export interface DriveSyncResult {
  sessions: GameSession[];
  backup: DriveBackup;
  file: DriveFileMetadata | null;
  remoteExisted: boolean;
  hasLegacyKeyVault: boolean;
}

export interface DriveSyncApiKeyOptions {
  consent?: ApiKeySyncConsent;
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
  const local = await createLocalBackup(localSessions, state.deviceId, state.tombstones, apiKeySync.localKey, apiKeySync.consent);
  const merged = mergeDriveBackups(local, remote);
  const fileName = driveBackupFileName(state.deviceId);
  const ownFile = files.find((file) => file.name === fileName) ?? null;
  const needsUpload = !remote || !sameDriveBackupContent(merged, remote);
  const file = needsUpload ? await uploadDriveBackup(accessToken, ownFile?.id ?? null, merged, fileName) : ownFile ?? files[0] ?? null;
  const sessions = await applyDriveBackup(merged, localSessions);
  return {
    sessions,
    backup: merged,
    file,
    remoteExisted: Boolean(remote),
    hasLegacyKeyVault: parsedRemotes.some(({ hasLegacyKeyVault }) => hasLegacyKeyVault),
  };
}
