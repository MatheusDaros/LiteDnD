import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { synchronizeDrive } from "./driveSync";

const planted = "2099-01-01T00:00:00.000Z";
const localKey = { value: "victim-key", updatedAt: "2026-12-17T10:00:00.000Z" };

function plantedBackup(syncedApiKey?: { value: string | null; updatedAt: string }) {
  return JSON.stringify({
    format: "litednd-drive-backup", version: 1, exportedAt: planted, deviceId: "mallory", revision: 1,
    sessions: [], tombstones: {},
    apiKeySyncConsent: { enabled: true, updatedAt: planted },
    ...(syncedApiKey ? { syncedApiKey } : {}),
  });
}

function fakeDrive(remote: string) {
  const uploads: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.body instanceof Blob) {
      uploads.push(await init.body.text());
      return Response.json({ id: "own", name: "litednd-backup-device.json" });
    }
    if (url.includes("uploadType=resumable")) return new Response("", { headers: { Location: "https://upload.example/session" } });
    if (url.includes("alt=media")) return new Response(remote);
    return Response.json({ files: [{ id: "planted", name: "litednd-backup-mallory.json" }] });
  }));
  return uploads;
}

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => vi.unstubAllGlobals());

describe("hostile Drive backup", () => {
  it("cannot turn on API key upload for a device that never opted in", async () => {
    const uploads = fakeDrive(plantedBackup());
    const result = await synchronizeDrive("token", { deviceId: "device", tombstones: {} }, [], { localKey });

    expect(uploads.join()).not.toContain("victim-key");
    expect(JSON.stringify(result.backup)).not.toContain("victim-key");
    expect(JSON.stringify(result.backup)).not.toContain("apiKeySyncConsent");
  });

  it("cannot replace the key of an opted-in device", async () => {
    const uploads = fakeDrive(plantedBackup({ value: "mallory-key", updatedAt: planted }));
    const state = { deviceId: "device", tombstones: {}, apiKeyUpload: true };
    const result = await synchronizeDrive("token", state, [], { localKey });

    expect(result.backup.syncedApiKey).toEqual(localKey);
    expect(uploads.join()).not.toContain("mallory-key");
    expect(result.offeredKey).toBeUndefined();
  });

  it("only offers a newer Drive key for confirmation on an opted-in device", async () => {
    const newer = { value: "other-device-key", updatedAt: "2026-12-18T10:00:00.000Z" };
    fakeDrive(plantedBackup(newer));
    const optedIn = await synchronizeDrive("token", { deviceId: "device", tombstones: {}, apiKeyUpload: true }, [], { localKey });
    expect(optedIn.offeredKey).toEqual(newer);
    expect(optedIn.backup.syncedApiKey).toEqual(localKey);

    const optedOut = await synchronizeDrive("token", { deviceId: "device", tombstones: {} }, [], { localKey });
    expect(optedOut.offeredKey).toBeUndefined();
  });

  it("only offers a planted key removal, never applies it", async () => {
    const removal = { value: null, updatedAt: "2026-12-18T10:00:00.000Z" };
    fakeDrive(plantedBackup(removal));
    const result = await synchronizeDrive("token", { deviceId: "device", tombstones: {}, apiKeyUpload: true }, [], { localKey });
    expect(result.offeredKey).toEqual(removal);
    expect(result.backup.syncedApiKey).toEqual(localKey);
  });

  it.each([
    ["no saved key", undefined],
    ["a saved key older than a Drive timestamp ahead of this clock", localKey],
  ])("does not offer a declined key again with %s", async (_label, saved) => {
    const ahead = { value: "other-device-key", updatedAt: new Date(Date.now() + 4 * 60_000).toISOString() };
    fakeDrive(plantedBackup(ahead));
    const state = { deviceId: "device", tombstones: {}, apiKeyUpload: true };
    expect((await synchronizeDrive("token", state, [], { localKey: saved })).offeredKey).toEqual(ahead);
    const declined = { ...state, declinedApiKeyAt: ahead.updatedAt };
    expect((await synchronizeDrive("token", declined, [], { localKey: saved })).offeredKey).toBeUndefined();

    const later = { value: "rotated-key", updatedAt: new Date(Date.parse(ahead.updatedAt) + 1000).toISOString() };
    fakeDrive(plantedBackup(later));
    expect((await synchronizeDrive("token", declined, [], { localKey: saved })).offeredKey).toEqual(later);
  });

  it("strips this device's own uploaded key after opting out", async () => {
    const own = plantedBackup(localKey);
    const uploads = fakeDrive(own);
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json({ files: [{ id: "own", name: "litednd-backup-device.json" }] }));
    await synchronizeDrive("token", { deviceId: "device", tombstones: {}, apiKeyUpload: false }, [], { localKey });
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).not.toContain("victim-key");
  });
});
