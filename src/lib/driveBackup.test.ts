import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { applyDriveBackup, createLocalBackup, mergeDriveBackups, mergeRemoteDriveBackups, offeredApiKey, parseDriveBackup, parseDriveBackupDetails, type DriveBackup } from "./driveBackup";
import { loadAudioAsset, loadSceneImage, loadSessions, saveAudioAsset, saveSceneImage, saveSessions } from "./storage";
import { createEmptyCampaignLedger, type GameSession } from "./types";

function session(id: string, updatedAt: string): GameSession {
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

function syncedKey(value: string | null, updatedAt: string) {
  return { value, updatedAt };
}

function backup(
  entries: DriveBackup["sessions"],
  tombstones: Record<string, string> = {},
  syncedApiKey?: DriveBackup["syncedApiKey"],
): DriveBackup {
  return {
    format: "litednd-drive-backup",
    version: 1,
    exportedAt: "2026-12-17T00:00:00.000Z",
    deviceId: "device",
    revision: 1,
    sessions: entries,
    tombstones,
    ...(syncedApiKey ? { syncedApiKey } : {}),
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
    const local = await createLocalBackup([localGame, localOnly], "local-device", {}, syncedKey("local-key", "2026-12-17T10:00:00.000Z"));
    const remote = backup([entry(remoteGame), entry(remoteOnly)], {}, syncedKey("remote-key", "2026-12-17T11:00:00.000Z"));

    const merged = mergeDriveBackups(local, remote);
    expect(merged.sessions.find(({ session: game }) => game.id === "shared")?.session.title).toBe("Remote newer");
    expect(merged.sessions.map(({ session: game }) => game.id).sort()).toEqual(["local", "remote", "shared"]);
    expect(merged.syncedApiKey).toEqual(syncedKey("local-key", "2026-12-17T10:00:00.000Z"));
    expect(merged.revision).toBe(2);
  });

  it("offers the newest Drive key write, including removal, only when it is newer than the local one", () => {
    const older = backup([], {}, syncedKey("old-key", "2026-12-17T10:00:00.000Z"));
    const newer = backup([], {}, syncedKey("new-key", "2026-12-17T11:00:00.000Z"));
    expect(offeredApiKey([older, newer], undefined)?.value).toBe("new-key");
    expect(offeredApiKey([newer, older], undefined)?.value).toBe("new-key");
    expect(offeredApiKey([older], syncedKey("local-key", "2026-12-17T10:30:00.000Z"))).toBeUndefined();

    const removed = backup([], {}, syncedKey(null, "2026-12-17T12:00:00.000Z"));
    expect(offeredApiKey([newer, removed], syncedKey("local-key", "2026-12-17T10:30:00.000Z"))?.value).toBeNull();
    expect(offeredApiKey([removed], undefined)).toBeUndefined();
  });

  it("ignores future-dated Drive keys", () => {
    const real = backup([], {}, syncedKey("real-key", "2026-12-17T11:00:00.000Z"));
    const future = backup([], {}, syncedKey("future-key", "2099-01-01T00:00:00.000Z"));
    expect(offeredApiKey([real, future], undefined)?.value).toBe("real-key");
  });

  it("never takes a key from another backup", () => {
    const local = backup([]);
    const remote = backup([], {}, syncedKey("remote-key", "2026-12-17T11:00:00.000Z"));

    expect(mergeDriveBackups(local, remote).syncedApiKey).toBeUndefined();
    expect(mergeRemoteDriveBackups([remote, local])?.syncedApiKey).toBeUndefined();
    expect(mergeRemoteDriveBackups([remote])?.syncedApiKey).toBeUndefined();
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
    const valid = backup(
      [entry(session("one", "2026-12-17T10:00:00.000Z"))],
      {},
      syncedKey("synced-key", "2026-12-17T10:30:00.000Z"),
    );
    const parsed = parseDriveBackup(JSON.stringify(valid));
    expect(parsed.sessions).toHaveLength(1);
    expect(parsed.syncedApiKey?.value).toBe("synced-key");
    expect(() => parseDriveBackup("not json")).toThrow("not valid JSON");
    const duplicate = backup([entry(session("one", "2026-12-17T10:00:00.000Z")), entry(session("one", "2026-12-17T11:00:00.000Z"))]);
    expect(() => parseDriveBackup(JSON.stringify(duplicate))).toThrow("damaged");
    expect(() => parseDriveBackup(JSON.stringify({
      ...valid,
      syncedApiKey: { value: "whitespace key", updatedAt: "2026-12-17T10:30:00.000Z" },
    }))).toThrow("damaged");
    expect(() => parseDriveBackup(JSON.stringify({
      ...valid,
      syncedApiKey: { value: "synced-key", updatedAt: "not-a-date" },
    }))).toThrow("damaged");
    expect(parseDriveBackup(JSON.stringify({ ...valid, apiKeySyncConsent: { enabled: true } }))).not.toHaveProperty("apiKeySyncConsent");
  });

  it("accepts and preserves legacy encrypted key vault fields for migration", () => {
    const valid = backup([], {}, syncedKey("synced-key", "2026-12-17T10:30:00.000Z"));
    const keyVault = { format: "litednd-key-vault", version: 1, updatedAt: "2026-12-17T10:00:00.000Z" };
    const legacy = { ...valid, keyVault };
    const parsed = parseDriveBackupDetails(JSON.stringify(legacy));
    expect(parsed.backup.syncedApiKey?.value).toBe("synced-key");
    expect(parsed.hasLegacyKeyVault).toBe(true);
    expect(parsed.backup.keyVault).toEqual(keyVault);
  });

  it("carries the newest legacy vault until plaintext key state exists", () => {
    const olderVault = { format: "litednd-key-vault", version: 1, updatedAt: "2026-12-17T10:00:00.000Z" };
    const newerVault = { format: "litednd-key-vault", version: 1, updatedAt: "2026-12-17T11:00:00.000Z" };
    const older = { ...backup([]), keyVault: olderVault };
    const newer = { ...backup([]), keyVault: newerVault };

    expect(mergeDriveBackups(older, newer).keyVault).toEqual(newerVault);
    expect(mergeDriveBackups(newer, older).keyVault).toEqual(newerVault);

    const olderSecretWithNewerPasskeyEdit = {
      format: "litednd-key-vault",
      version: 1,
      secretUpdatedAt: "2026-12-17T10:00:00.000Z",
      updatedAt: "2026-12-17T12:00:00.000Z",
    };
    const newerSecret = {
      format: "litednd-key-vault",
      version: 1,
      secretUpdatedAt: "2026-12-17T11:00:00.000Z",
      updatedAt: "2026-12-17T11:00:00.000Z",
    };
    const olderSecretBackup = { ...backup([]), keyVault: olderSecretWithNewerPasskeyEdit };
    const newerSecretBackup = { ...backup([]), keyVault: newerSecret };
    expect(mergeDriveBackups(olderSecretBackup, newerSecretBackup).keyVault).toEqual(newerSecret);
    expect(mergeDriveBackups(newerSecretBackup, olderSecretBackup).keyVault).toEqual(newerSecret);

    const withPlaintextKey = mergeDriveBackups(
      backup([], {}, syncedKey("synced-key", "2026-12-17T12:00:00.000Z")),
      newer,
    );
    expect(withPlaintextKey.syncedApiKey?.value).toBe("synced-key");
    expect(withPlaintextKey.keyVault).toBeUndefined();
  });
});

