import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserAuthorizationRequiredError, getTokenResponse, revokeToken, startAuthorization } from "@vercel/connect";
import { NextRequest, type NextResponse } from "next/server";
import { DELETE, POST } from "./route";

vi.mock("@vercel/connect", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vercel/connect")>();
  return { ...actual, getTokenResponse: vi.fn(), startAuthorization: vi.fn(), revokeToken: vi.fn() };
});

// a stand-in for hosted Connect: whoever approves a link, the grant lands on the subject that requested it
const pending = new Map<string, { subject: string; callbackUrl: string }>();
const grants = new Map<string, string>();
const connectCalls = () => vi.mocked(getTokenResponse).mock.calls.length +
  vi.mocked(startAuthorization).mock.calls.length + vi.mocked(revokeToken).mock.calls.length;

function approve(authorizationUrl: string, googleAccount: string): string {
  const { subject, callbackUrl } = pending.get(authorizationUrl)!;
  grants.set(subject, `${googleAccount}-token`);
  return callbackUrl;
}

let nextIp = 0;

class Browser {
  readonly cookies = new Map<string, string>();
  constructor(readonly ip = `203.0.113.${++nextIp}`) {}

  async send(query: string, method = "POST", body?: unknown) {
    const request = new NextRequest(`http://localhost:3000/api/drive/connect${query}`, {
      method,
      headers: {
        "x-litednd-drive-api": "1",
        "x-real-ip": this.ip,
        cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const response: NextResponse = method === "DELETE" ? await DELETE(request) : await POST(request);
    for (const cookie of response.cookies.getAll()) {
      if (cookie.value) this.cookies.set(cookie.name, cookie.value);
      else this.cookies.delete(cookie.name);
    }
    return { http: response.status, ...(await response.json()) as { status?: string; authorizationUrl?: string; accessToken?: string } };
  }

  authorize = () => this.send("?mode=authorize");
  poll = () => this.send("?mode=poll&refresh=1");
  visitCallback = (callbackUrl: string) =>
    this.send("?mode=confirm", "POST", Object.fromEntries(new URL(callbackUrl).searchParams));
}

beforeEach(() => {
  vi.resetAllMocks();
  pending.clear();
  grants.clear();
  vi.mocked(startAuthorization).mockImplementation(async (_connector, params, options) => {
    const url = `https://connect.vercel.com/authorize/${pending.size}`;
    pending.set(url, { subject: (params.subject as { id: string }).id, callbackUrl: options!.callbackUrl! });
    return { url, request: "request", verifier: "verifier" };
  });
  vi.mocked(getTokenResponse).mockImplementation(async (_connector, params) => {
    const token = grants.get((params.subject as { id: string }).id);
    if (!token) throw new UserAuthorizationRequiredError("authorization required");
    return { token, expiresAt: Date.now() + 60_000 } as Awaited<ReturnType<typeof getTokenResponse>>;
  });
  vi.mocked(revokeToken).mockImplementation(async (_connector, params) => {
    grants.delete((params.subject as { id: string }).id);
  });
});

describe("Drive authorization is bound to the initiating browser", () => {
  it("releases the token to the browser that started and finished the sign-in", async () => {
    const alice = new Browser();
    const { authorizationUrl } = await alice.authorize();
    expect(await alice.poll()).toMatchObject({ status: "authorization_required" });
    const callbackUrl = approve(authorizationUrl!, "alice");
    expect(await alice.visitCallback(callbackUrl)).toMatchObject({ status: "confirmed" });
    expect(await alice.visitCallback(callbackUrl)).toMatchObject({ status: "confirmed" });
    expect(await alice.poll()).toMatchObject({ status: "connected", accessToken: "alice-token" });
    expect(await alice.authorize()).toMatchObject({ status: "connected", accessToken: "alice-token" });
    expect(await alice.send("", "DELETE")).toMatchObject({ status: "disconnected" });
    expect(grants.size).toBe(0);
    expect(alice.cookies.size).toBe(0);
  });

  it("never gives the sender of a forwarded link the approver's token", async () => {
    const mallory = new Browser();
    const alice = new Browser();
    const { authorizationUrl } = await mallory.authorize();
    const callbackUrl = approve(authorizationUrl!, "alice");

    // before Alice's browser has reported back
    expect((await mallory.poll()).accessToken).toBeUndefined();
    expect((await mallory.authorize()).accessToken).toBeUndefined();

    expect(await alice.visitCallback(callbackUrl)).toMatchObject({ http: 403 });
    expect((await mallory.poll()).accessToken).toBeUndefined();
    expect((await mallory.authorize()).accessToken).toBeUndefined();
    expect((await alice.poll()).accessToken).toBeUndefined();
  });

  it("does not let another browser holding the callback address revoke the player's grant", async () => {
    const alice = new Browser();
    const { authorizationUrl } = await alice.authorize();
    const callbackUrl = approve(authorizationUrl!, "alice");

    expect(await new Browser().visitCallback(callbackUrl)).toMatchObject({ http: 403 });
    expect(revokeToken).not.toHaveBeenCalled();
    await alice.visitCallback(callbackUrl);
    expect(await alice.poll()).toMatchObject({ status: "connected", accessToken: "alice-token" });
  });

  it("cannot be confirmed or replayed from what the initiating client holds", async () => {
    const mallory = new Browser();
    const { authorizationUrl } = await mallory.authorize();
    approve(authorizationUrl!, "alice");
    const held = [...mallory.cookies.values()].flatMap((value) => [value, ...value.split(".")]);

    for (const guess of held) {
      for (const grant of held) {
        expect((await new Browser().send("?mode=confirm", "POST", { key: guess, grant })).http).not.toBe(200);
      }
      mallory.cookies.delete("litednd_drive_key");
      const forged = new Browser();
      forged.cookies.set("litednd_drive_key", guess);
      forged.cookies.set("litednd_drive_subject", guess);
      expect((await forged.poll()).accessToken).toBeUndefined();
    }
  });

  it("does not let the callback address alone act as a credential", async () => {
    const alice = new Browser();
    const { authorizationUrl } = await alice.authorize();
    const callbackUrl = approve(authorizationUrl!, "alice");
    await alice.visitCallback(callbackUrl);
    const key = new URL(callbackUrl).searchParams.get("key");
    const logReader = new Browser();
    for (const value of [key!, `${key}.${key}`]) {
      logReader.cookies.set("litednd_drive_key", value);
      expect((await logReader.poll()).accessToken).toBeUndefined();
    }
  });
});

describe("Drive Connect route abuse control", () => {
  it("stops an anonymous loop before it reaches Connect", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 50; attempt += 1) statuses.push((await new Browser("198.51.100.1").authorize()).http);
    expect(statuses.at(-1)).toBe(429);
    expect(connectCalls()).toBeLessThanOrEqual(10);
    expect((await new Browser().authorize()).http).toBe(200);
  });

  it("does not contact Connect for polls from browsers that never signed in", async () => {
    const browser = new Browser();
    for (let attempt = 0; attempt < 50; attempt += 1) await browser.poll();
    expect(connectCalls()).toBe(0);
  });

  it("does not spend the token quota on a stale session while the player signs in again", async () => {
    const alice = new Browser();
    const first = await alice.authorize();
    await alice.visitCallback(approve(first.authorizationUrl!, "alice"));
    grants.clear();

    const { authorizationUrl } = await alice.authorize();
    vi.mocked(getTokenResponse).mockClear();
    for (let attempt = 0; attempt < 100; attempt += 1) expect((await alice.poll()).http).toBe(200);
    expect(getTokenResponse).not.toHaveBeenCalled();

    await alice.visitCallback(approve(authorizationUrl!, "alice"));
    expect(await alice.poll()).toMatchObject({ status: "connected", accessToken: "alice-token" });
  });

  it("keeps the session when a new sign-in cannot be started", async () => {
    const alice = new Browser();
    const first = await alice.authorize();
    await alice.visitCallback(approve(first.authorizationUrl!, "alice"));
    grants.clear();
    const session = alice.cookies.get("litednd_drive_key");

    vi.mocked(startAuthorization).mockRejectedValueOnce(new Error("unavailable"));
    expect((await alice.authorize()).http).toBe(503);
    expect(alice.cookies.get("litednd_drive_key")).toBe(session);
  });

  it("charges one authorization slot for every grant a disconnect revokes", async () => {
    const attacker = new Browser();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 10; attempt += 1) {
      attacker.cookies.set("litednd_drive_key", `${"a".repeat(64)}.${"b".repeat(64)}`);
      attacker.cookies.set("litednd_drive_subject", "0f8fad5b-d9cb-469f-a165-70867728950e");
      statuses.push((await attacker.send("", "DELETE")).http);
    }
    expect(revokeToken).toHaveBeenCalledTimes(6);
    expect(statuses).toEqual([200, 200, 200, 429, 429, 429, 429, 429, 429, 429]);
  });

  it.each([
    ["forged session polls", (browser: Browser) => browser.poll()],
    ["forged disconnects", (browser: Browser) => browser.send("", "DELETE")],
    ["forged confirmations", (browser: Browser) => browser.send("?mode=confirm", "POST", { key: "b".repeat(64), grant: "c".repeat(64) })],
  ])("limits %s", async (_label, send) => {
    const attacker = new Browser();
    for (let attempt = 0; attempt < 100; attempt += 1) {
      attacker.cookies.set("litednd_drive_key", `${"a".repeat(64)}.${attempt.toString(16).padStart(64, "0")}`);
      await send(attacker);
    }
    expect(connectCalls()).toBeLessThanOrEqual(30);
  });
});
