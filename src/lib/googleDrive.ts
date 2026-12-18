export const legacyDriveBackupFileName = "litednd-backup.json";
export const driveBackupFilePrefix = "litednd-backup-";
export const driveAppDataScope = "https://www.googleapis.com/auth/drive.appdata";

export function driveBackupFileName(deviceId: string): string {
  return `${driveBackupFilePrefix}${encodeURIComponent(deviceId)}.json`;
}

const identityScopes = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  driveAppDataScope,
].join(" ");

export interface GoogleDriveConnection {
  accessToken: string;
  expiresAt: number;
  email?: string;
  name?: string;
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
  headRevisionId?: string;
}

export class DriveApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DriveApiError";
    this.status = status;
  }
}

type TokenResponse = {
  access_token?: string;
  expires_in?: string | number;
  scope?: string;
  error?: string;
  error_description?: string;
};

type TokenClient = {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
};

type GoogleIdentity = {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (response: TokenResponse) => void;
        error_callback?: (error: { type?: string }) => void;
      }) => TokenClient;
      hasGrantedAllScopes?: (response: TokenResponse, ...scopes: string[]) => boolean;
      revoke?: (token: string, callback: () => void) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

let identityScript: Promise<GoogleIdentity> | null = null;

export function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (typeof window === "undefined") return Promise.reject(new Error("Google sign-in requires a browser."));
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google);
  identityScript ??= new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    const script = existing ?? document.createElement("script");
    const complete = () => window.google?.accounts?.oauth2 ? resolve(window.google) : reject(new Error("Google sign-in did not initialize."));
    if (!existing) {
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onerror = () => reject(new Error("Google sign-in could not be loaded."));
      document.head.append(script);
    }
    script.addEventListener("load", complete, { once: true });
    if (window.google?.accounts?.oauth2) complete();
  });
  return identityScript;
}

async function fetchProfile(accessToken: string): Promise<{ email?: string; name?: string }> {
  try {
    const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return {};
    const profile: unknown = await response.json();
    if (!profile || typeof profile !== "object") return {};
    const value = profile as Record<string, unknown>;
    return {
      ...(typeof value.email === "string" ? { email: value.email } : {}),
      ...(typeof value.name === "string" ? { name: value.name } : {}),
    };
  } catch {
    return {};
  }
}

export async function authorizeGoogleDrive(clientId: string): Promise<GoogleDriveConnection> {
  if (!clientId.trim().endsWith(".apps.googleusercontent.com")) throw new Error("Enter a valid Google OAuth web client ID.");
  const google = await loadGoogleIdentity();
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId.trim(),
      scope: identityScopes,
      prompt: "",
      callback: (response) => {
        void (async () => {
          if (response.error) {
            reject(new Error(response.error_description || response.error));
            return;
          }
          if (!response.access_token) {
            reject(new Error("Google did not return an access token."));
            return;
          }
          const granted = google.accounts.oauth2.hasGrantedAllScopes?.(response, driveAppDataScope) ??
            Boolean(response.scope?.split(/\s+/).includes(driveAppDataScope));
          if (!granted) {
            reject(new Error("Google Drive app-data access was not granted."));
            return;
          }
          const seconds = Number(response.expires_in ?? 3600);
          const profile = await fetchProfile(response.access_token);
          resolve({
            accessToken: response.access_token,
            expiresAt: Date.now() + Math.max(0, seconds - 30) * 1000,
            ...profile,
          });
        })();
      },
      error_callback: (error) => reject(new Error(
        error.type === "popup_closed" ? "Google sign-in was closed before authorization finished." : "Google sign-in could not be completed.",
      )),
    });
    client.requestAccessToken();
  });
}

export function revokeGoogleDrive(connection: GoogleDriveConnection): Promise<void> {
  return new Promise((resolve) => {
    const revoke = window.google?.accounts.oauth2.revoke;
    if (!revoke) {
      resolve();
      return;
    }
    revoke(connection.accessToken, () => resolve());
  });
}

async function errorMessage(response: Response, fallback: string): Promise<Error> {
  try {
    const value: unknown = await response.json();
    const message = value && typeof value === "object" && "error" in value &&
      value.error && typeof value.error === "object" && "message" in value.error &&
      typeof value.error.message === "string" ? value.error.message : fallback;
    return new DriveApiError(message, response.status);
  } catch {
    return new DriveApiError(fallback, response.status);
  }
}

