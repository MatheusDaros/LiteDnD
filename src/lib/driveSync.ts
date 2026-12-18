import { applyDriveBackup, createLocalBackup, mergeDriveBackups, parseDriveBackup, type DriveBackup } from "./driveBackup";
import type { DriveSyncState } from "./driveSyncState";
import { downloadDriveBackup, findDriveBackup, uploadDriveBackup, type DriveFileMetadata } from "./googleDrive";
import type { GameSession } from "./types";

export interface DriveSyncResult {
  sessions: GameSession[];
  backup: DriveBackup;
  file: DriveFileMetadata;
  remoteExisted: boolean;
}

export async function synchronizeDrive(
  accessToken: string,
  state: DriveSyncState,
  localSessions: readonly GameSession[],
): Promise<DriveSyncResult> {
  const existing = await findDriveBackup(accessToken);
  const remote = existing ? parseDriveBackup(await downloadDriveBackup(accessToken, existing.id)) : null;
  const local = await createLocalBackup(localSessions, state.deviceId, state.tombstones, state.keyVault);
  const merged = mergeDriveBackups(local, remote);
  const sessions = await applyDriveBackup(merged, localSessions);
  const file = await uploadDriveBackup(accessToken, existing?.id ?? null, merged);
  return { sessions, backup: merged, file, remoteExisted: Boolean(existing) };
}
