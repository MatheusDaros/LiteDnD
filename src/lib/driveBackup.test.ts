import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { applyDriveBackup, createLocalBackup, mergeDriveBackups, parseDriveBackup, type DriveBackup } from "./driveBackup";
import type { KeyVault } from "./keyVault";
import { loadAudioAsset, loadSceneImage, loadSessions, saveAudioAsset, saveSceneImage, saveSessions } from "./storage";
import type { GameSession } from "./types";

function session(id: string, updatedAt: string): GameSession {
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

function vault(updatedAt: string): KeyVault {
  return {
    format: "litednd-key-vault",
    version: 1,
    kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations: 1, salt: "AA==" },
    cipher: { algorithm: "AES-GCM", iv: "AA==", data: "AA==" },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt,
  };
}

function backup(entries: DriveBackup["sessions"], tombstones: Record<string, string> = {}, keyVault?: KeyVault): DriveBackup {
  return {
    format: "litednd-drive-backup",
    version: 1,
    exportedAt: "2026-12-17T00:00:00.000Z",
    deviceId: "device",
    revision: 1,
    sessions: entries,
    tombstones,
    ...(keyVault ? { keyVault } : {}),
  };
}

function entry(game: GameSession, images: Record<string, string> = {}, audio: Record<string, string> = {}) {
  return { session: game, images, audio };
}

afterEach(() => vi.unstubAllGlobals());

describe("Google Drive backup merge", () => {
  it("keeps local-only and remote-only campaigns while choosing the newer copy", async () => {
    const localGame = session("shared", "2026-12-17T10:00:00.000Z");
    const remoteGame = { ...session("shared", "2026-12-17T11:00:00.000Z"), title: "Remote newer" };
    const localOnly = session("local", "2026-12-17T10:00:00.000Z");
    const remoteOnly = session("remote", "2026-12-17T10:30:00.000Z");
    const local = await createLocalBackup([localGame, localOnly], "local-device", {}, vault("2026-12-17T10:00:00.000Z"));
    const remote = backup([entry(remoteGame), entry(remoteOnly)], {}, vault("2026-12-17T11:00:00.000Z"));

    const merged = mergeDriveBackups(local, remote);
    expect(merged.sessions.find(({ session: game }) => game.id === "shared")?.session.title).toBe("Remote newer");
    expect(merged.sessions.map(({ session: game }) => game.id).sort()).toEqual(["local", "remote", "shared"]);
    expect(merged.keyVault?.updatedAt).toBe("2026-12-17T11:00:00.000Z");
    expect(merged.revision).toBe(2);
  });

  it("does not let a stale passkey-only edit roll back a newer key rotation", async () => {
    const staleVault: KeyVault = {
      ...vault("2026-12-17T10:00:00.000Z"),
      secretUpdatedAt: "2026-12-17T10:00:00.000Z",
      passkey: {
        credentialId: "credential-id",
        prfSalt: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        secretUpdatedAt: "2026-12-17T10:00:00.000Z",
        cipher: { algorithm: "AES-GCM", iv: "AA==", data: "AA==" },
        createdAt: "2026-12-17T12:00:00.000Z",
        updatedAt: "2026-12-17T12:00:00.000Z",
      },
      updatedAt: "2026-12-17T12:00:00.000Z",
    };
    const rotatedVault: KeyVault = {
      ...vault("2026-12-17T11:00:00.000Z"),
      secretUpdatedAt: "2026-12-17T11:00:00.000Z",
      cipher: { algorithm: "AES-GCM", iv: "AA==", data: "AQ==" },
    };
    const merged = mergeDriveBackups(backup([], {}, staleVault), backup([], {}, rotatedVault));
    expect(merged.keyVault?.cipher.data).toBe("AQ==");
    expect(merged.keyVault?.secretUpdatedAt).toBe("2026-12-17T11:00:00.000Z");
    expect(merged.keyVault?.passkey).toBeUndefined();
    expect(merged.keyVault?.passkeyRemovedAt).toBe("2026-12-17T12:00:00.000Z");
  });

  it("uses deletion tombstones unless the campaign was recreated later", async () => {
    const oldGame = session("deleted", "2026-12-17T10:00:00.000Z");
    const recreated = session("recreated", "2026-12-17T12:00:00.000Z");
    const local = backup([entry(oldGame), entry(recreated)]);
    const remote = backup([], {
      deleted: "2026-12-17T11:00:00.000Z",
      recreated: "2026-12-17T11:00:00.000Z",
    });
    const merged = mergeDriveBackups(local, remote);
    expect(merged.sessions.map(({ session: game }) => game.id)).toEqual(["recreated"]);
    expect(merged.tombstones.deleted).toBe("2026-12-17T11:00:00.000Z");
  });

  it("parses a valid backup and rejects malformed or duplicate data", async () => {
    const valid = backup([entry(session("one", "2026-12-17T10:00:00.000Z"))]);
    expect(parseDriveBackup(JSON.stringify(valid)).sessions).toHaveLength(1);
    expect(() => parseDriveBackup("not json")).toThrow("not valid JSON");
    const duplicate = backup([entry(session("one", "2026-12-17T10:00:00.000Z")), entry(session("one", "2026-12-17T11:00:00.000Z"))]);
    expect(() => parseDriveBackup(JSON.stringify(duplicate))).toThrow("damaged");
  });
});

