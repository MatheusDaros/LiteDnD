import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureDriveSyncState, loadDriveSyncState } from "./driveSyncState";

function browserWith(value: string | null) {
  let current = value;
  const storage = {
    getItem: vi.fn(() => current),
    setItem: vi.fn((_key: string, next: string) => {
      current = next;
    }),
  };
  vi.stubGlobal("window", { localStorage: storage });
  return storage;
}

afterEach(() => vi.unstubAllGlobals());

describe("drive sync state", () => {
  it("migrates legacy OAuth client state without carrying the obsolete client ID forward", () => {
    browserWith(JSON.stringify({
      clientId: "legacy.apps.googleusercontent.com",
      accountEmail: "player@example.com",
      deviceId: "device-1",
      tombstones: { campaign: "2026-12-18T00:00:00.000Z" },
    }));

    expect(loadDriveSyncState()).toEqual({
      accountEmail: "player@example.com",
      deviceId: "device-1",
      tombstones: { campaign: "2026-12-18T00:00:00.000Z" },
    });
  });

  it("keeps malformed saved state unknown instead of treating it as an empty backup state", () => {
    browserWith(JSON.stringify({ deviceId: "device-1", tombstones: { campaign: 4 } }));
    expect(loadDriveSyncState()).toBeNull();
  });

  it("persists the explicit API key sync choice and rejects malformed values", () => {
    browserWith(JSON.stringify({ deviceId: "device-1", tombstones: {}, apiKeyUpload: true }));
    expect(loadDriveSyncState()?.apiKeyUpload).toBe(true);

    browserWith(JSON.stringify({ deviceId: "device-1", tombstones: {}, apiKeyUpload: "yes" }));
    expect(loadDriveSyncState()).toBeNull();
  });

  it("persists a declined Drive key and rejects malformed values", () => {
    browserWith(JSON.stringify({ deviceId: "device-1", tombstones: {}, declinedApiKeyAt: "2026-12-18T00:00:00.000Z" }));
    expect(loadDriveSyncState()?.declinedApiKeyAt).toBe("2026-12-18T00:00:00.000Z");

    browserWith(JSON.stringify({ deviceId: "device-1", tombstones: {}, declinedApiKeyAt: 1 }));
    expect(loadDriveSyncState()).toBeNull();
  });

  it("creates a stable device ID only when no valid state exists", () => {
    const storage = browserWith(null);
    const first = ensureDriveSyncState();
    const second = ensureDriveSyncState();
    expect(first.deviceId).toBeTruthy();
    expect(second.deviceId).toBe(first.deviceId);
    expect(storage.setItem).toHaveBeenCalledOnce();
  });
});
