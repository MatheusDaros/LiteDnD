import { afterEach, describe, expect, it, vi } from "vitest";
import { driveAuthorizationFinishedKey, markDriveAuthorizationFinished } from "./driveAuthSignal";
import { authorizeGoogleDriveVercel } from "./vercelDriveAuth";

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, String(value)),
  };
}

function stubBrowser(open: Window["open"]) {
  vi.stubGlobal("window", {
    open,
    location: { origin: "http://localhost:3000" },
    localStorage: memoryStorage(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("authorizeGoogleDriveVercel", () => {
  it("uses an existing grant even when the browser blocks the provisional popup", async () => {
    const open = vi.fn<Window["open"]>().mockReturnValue(null);
    stubBrowser(open);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ status: "connected", accessToken: "drive-token", expiresAt: Date.now() + 60000 }))
      .mockResolvedValueOnce(jsonResponse({ email: "player@example.com" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(authorizeGoogleDriveVercel()).resolves.toMatchObject({
      accessToken: "drive-token",
      email: "player@example.com",
    });
    expect(open).toHaveBeenCalledWith("about:blank", "litednd-google-drive", "width=520,height=720,popup=yes");
  });

  it("accepts a completed authorization after the callback closes the popup", async () => {
    const popup = {
      closed: true,
      close: vi.fn(),
      location: { href: "" },
    } as unknown as Window;
    const open = vi.fn<Window["open"]>().mockImplementation(() => popup);
    stubBrowser(open);
    const expiresAt = Date.now() + 60000;
    let polls = 0;
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://www.googleapis.com/oauth2/v3/userinfo") return Promise.resolve(jsonResponse({ email: "player@example.com" }));
      if (url.includes("mode=authorize")) {
        return Promise.resolve(jsonResponse({ status: "authorization_required", authorizationUrl: "https://connect.vercel.com/authorize/request" }));
      }
      polls += 1;
      if (polls === 1) {
        markDriveAuthorizationFinished();
        return Promise.resolve(jsonResponse({ status: "authorization_required" }));
      }
      return Promise.resolve(jsonResponse({ status: "connected", accessToken: "drive-token", expiresAt }));
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(authorizeGoogleDriveVercel()).resolves.toMatchObject({
      accessToken: "drive-token",
      email: "player@example.com",
    });
    expect(window.localStorage.getItem(driveAuthorizationFinishedKey)).not.toBeNull();
  });

  it("requires an unblocked popup only when a new consent flow is needed", async () => {
    const open = vi.fn<Window["open"]>().mockReturnValue(null);
    stubBrowser(open);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse({
      status: "authorization_required",
      authorizationUrl: "https://connect.vercel.com/authorize/request",
    })));

    await expect(authorizeGoogleDriveVercel()).rejects.toThrow("Allow popups for this site");
  });
});