describe("applying a Google Drive backup", () => {
  const items = new Map<string, string>();
  let indexedDbBacking: IDBFactory;

  beforeEach(() => {
    items.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => items.set(key, value),
        removeItem: (key: string) => items.delete(key),
      },
    });
    indexedDbBacking = new IDBFactory();
    vi.stubGlobal("indexedDB", indexedDbBacking);
  });

  it("builds Drive bundles without JSON serialization and batches local asset reads and remote apply", async () => {
    const game = {
      ...session("batched", "2026-12-17T11:00:00.000Z"),
      recentSceneImageIds: ["local-image", "remote-image", "another-image"],
      musicThemes: ["local-audio", "remote-audio", "another-audio"].map((assetId) => ({
        id: assetId, mood: "calm" as const, assetId, prompt: "Theme", createdAt: "2026-12-17T11:00:00.000Z",
      })),
    };
    const image = "data:image/png;base64,AA==";
    const audio = "data:audio/mpeg;base64,AA==";
    await saveSceneImage("local-image", image);
    await saveAudioAsset("local-audio", audio);
    const open = vi.spyOn(indexedDB, "open");
    const opens = (db: string) => open.mock.calls.filter(([name]) => name === db).length;
    const stringify = vi.spyOn(JSON, "stringify");
    const parse = vi.spyOn(JSON, "parse");
    const local = await createLocalBackup([game], "device", {}).finally(() => {
      const calls = [stringify.mock.calls.length, parse.mock.calls.length];
      stringify.mockRestore();
      parse.mockRestore();
      expect(calls).toEqual([0, 0]);
    });
    expect(local.sessions[0]).toMatchObject({ images: { "local-image": image }, audio: { "local-audio": audio } });
    expect([opens("litednd-images"), opens("litednd-audio")]).toEqual([1, 1]);
    open.mockClear();

    const cloud = backup([entry(game,
      { "local-image": image, "remote-image": image, "another-image": image },
      { "local-audio": audio, "remote-audio": audio, "another-audio": audio },
    )]);
    await applyDriveBackup(cloud, [game], local);
    expect([opens("litednd-images"), opens("litednd-audio")]).toEqual([2, 2]);
    expect(await loadSceneImage("another-image")).toBe(image);
    expect(await loadAudioAsset("another-audio")).toBe(audio);

    const reconciled = await createLocalBackup([game], "device", {});
    open.mockClear();
    await applyDriveBackup(cloud, [game], reconciled);
    expect([opens("litednd-images"), opens("litednd-audio")]).toEqual([0, 0]);
  });

  it("restores assets with stable IDs and removes assets for deleted campaigns", async () => {
    const removed = {
      ...session("removed", "2026-12-17T10:00:00.000Z"),
      activeMessages: [{ id: "m", role: "gm" as const, turnNumber: 1, rawText: "Old", prose: "Old", sceneImageId: "removed-image", createdAt: "2026-12-17T10:00:00.000Z" }],
    };
    await saveSessions([removed]);
    await saveSceneImage("removed-image", "data:image/png;base64,AA==");
    await saveAudioAsset("removed-audio", "data:audio/mpeg;base64,AA==");
    removed.musicThemes = [{ id: "theme", mood: "calm", assetId: "removed-audio", prompt: "Theme", createdAt: "2026-12-17T10:00:00.000Z" }];
    await saveSessions([removed]);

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

    expect((await loadSessions()).map(({ id }) => id)).toEqual(["kept"]);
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
    vi.stubGlobal("indexedDB", {
      open(name: string, version?: number) {
        if (name !== "litednd-campaigns") return indexedDbBacking.open(name, version);
        const request = {
          error: new Error("campaign storage denied"),
          onerror: undefined as undefined | (() => void),
          onsuccess: undefined as undefined | (() => void),
          onupgradeneeded: undefined as undefined | (() => void),
        };
        queueMicrotask(() => request.onerror?.());
        return request;
      },
    });
    const cloud = { ...backup([entry(game, { "shared-image": "data:image/png;base64,AQ==" }, {
      "new-audio": "data:audio/mpeg;base64,AQ==",
    })]), narratorPortraits: { "narrator-chronicler": "data:image/png;base64,AQ==" } };
    await expect(applyDriveBackup(cloud, [])).rejects.toThrow("campaign storage denied");
    expect(await loadSceneImage("shared-image")).toBe("data:image/png;base64,AA==");
    expect(await loadSceneImage("narrator-portrait-narrator-chronicler")).toBeNull();
    expect(await loadAudioAsset("new-audio")).toBeNull();
  });
});
