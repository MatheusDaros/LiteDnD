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

function backup(game: GameSession) {
  return {
    format: "litednd-drive-backup",
    version: 1,
    exportedAt: "2026-12-17T09:00:00.000Z",
    deviceId: "other-device",
    revision: 2,
    sessions: [{ session: game, images: {}, audio: {} }],
    tombstones: {},
  };
}

function jsonResponse(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(value), { status, headers });
}

afterEach(() => vi.unstubAllGlobals());

describe("synchronizeDrive", () => {
  it("creates the first hidden backup and returns merged sessions", async () => {
    const game = session("one");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ files: [] }))
      .mockResolvedValueOnce(new Response("", { status: 200, headers: { Location: "https://upload.example/session" } }))
      .mockResolvedValueOnce(jsonResponse({ id: "file-1", name: "litednd-backup.json" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", {
      clientId: "",
      deviceId: "device",
      tombstones: {},
    }, [game]);

    expect(result.sessions.map(({ id }) => id)).toEqual(["one"]);
    expect(result.file.id).toBe("file-1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect((fetchMock.mock.calls[1] as [string, RequestInit])[1].method).toBe("POST");
  });

  it("retries once when another device wins the backup revision race", async () => {
    const localGame = session("local", "2026-12-17T10:00:00.000Z");
    const remoteGame = session("remote", "2026-12-17T10:30:00.000Z");
    const metadata = { files: [{ id: "file-1", name: "litednd-backup.json", headRevisionId: "revision-1" }] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(metadata))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(remoteGame)), { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ error: { message: "revision mismatch" } }, 412))
      .mockResolvedValueOnce(jsonResponse(metadata))
      .mockResolvedValueOnce(new Response(JSON.stringify(backup(remoteGame)), { status: 200 }))
      .mockResolvedValueOnce(new Response("", { status: 200, headers: { Location: "https://upload.example/session" } }))
      .mockResolvedValueOnce(jsonResponse({ id: "file-1", headRevisionId: "revision-2" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await synchronizeDrive("token", {
      clientId: "",
      deviceId: "device",
      tombstones: {},
    }, [localGame]);

    expect(result.sessions.map(({ id }) => id).sort()).toEqual(["local", "remote"]);
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect((fetchMock.mock.calls[5] as [string, RequestInit])[1].method).toBe("PATCH");
    expect(((fetchMock.mock.calls[5] as [string, RequestInit])[1].headers as Record<string, string>)["If-Match"]).toBe("revision-1");
  });
});
