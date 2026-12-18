import { afterEach, describe, expect, it, vi } from "vitest";
import { synchronizeDrive } from "./driveSync";
import type { GameSession } from "./types";

function session(id: string, updatedAt = "2026-12-17T10:00:00.000Z"): GameSession {
  return {
    id,
    title: `Campaign ${id}`,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt,
    worldPrompt: "A coastal city.",
    characterPrompt: "A courier.",
    chapters: [],
    activeMessages: [],
    characterFacts: [],
    visualContinuityLedger: "",
    currentSceneLabel: "",
    pendingCompression: null,
    turnCount: 0,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function backup(game: GameSession, deviceId = "other-device") {
  return {
    format: "litednd-drive-backup",
    version: 1,
    exportedAt: "2026-12-17T09:00:00.000Z",
    deviceId,
    revision: 2,
    sessions: [{ session: game, images: {}, audio: {} }],
    tombstones: {},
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

const state = { clientId: "", deviceId: "device", tombstones: {} };

afterEach(() => vi.unstubAllGlobals());

describe("synchronizeDrive", () => {
  it("creates this device's hidden backup and returns merged sessions", async () => {
    const game = session("one");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [] }))
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[0])
      .mockResolvedValueOnce(uploadResponses("litednd-backup-device.json")[1]);
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", state, [game]);

    expect(result.sessions.map(({ id }) => id)).toEqual(["one"]);
    expect(result.file?.name).toBe("litednd-backup-device.json");
    expect((fetchMock.mock.calls[1] as [string, RequestInit])[1].method).toBe("POST");
    expect(JSON.parse((fetchMock.mock.calls[1] as [string, RequestInit])[1].body as string).name).toBe("litednd-backup-device.json");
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

  it("restores a fresh browser without requiring another Drive upload", async () => {
    const items = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    vi.stubGlobal("indexedDB", undefined);
    const remoteGame = session("remote", "2026-12-17T10:30:00.000Z");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(remoteGame, "device-a")), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", state, []);

    expect(result.sessions.map(({ id }) => id)).toEqual(["remote"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(items.get("litednd:sessions")).toContain("remote");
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
    vi.stubGlobal("indexedDB", undefined);
    const localGame = session("local", "2026-12-17T10:00:00.000Z");
    const remoteGame = session("remote", "2026-12-17T10:30:00.000Z");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [{ id: "file-a", name: "litednd-backup-device-a.json" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(remoteGame, "device-a")), { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "network failure" } }, 500));
    vi.stubGlobal("fetch", fetchMock);

    await expect(synchronizeDrive("token", state, [localGame])).rejects.toThrow("network failure");
    expect(items.get("litednd:sessions")).toBeUndefined();
  });
});
