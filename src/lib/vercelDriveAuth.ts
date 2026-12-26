import { clearDriveAuthorizationFinished, readDriveAuthorizationFinished } from "./driveAuthSignal";
import { fetchGoogleProfile, type GoogleDriveConnection } from "./googleDrive";

const endpoint = "/api/drive/connect";
const header = "x-litednd-drive-api";
const timeoutMs = 5 * 60 * 1000;
const pollMs = 1500;

type ConnectResponse = {
  status?: unknown;
  accessToken?: unknown;
  expiresAt?: unknown;
  authorizationUrl?: unknown;
  error?: unknown;
};

class ConnectRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function connectRequest(mode: "authorize" | "poll", refresh = false): Promise<ConnectResponse> {
  const response = await fetch(`${endpoint}?mode=${mode}${refresh ? "&refresh=1" : ""}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      [header]: "1",
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  const value: ConnectResponse = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ConnectRequestError(
      typeof value.error === "string" ? value.error : "Google Drive authorization could not be completed.",
      response.status,
    );
  }
  return value;
}

function connected(response: ConnectResponse): response is ConnectResponse & { accessToken: string; expiresAt: number } {
  return response.status === "connected" && typeof response.accessToken === "string" &&
    typeof response.expiresAt === "number" && Number.isFinite(response.expiresAt);
}

async function connectionFrom(response: ConnectResponse): Promise<GoogleDriveConnection> {
  if (!connected(response)) throw new Error("Google Drive authorization returned an invalid token response.");
  const profile = await fetchGoogleProfile(response.accessToken);
  return {
    accessToken: response.accessToken,
    expiresAt: response.expiresAt,
    ...profile,
  };
}

function temporaryConnectFailure(error: unknown): boolean {
  return error instanceof TypeError ||
    (error instanceof ConnectRequestError && (error.status === 429 || error.status >= 500));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function pollForConnection(popup: Window): Promise<GoogleDriveConnection> {
  const deadline = Date.now() + timeoutMs;
  const startedAt = Date.now();
  let finishedAt: number | null = null;
  const listener = (event: MessageEvent) => {
    if (event.origin === window.location.origin &&
      (event.data as { type?: unknown } | null)?.type === "litednd-drive-authorization-finished") {
      finishedAt ??= Date.now();
    }
  };
  function authorizationFinished(): boolean {
    if (finishedAt !== null) return true;
    const markedAt = readDriveAuthorizationFinished();
    if (markedAt !== null && markedAt >= startedAt) {
      finishedAt = markedAt;
      return true;
    }
    return false;
  }

  window.addEventListener("message", listener);
  try {
    let failures = 0;
    while (Date.now() < deadline) {
      const accelerate = authorizationFinished();
      if (accelerate && Date.now() - (finishedAt ?? 0) > 12000) {
        popup.close();
        throw new Error("Google Drive authorization could not be completed.");
      }
      await wait(accelerate ? 500 : pollMs);
      try {
        const response = await connectRequest("poll", accelerate);
        failures = 0;
        if (response.status === "connected") {
          popup.close();
          return await connectionFrom(response);
        }
      } catch (error) {
        failures += 1;
        if (!temporaryConnectFailure(error) || failures >= 5) throw error;
      }
      if (popup.closed && !accelerate) {
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          await wait(500);
          try {
            const response = await connectRequest("poll");
            lastError = null;
            if (response.status === "connected") return connectionFrom(response);
          } catch (error) {
            if (!temporaryConnectFailure(error)) throw error;
            lastError = error;
          }
        }
        if (lastError) throw lastError;
        throw new Error("Google sign-in was closed before authorization finished.");
      }
    }
    popup.close();
    throw new Error("Google sign-in timed out before authorization finished.");
  } finally {
    window.removeEventListener("message", listener);
  }
}

export async function authorizeGoogleDriveVercel(): Promise<GoogleDriveConnection> {
  if (typeof window === "undefined") throw new Error("Google sign-in requires a browser.");
  clearDriveAuthorizationFinished();
  const popup = window.open("about:blank", "litednd-google-drive", "width=520,height=720,popup=yes");
  try {
    const initial = await connectRequest("authorize");
    if (initial.status === "connected") {
      popup?.close();
      return await connectionFrom(initial);
    }
    if (initial.status !== "authorization_required" || typeof initial.authorizationUrl !== "string") {
      throw new Error("Google Drive authorization could not be started.");
    }
    if (!popup) throw new Error("Allow popups for this site, then retry Google Drive sign-in.");
    popup.location.href = initial.authorizationUrl;
    return await pollForConnection(popup);
  } catch (error) {
    popup?.close();
    throw error;
  }
}

export async function confirmDriveAuthorization(callbackQuery: string): Promise<void> {
  const params = new URLSearchParams(callbackQuery);
  const response = await fetch(`${endpoint}?mode=confirm`, {
    method: "POST",
    credentials: "same-origin",
    headers: { [header]: "1", "Content-Type": "application/json" },
    body: JSON.stringify({ key: params.get("key"), grant: params.get("grant") }),
  });
  const value: ConnectResponse = await response.json().catch(() => ({}));
  if (!response.ok || value.status !== "confirmed") {
    throw new Error(typeof value.error === "string" ? value.error : "Google Drive authorization could not be completed.");
  }
}

export async function disconnectGoogleDriveVercel(): Promise<void> {
  const response = await fetch(endpoint, {
    method: "DELETE",
    credentials: "same-origin",
    headers: { [header]: "1" },
  });
  const value: ConnectResponse = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof value.error === "string" ? value.error : "Google Drive could not be disconnected.");
  }
}