describe("applying a Google Drive backup", () => {
  const items = new Map<string, string>();

  beforeEach(() => {
    items.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    vi.stubGlobal("indexedDB", undefined);
  });

  it("restores assets with stable IDs and removes assets for deleted campaigns", async () => {
    const removed = {
      ...session("removed", "2026-12-17T10:00:00.000Z"),
      activeMessages: [{ id: "m", role: "gm" as const, turnNumber: 1, rawText: "Old", prose: "Old", sceneImageId: "removed-image", createdAt: "2026-12-17T10:00:00.000Z" }],
    };
    saveSessions([removed]);
    await saveSceneImage("removed-image", "data:image/png;base64,AA==");
    await saveAudioAsset("removed-audio", "data:audio/mpeg;base64,AA==");
    removed.musicThemes = [{ id: "theme", mood: "calm", assetId: "removed-audio", prompt: "Theme", createdAt: "2026-12-17T10:00:00.000Z" }];
    saveSessions([removed]);

    const kept = {
      ...session("kept", "2026-12-17T11:00:00.000Z"),
      activeMessages: [{ id: "m", role: "gm" as const, turnNumber: 1, rawText: "New", prose: "New", sceneImageId: "kept-image", createdAt: "2026-12-17T11:00:00.000Z" }],
      musicThemes: [{ id: "theme", mood: "calm" as const, assetId: "kept-audio", prompt: "Theme", createdAt: "2026-12-17T11:00:00.000Z" }],
    };
    const cloud = backup([entry(kept,
      { "kept-image": "data:image/png;base64,AQ==" },
      { "kept-audio": "data:audio/mpeg;base64,AQ==" },
    )]);
    await applyDriveBackup(cloud, [removed]);

    expect(loadSessions().map(({ id }) => id)).toEqual(["kept"]);
    expect(await loadSceneImage("kept-image")).toBe("data:image/png;base64,AQ==");
    expect(await loadAudioAsset("kept-audio")).toBe("data:audio/mpeg;base64,AQ==");
    expect(await loadSceneImage("removed-image")).toBeNull();
    expect(await loadAudioAsset("removed-audio")).toBeNull();
  });

  it("rolls back overwritten assets when campaign storage cannot be saved", async () => {
    const game = {
      ...session("kept", "2026-12-17T11:00:00.000Z"),
      activeMessages: [{ id: "m", role: "gm" as const, turnNumber: 1, rawText: "New", prose: "New", sceneImageId: "shared-image", createdAt: "2026-12-17T11:00:00.000Z" }],
    };
    await saveSceneImage("shared-image", "data:image/png;base64,AA==");
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: () => { throw new Error("quota"); },
        removeItem: (key: string) => items.delete(key),
      },
    });
    const cloud = backup([entry(game, { "shared-image": "data:image/png;base64,AQ==" })]);
    await expect(applyDriveBackup(cloud, [])).rejects.toThrow("quota");
    expect(await loadSceneImage("shared-image")).toBe("data:image/png;base64,AA==");
  });
});