async function driveFetch(token: string, input: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...init?.headers },
  });
  if (!response.ok) throw await errorMessage(response, `Google Drive request failed (${response.status}).`);
  return response;
}

function backupMetadata(value: unknown): DriveFileMetadata | null {
  if (!value || typeof value !== "object") return null;
  const metadata = value as Record<string, unknown>;
  if (typeof metadata.id !== "string" || typeof metadata.name !== "string") return null;
  return {
    id: metadata.id,
    name: metadata.name,
    ...(typeof metadata.modifiedTime === "string" ? { modifiedTime: metadata.modifiedTime } : {}),
    ...(typeof metadata.size === "string" ? { size: metadata.size } : {}),
    ...(typeof metadata.headRevisionId === "string" ? { headRevisionId: metadata.headRevisionId } : {}),
  };
}

function isDriveBackupName(name: string): boolean {
  return name === legacyDriveBackupFileName ||
    (name.startsWith(driveBackupFilePrefix) && name.endsWith(".json"));
}

export async function findDriveBackups(token: string): Promise<DriveFileMetadata[]> {
  const files: DriveFileMetadata[] = [];
  let pageToken = "";
  do {
    const parameters = new URLSearchParams({
      spaces: "appDataFolder",
      q: `name contains 'litednd-backup' and trashed = false`,
      fields: "nextPageToken,files(id,name,modifiedTime,size,headRevisionId)",
      orderBy: "modifiedTime desc",
      pageSize: "100",
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await driveFetch(token, `https://www.googleapis.com/drive/v3/files?${parameters}`);
    const value: unknown = await response.json();
    if (!value || typeof value !== "object" || !Array.isArray((value as { files?: unknown }).files)) {
      throw new Error("Google Drive returned an invalid backup file list.");
    }
    for (const entry of (value as { files: unknown[] }).files) {
      const metadata = backupMetadata(entry);
      if (metadata && isDriveBackupName(metadata.name)) files.push(metadata);
    }
    const tokenValue = (value as { nextPageToken?: unknown }).nextPageToken;
    pageToken = typeof tokenValue === "string" ? tokenValue : "";
  } while (pageToken);
  return files;
}

export async function downloadDriveBackup(token: string, fileId: string): Promise<string> {
  const response = await driveFetch(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
  return response.text();
}

export async function uploadDriveBackup(
  token: string,
  fileId: string | null,
  payload: unknown,
  fileName: string,
): Promise<DriveFileMetadata> {
  const content = JSON.stringify(payload);
  const endpoint = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=resumable&fields=id,name,modifiedTime,size,headRevisionId`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,modifiedTime,size,headRevisionId";
  const metadata = fileId ? {} : {
    name: fileName,
    parents: ["appDataFolder"],
    mimeType: "application/json",
  };
  const initiate = await driveFetch(token, endpoint, {
    method: fileId ? "PATCH" : "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "application/json",
    },
    body: JSON.stringify(metadata),
  });
  const uploadUrl = initiate.headers.get("Location");
  if (!uploadUrl) throw new Error("Google Drive did not provide an upload session.");
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: new Blob([content], { type: "application/json" }),
  });
  if (!response.ok) throw await errorMessage(response, `Google Drive backup upload failed (${response.status}).`);
  const value: unknown = await response.json();
  if (!value || typeof value !== "object" || typeof (value as Record<string, unknown>).id !== "string") {
    throw new Error("Google Drive returned invalid backup metadata.");
  }
  const metadataValue = value as Record<string, unknown>;
  return {
    id: metadataValue.id as string,
    name: typeof metadataValue.name === "string" ? metadataValue.name : fileName,
    ...(typeof metadataValue.modifiedTime === "string" ? { modifiedTime: metadataValue.modifiedTime } : {}),
    ...(typeof metadataValue.size === "string" ? { size: metadataValue.size } : {}),
    ...(typeof metadataValue.headRevisionId === "string" ? { headRevisionId: metadataValue.headRevisionId } : {}),
  };
}

export async function deleteDriveBackup(token: string, fileId: string): Promise<void> {
  await driveFetch(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, { method: "DELETE" });
}
