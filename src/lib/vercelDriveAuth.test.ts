import { afterEach, describe, expect, it, vi } from "vitest";
import { authorizeGoogleDriveVercel } from "./vercelDriveAuth";

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function stubBrowser(open: Window["open"]) {
  vi.stubGlobal("window", {
    open,
    location: { origin: "http://localhost:3000" },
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
