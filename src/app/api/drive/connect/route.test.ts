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

function request(path = "http://localhost:3000/api/drive/connect?mode=authorize", cookie?: string): NextRequest {
  return new NextRequest(path, {
    method: "POST",
    headers: {
      "x-litednd-drive-api": "1",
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

  it("starts authorization with a persistent browser subject and exact Drive scope", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    authorizationMock.mockResolvedValue({ url: "https://connect.vercel.com/authorize/request" } as Awaited<ReturnType<typeof startAuthorization>>);

    const response = await POST(request());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "authorization_required",
      authorizationUrl: "https://connect.vercel.com/authorize/request",
    });
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("litednd_drive_subject=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=strict");
    expect(authorizationMock).toHaveBeenCalledOnce();
    const [, params, options] = authorizationMock.mock.calls[0];
    expect(params).toMatchObject({
      subject: { type: "user" },
      scopes: expect.arrayContaining(["https://www.googleapis.com/auth/drive.appdata"]),
    });
    expect(options?.callbackUrl).toBe("http://localhost:3000/drive/callback");
  });

  it("returns the Connect token for the existing subject without reopening authorization", async () => {
    tokenMock.mockResolvedValue({
      token: "drive-token",
      expiresAt: 123456,
      connector: { id: "connector", uid: "google/litednd-google", type: "oauth" },
    });

    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=authorize", "litednd_drive_subject=123e4567-e89b-42d3-a456-426614174000"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ status: "connected", accessToken: "drive-token", expiresAt: 123456 });
    expect(tokenMock).toHaveBeenCalledWith("google/litednd-google", expect.objectContaining({
      subject: { type: "user", id: "123e4567-e89b-42d3-a456-426614174000" },
    }), { forceRefresh: true });
    expect(authorizationMock).not.toHaveBeenCalled();
  });

  it("forces a fresh token lookup after the callback says authorization finished", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=poll&refresh=1"));
    expect(response.status).toBe(200);
    expect(tokenMock).toHaveBeenCalledWith("google/litednd-google", expect.anything(), { forceRefresh: true });
  });

  it("uses the short-lived polling cache before authorization finishes", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=poll"));
    expect(response.status).toBe(200);
    expect(tokenMock).toHaveBeenCalledWith("google/litednd-google", expect.anything(), undefined);
  });

  it("replaces a malformed subject cookie instead of sending attacker-shaped input to Connect", async () => {
    tokenMock.mockResolvedValue({
      token: "drive-token",
      expiresAt: 123456,
      connector: { id: "connector", uid: "google/litednd-google", type: "oauth" },
    });
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=authorize", "litednd_drive_subject=not-a-uuid"));
    expect(response.status).toBe(200);
    const subject = tokenMock.mock.calls[0]?.[1].subject;
    expect(subject).toMatchObject({ type: "user" });
    const subjectId = "id" in subject ? subject.id : "";
    expect(subjectId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(subjectId).not.toBe("not-a-uuid");
  });

  it("does not create another authorization request while the popup is being polled", async () => {
    tokenMock.mockRejectedValue(new UserAuthorizationRequiredError("authorization required"));
    const response = await POST(request("http://localhost:3000/api/drive/connect?mode=poll", "litednd_drive_subject=123e4567-e89b-42d3-a456-426614174000"));
    await expect(response.json()).resolves.toEqual({ status: "authorization_required" });
    expect(authorizationMock).not.toHaveBeenCalled();
  });

  it("distinguishes temporary Connect failures from missing authorization", async () => {
    tokenMock.mockRejectedValue(new ConnectError("rate limited", { status: 429 }));
    const response = await POST(request());
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: "Google authorization is temporarily unavailable." });
    expect(authorizationMock).not.toHaveBeenCalled();
  });

  it("revokes and clears the browser subject on disconnect", async () => {
    revokeMock.mockResolvedValue(undefined);
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", "litednd_drive_subject=123e4567-e89b-42d3-a456-426614174000"));
    expect(response.status).toBe(200);
    expect(revokeMock).toHaveBeenCalledWith("google/litednd-google", { subject: { type: "user", id: "123e4567-e89b-42d3-a456-426614174000" } });
    expect(response.headers.get("set-cookie")).toContain("litednd_drive_subject=");
  });

  it("clears a malformed disconnect cookie without sending it to Connect", async () => {
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", "litednd_drive_subject=not-a-uuid"));
    expect(response.status).toBe(200);
    expect(revokeMock).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toContain("litednd_drive_subject=");
  });

  it("treats an already missing grant as disconnected so retries are idempotent", async () => {
    revokeMock.mockRejectedValue(new ConnectError("missing", { status: 404 }));
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", "litednd_drive_subject=123e4567-e89b-42d3-a456-426614174000"));
    expect(response.status).toBe(200);
  });

  it("keeps the subject when revocation temporarily fails", async () => {
    revokeMock.mockRejectedValue(new ConnectError("unavailable", { status: 503 }));
    const response = await DELETE(request("http://localhost:3000/api/drive/connect", "litednd_drive_subject=123e4567-e89b-42d3-a456-426614174000"));
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
