import { applyDriveBackup, createLocalBackup, mergeDriveBackups, mergeRemoteDriveBackups, parseDriveBackup, sameDriveBackupContent, type DriveBackup } from "./driveBackup";
import type { DriveSyncState } from "./driveSyncState";
import { downloadDriveBackup, driveBackupFileName, findDriveBackups, uploadDriveBackup, type DriveFileMetadata } from "./googleDrive";
import type { GameSession } from "./types";

export interface DriveSyncResult {
  sessions: GameSession[];
  backup: DriveBackup;
  file: DriveFileMetadata | null;
  remoteExisted: boolean;
}

export async function synchronizeDrive(
  accessToken: string,
  state: DriveSyncState,
  localSessions: readonly GameSession[],
): Promise<DriveSyncResult> {
  const files = await findDriveBackups(accessToken);
  const remotes = await Promise.all(files.map(async (file) => parseDriveBackup(await downloadDriveBackup(accessToken, file.id))));
  const remote = mergeRemoteDriveBackups(remotes);
  const local = await createLocalBackup(localSessions, state.deviceId, state.tombstones, state.keyVault);
  const merged = mergeDriveBackups(local, remote);
  const fileName = driveBackupFileName(state.deviceId);
  const ownFile = files.find((file) => file.name === fileName) ?? null;
  const needsUpload = !remote || !sameDriveBackupContent(merged, remote);
  const file = needsUpload ? await uploadDriveBackup(accessToken, ownFile?.id ?? null, merged, fileName) : ownFile ?? files[0] ?? null;
  const sessions = await applyDriveBackup(merged, localSessions);
  return { sessions, backup: merged, file, remoteExisted: Boolean(remote) };
}
