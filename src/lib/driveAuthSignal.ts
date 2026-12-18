export const driveAuthorizationFinishedKey = "litednd:drive-auth-finished";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function clearDriveAuthorizationFinished(): void {
  try {
    storage()?.removeItem(driveAuthorizationFinishedKey);
  } catch {
    // Storage can be unavailable in hardened browsing modes; postMessage remains as a fallback.
  }
}

export function markDriveAuthorizationFinished(): void {
  try {
    storage()?.setItem(driveAuthorizationFinishedKey, String(Date.now()));
  } catch {
    // Storage can be unavailable in hardened browsing modes; postMessage remains as a fallback.
  }
}

export function readDriveAuthorizationFinished(): number | null {
  try {
    const raw = storage()?.getItem(driveAuthorizationFinishedKey);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}
