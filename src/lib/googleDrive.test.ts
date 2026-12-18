import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadDriveBackup, findDriveBackup, uploadDriveBackup } from "./googleDrive";

afterEach(() => vi.unstubAllGlobals());

describe("Google Drive REST client", () => {
  it("finds the newest hidden app-data backup with the minimal scope query", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      files: [{ id: "file-1", name: "litednd-backup.json", modifiedTime: "2026-12-17T00:00:00.000Z" }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const file = await findDriveBackup("token");
    expect(file?.id).toBe("file-1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("spaces=appDataFolder");
    expect(url).toContain("headRevisionId");
    expect(decodeURIComponent(url.replaceAll("+", " "))).toContain("name = 'litednd-backup.json'");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token");
  });

  it("downloads backup media by file id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("backup", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(downloadDriveBackup("token", "file id")).resolves.toBe("backup");
    expect(fetchMock.mock.calls[0][0]).toBe("https://www.googleapis.com/drive/v3/files/file%20id?alt=media");
  });

  it("creates hidden app-data backups through a resumable upload", async () => {
    const responses = [
      new Response("", { status: 200, headers: { Location: "https://upload.example/session" } }),
      new Response(JSON.stringify({ id: "file-1", name: "litednd-backup.json" }), { status: 200 }),
    ];
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(responses.shift()));
    vi.stubGlobal("fetch", fetchMock);

    const uploaded = await uploadDriveBackup("token", null, { format: "fixture" });
    expect(uploaded.id).toBe("file-1");
    const [createUrl, createInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(createUrl).toContain("uploadType=resumable");
    expect(createInit.method).toBe("POST");
    expect(JSON.parse(createInit.body as string)).toMatchObject({ name: "litednd-backup.json", parents: ["appDataFolder"] });
    const [uploadUrl, uploadInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(uploadUrl).toBe("https://upload.example/session");
    expect(uploadInit.method).toBe("PUT");
  });

  it("updates an existing backup rather than creating duplicates", async () => {
    const responses = [
      new Response("", { status: 200, headers: { Location: "https://upload.example/session" } }),
      new Response(JSON.stringify({ id: "file-1" }), { status: 200 }),
    ];
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(responses.shift()));
    vi.stubGlobal("fetch", fetchMock);
    await uploadDriveBackup("token", "file-1", { format: "fixture" }, "revision-7");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/files/file-1?");
    expect(init.method).toBe("PATCH");
    expect(init.body).toBe("{}");
    expect((init.headers as Record<string, string>)["If-Match"]).toBe("revision-7");
    const [, uploadInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((uploadInit.headers as Record<string, string>)["If-Match"]).toBe("revision-7");
  });

  it("surfaces Google API error messages", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { message: "insufficient permissions" },
    }), { status: 403 })));
    await expect(findDriveBackup("token")).rejects.toThrow("insufficient permissions");
  });
});
