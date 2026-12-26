import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { synchronizeDrive } from "./driveSync";
import { loadSessions } from "./storage";
import { createEmptyCampaignLedger, type GameSession } from "./types";

function session(id: string, updatedAt = "2026-12-17T10:00:00.000Z"): GameSession {
  return {
    id,
    title: `Campaign ${id}`,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt,
    worldPrompt: "A coastal city.",
    characterPrompt: "A courier.", difficulty: "normal",
    chapters: [],
    activeMessages: [],
    characterFacts: [],
    ledger: createEmptyCampaignLedger(),
    visualContinuityLedger: "",
    currentSceneLabel: "",
    pendingCompression: null,
    turnCount: 0,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function backup(
  game: GameSession,
  deviceId = "other-device",
  syncedApiKey?: { value: string | null; updatedAt: string },
) {
  return {
    format: "litednd-drive-backup",
    version: 1,
    exportedAt: "2026-12-17T09:00:00.000Z",
    deviceId,
    revision: 2,
    sessions: [{ session: game, images: {}, audio: {} }],
    tombstones: {},
    ...(syncedApiKey ? { syncedApiKey } : {}),
  };
}

function jsonResponse(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(value), { status, headers });
}

function uploadResponses(fileName: string) {
  return [
    new Response("", { status: 200, headers: { Location: "https://upload.example/session" } }),
    jsonResponse({ id: "file-own", name: fileName }),
  ];
}

const state = { deviceId: "device", tombstones: {} };

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));
afterEach(() => vi.unstubAllGlobals());

describe("synchronizeDrive", () => {
  it("creates this device's hidden backup and returns merged sessions", async () => {
    const game = session("one");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [] }))
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[0])
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[1]);
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", { ...state, apiKeyUpload: true }, [game], {
      localKey: {
        value: "local-synced-key",
        updatedAt: "2026-12-17T10:45:00.000Z",
      },
    });

    expect(result.sessions.map(({ id }) => id)).toEqual(["one"]);
    expect(result.backup.syncedApiKey?.value).toBe("local-synced-key");
    expect(result.file?.name).toBe("litednd-backup-device.json");
    expect((fetchMock.mock.calls[1] as [string, RequestInit])[1].method).toBe("POST");
    expect(JSON.parse((fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string).name).toBe("litednd-backup-device.json");
    const uploaded = JSON.parse(await ((fetchMock.mock.calls[2] as [string, RequestInit])[1].body as Blob).text()) as {
      syncedApiKey?: { value?: string };
    };
    expect(uploaded.syncedApiKey?.value).toBe("local-synced-key");
  });

  it("keeps local and remote API keys out of backup writes until sync is enabled", async () => {
    const localGame = session("local", "2026-12-17T11:00:00.000Z");
    const remoteGame = session("remote", "2026-12-17T10:30:00.000Z");
    const remoteBackup = backup(remoteGame, "device-a", {
      value: "remote-synced-key",
      updatedAt: "2026-12-17T10:45:00.000Z",
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(remoteBackup), { status: 200 }))
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[0])
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[1]);
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", state, [localGame], {
      localKey: { value: "local-only-key", updatedAt: "2026-12-17T11:15:00.000Z" },
    });

    expect(result.backup.syncedApiKey).toBeUndefined();
    const uploaded = JSON.parse(await ((fetchMock.mock.calls[3] as [string, RequestInit])[1].body as Blob).text()) as { syncedApiKey?: unknown };
    expect(uploaded.syncedApiKey).toBeUndefined();
  });

  it("does not rewrite a backup just because key sync is off", async () => {
    const game = session("shared", "2026-12-17T10:00:00.000Z");
    const remoteBackup = backup(game, "device-a", {
      value: "remote-synced-key",
      updatedAt: "2026-12-17T10:45:00.000Z",
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(remoteBackup), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", state, [game], {
      localKey: { value: "local-only-key", updatedAt: "2026-12-17T11:15:00.000Z" },
    });

    expect(result.backup.syncedApiKey).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("preserves the legacy encrypted vault when campaigns sync before plaintext migration", async () => {
    const localGame = session("shared", "2026-12-17T11:00:00.000Z");
    const remoteGame = session("shared", "2026-12-17T10:00:00.000Z");
    const keyVault = { format: "litednd-key-vault", version: 1, updatedAt: "2026-12-17T09:30:00.000Z" };
    const remoteBackup = { ...backup(remoteGame), keyVault };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(remoteBackup), { status: 200 }))
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[0])
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[1]);
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", state, [localGame]);

    expect(result.hasLegacyKeyVault).toBe(true);
    expect(result.backup.keyVault).toEqual(keyVault);
    const uploaded = JSON.parse(await ((fetchMock.mock.calls[3] as [string, RequestInit])[1].body as Blob).text()) as { keyVault?: unknown };
    expect(uploaded.keyVault).toEqual(keyVault);
  });

  it("merges campaigns from every per-device backup instead of only the newest file", async () => {
    const localGame = session("local", "2026-12-17T10:00:00.000Z");
    const firstRemote = session("first-remote", "2026-12-17T10:30:00.000Z");
    const secondRemote = session("second-remote", "2026-12-17T10:20:00.000Z");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [
        { id: "file-a", name: "litednd-backup-device-a.json" },
        { id: "file-b", name: "litednd-backup-device-b.json" },
      ] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(firstRemote, "device-a")), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(secondRemote, "device-b")), { status: 200 }))
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[0])
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[1]);
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", state, [localGame]);

    expect(result.sessions.map(({ id }) => id).sort()).toEqual(["first-remote", "local", "second-remote"]);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("offers a fresh opted-in browser the synced key without requiring another Drive upload", async () => {
    const items = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    const remoteGame = session("remote", "2026-12-17T10:30:00.000Z");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(remoteGame, "device-a", {
        value: "remote-synced-key",
        updatedAt: "2026-12-17T10:45:00.000Z",
      })), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", { ...state, apiKeyUpload: true }, []);

    expect(result.sessions.map(({ id }) => id)).toEqual(["remote"]);
    expect(result.backup.syncedApiKey).toBeUndefined();
    expect(result.offeredKey).toEqual({
      value: "remote-synced-key",
      updatedAt: "2026-12-17T10:45:00.000Z",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await loadSessions()).map(({ id }) => id)).toEqual(["remote"]);
    expect(items.get("litednd:sessions")).toBeUndefined();
  });

  it("does not save merged campaigns locally when the Drive upload fails", async () => {
    const items = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    const localGame = session("local", "2026-12-17T10:00:00.000Z");
    const remoteGame = session("remote", "2026-12-17T10:30:00.000Z");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(remoteGame, "device-a")), { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "network failure" } }, 500));
    vi.stubGlobal("fetch", fetchMock);

    await expect(synchronizeDrive("token", state, [localGame])).rejects.toThrow("network failure");
    expect(await loadSessions()).toEqual([]);
  });
});
