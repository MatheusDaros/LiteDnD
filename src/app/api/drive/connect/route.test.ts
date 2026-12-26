import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectError, UserAuthorizationRequiredError, getTokenResponse, revokeToken, startAuthorization } from "@vercel/connect";
import { NextRequest } from "next/server";
import { DELETE, POST } from "./route";

vi.mock("@vercel/connect", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vercel/connect")>();
  return {
    ...actual,
    getTokenResponse: vi.fn(),
    startAuthorization: vi.fn(),
    revokeToken: vi.fn(),
  };
});

const tokenMock = vi.mocked(getTokenResponse);
const authorizationMock = vi.mocked(startAuthorization);
const revokeMock = vi.mocked(revokeToken);
const sessionKey = `${"a".repeat(64)}.${"b".repeat(64)}`;
const session = `litednd_drive_key=${sessionKey}`;
const subject = createHash("sha256").update(sessionKey).digest("hex");

let clients = 0;

function request(path = "http://localhost:3000/api/drive/connect?mode=authorize", cookie?: string): NextRequest {
  return new NextRequest(path, {
    method: "POST",
    headers: {
      "x-litednd-drive-api": "1",
      // each request is its own client, so the per-address limit does not carry across tests
      "x-real-ip": `test-${++clients}`,
      ...(cookie ? { cookie } : {}),
    },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("Drive Connect route", () => {
  it("rejects requests without the same-site API header before contacting Connect", async () => {
    const response = await POST(new NextRequest("http://localhost:3000/api/drive/connect", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(tokenMock).not.toHaveBeenCalled();
  });

  it("starts authorization with a pending browser cookie and exact Drive scope", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    authorizationMock.mockResolvedValue({ url: "https://connect.vercel.com/authorize/request" } as Awaited<ReturnType<typeof startAuthorization>>);

    const response = await POST(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "authorization_required",
      authorizationUrl: "https://connect.vercel.com/authorize/request",
    });
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("litednd_drive_pending=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=strict");
    expect(authorizationMock).toHaveBeenCalledOnce();
    const [, params, options] = authorizationMock.mock.calls[0];
    expect(params).toMatchObject({
      subject: { type: "user" },
      scopes: expect.arrayContaining(["https://www.googleapis.com/auth/drive.appdata"]),
    });
    expect(options).toMatchObject({ prompt: "consent", expiresInMs: 600_000 });
    const callbackUrl = new URL(options!.callbackUrl!);
    expect(callbackUrl.origin + callbackUrl.pathname).toBe("http://localhost:3000/drive/callback");
    expect(callbackUrl.searchParams.get("grant")).toBe((params.subject as { id: string }).id);
    expect(setCookie).not.toContain(callbackUrl.searchParams.get("key"));
  });

  it("returns the Connect token for the existing subject without reopening authorization", async () => {
    tokenMock.mockResolvedValue({
      token: "drive-token",
      expiresAt: 123456,
      connector: { id: "connector", uid: "google/litednd-google", type: "oauth" },
    });

    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=authorize", session));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "connected", accessToken: "drive-token", expiresAt: 123456 });
    expect(tokenMock).toHaveBeenCalledWith("google/litednd-google", expect.objectContaining({
      subject: { type: "user", id: subject },
    }), { forceRefresh: true });
    expect(authorizationMock).not.toHaveBeenCalled();
  });

  it("forces a fresh token lookup after the callback says authorization finished", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=poll&refresh=1", session));
    expect(response.status).toBe(200);
    expect(tokenMock).toHaveBeenCalledWith("google/litednd-google", expect.anything(), { forceRefresh: true });
  });

  it("uses the short-lived polling cache before authorization finishes", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=poll", session));
    expect(response.status).toBe(200);
    expect(tokenMock).toHaveBeenCalledWith("google/litednd-google", expect.anything(), undefined);
  });

  it("starts a new sign-in instead of sending a malformed session cookie to Connect", async () => {
    authorizationMock.mockResolvedValue({ url: "https://connect.vercel.com/authorize/request" } as Awaited<ReturnType<typeof startAuthorization>>);
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=authorize", "litednd_drive_key=not-a-key"));
    await expect(response.json()).resolves.toMatchObject({ status: "authorization_required" });
    expect(tokenMock).not.toHaveBeenCalled();
  });

  it("does not create another authorization request while the popup is being polled", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=poll", session));
    await expect(response.json()).resolves.toEqual({ status: "authorization_required" });
    expect(authorizationMock).not.toHaveBeenCalled();
  });

  it("distinguishes temporary Connect failures from missing authorization", async () => {
    tokenMock.mockRejectedValue(new ConnectError("rate limited", { status: 429 }));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=authorize", session));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: "Google authorization is temporarily unavailable." });
    expect(authorizationMock).not.toHaveBeenCalled();
  });

  it("revokes and clears the browser session on disconnect", async () => {
    revokeMock.mockResolvedValue(undefined);
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", session));
    expect(response.status).toBe(200);
    expect(revokeMock).toHaveBeenCalledWith("google/litednd-google", { subject: { type: "user", id: subject } });
    expect(response.headers.get("set-cookie")).toContain("litednd_drive_key=");
  });

  const legacyId = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const legacy = `litednd_drive_subject=${legacyId}`;

  it.each([
    ["only the pre-upgrade cookie", legacy, [legacyId]],
    ["both cookies", `${session}; ${legacy}`, [subject, legacyId]],
  ])("revokes every grant on disconnect with %s", async (_label, cookie, ids) => {
    revokeMock.mockRejectedValueOnce(new ConnectError("missing", { status: 404 })).mockResolvedValue(undefined);
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", cookie));
    expect(response.status).toBe(200);
    expect(revokeMock.mock.calls.map(([, params]) => (params.subject as { id: string }).id)).toEqual(ids);
    expect(response.headers.get("set-cookie")).toContain("litednd_drive_subject=;");
  });

  it("keeps the pre-upgrade cookie when its grant cannot be revoked", async () => {
    revokeMock.mockRejectedValue(new ConnectError("unavailable", { status: 503 }));
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", legacy));
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("clears a malformed disconnect cookie without sending it to Connect", async () => {
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", "litednd_drive_key=not-a-key"));
    expect(response.status).toBe(200);
    expect(revokeMock).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toContain("litednd_drive_key=");
  });

  it("treats an already missing grant as disconnected so retries are idempotent", async () => {
    revokeMock.mockRejectedValue(new ConnectError("missing", { status: 404 }));
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", session));
    expect(response.status).toBe(200);
  });

  it("keeps the session when revocation temporarily fails", async () => {
    revokeMock.mockRejectedValue(new ConnectError("unavailable", { status: 503 }));
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", session));
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
