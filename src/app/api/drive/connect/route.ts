import { ConnectError, NoValidTokenError, UserAuthorizationRequiredError, getTokenResponse, revokeToken, startAuthorization, type ConnectTokenParams } from "@vercel/connect";
import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { createRateLimiter } from "../../../../lib/rateLimit";

const connector = process.env.VERCEL_CONNECT_GOOGLE_CONNECTOR ?? "google/litednd-google";
// The Connect subject is a hash of two secrets: one only ever held by the browser that started
// the sign-in, one only ever sent to the browser that finished it. A token needs both.
const sessionCookie = "litednd_drive_key";
const pendingCookie = "litednd_drive_pending";
// random subject IDs issued before sessions were bound to a browser; only ever revoked
const legacySubjectCookie = "litednd_drive_subject";
const authorizationMs = 10 * 60 * 1000;
const allowAuthorizationCall = createRateLimiter(6);
const allowTokenCall = createRateLimiter(30);
const apiHeader = "x-litednd-drive-api";
const scopes = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/drive.appdata",
];

export const runtime = "nodejs";

type TokenParams = ConnectTokenParams & {
  subject: { type: "user"; id: string };
};

function authorizedRequest(request: NextRequest): boolean {
  return request.headers.get(apiHeader) === "1";
}

const secretPattern = /^[0-9a-f]{64}$/;

function newSecret(): string {
  return randomBytes(32).toString("hex");
}

function subjectFor(sessionKey: string): string {
  return createHash("sha256").update(sessionKey).digest("hex");
}

function cookieParts(request: NextRequest, name: string): [string, string] | null {
  const [first, second, ...rest] = request.cookies.get(name)?.value.split(".") ?? [];
  return rest.length === 0 && secretPattern.test(first ?? "") && secretPattern.test(second ?? "") ? [first, second] : null;
}

function storedSessionKey(request: NextRequest): string | null {
  return cookieParts(request, sessionCookie)?.join(".") ?? null;
}

function legacySubject(request: NextRequest): string | null {
  const value = request.cookies.get(legacySubjectCookie)?.value;
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function clientAddress(request: NextRequest): string {
  return request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
}

function tooManyRequests(): NextResponse {
  return NextResponse.json(
    { status: "error", error: "Too many Google Drive requests. Wait a minute, then retry." },
    { status: 429, headers: { "Retry-After": "60" } },
  );
}

function tokenParams(subjectId: string): TokenParams {
  return {
    subject: { type: "user", id: subjectId },
    scopes,
  };
}

function setDriveCookie(response: NextResponse, name: string, value: string, maxAgeSeconds: number): NextResponse {
  response.cookies.set(name, value, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  });
  return response;
}

function withSessionCookie(response: NextResponse, sessionKey: string): NextResponse {
  return setDriveCookie(response, sessionCookie, sessionKey, 60 * 60 * 24 * 365);
}

function unexpectedConnectError(error: unknown): NextResponse {
  const status = error instanceof ConnectError && typeof error.status === "number" ? error.status : undefined;
  const temporary = status === undefined || status === 429 || status >= 500;
  return NextResponse.json({
    status: "error",
    error: temporary ? "Google authorization is temporarily unavailable." : "Google authorization is not configured for this deployment.",
  }, { status: temporary ? 503 : 502 });
}

function needsAuthorization(error: unknown): boolean {
  return error instanceof UserAuthorizationRequiredError || error instanceof NoValidTokenError;
}

async function confirmAuthorization(request: NextRequest): Promise<NextResponse> {
  const body: { key?: unknown; grant?: unknown } | null = await request.json().catch(() => null);
  const callbackKey = typeof body?.key === "string" && secretPattern.test(body.key) ? body.key : null;
  const subject = typeof body?.grant === "string" && secretPattern.test(body.grant) ? body.grant : null;
  if (!callbackKey || !subject) {
    return NextResponse.json({ status: "error", error: "This Google sign-in link is incomplete." }, { status: 400 });
  }

  if (cookieParts(request, sessionCookie)?.[1] === callbackKey) return NextResponse.json({ status: "confirmed" });

  const pending = cookieParts(request, pendingCookie);
  if (pending) {
    const sessionKey = `${pending[0]}.${callbackKey}`;
    if (subjectFor(sessionKey) === subject && pending[1] === subject) {
      const response = withSessionCookie(NextResponse.json({ status: "confirmed" }), sessionKey);
      response.cookies.delete(pendingCookie);
      return response;
    }
  }

  return NextResponse.json({
    status: "error",
    error: "This sign-in was started in a different browser, so nothing was connected here. If someone sent you the link, remove LiteDnD from your Google Account permissions.",
  }, { status: 403 });
}

export async function POST(request: NextRequest) {
  if (!authorizedRequest(request)) {
    return NextResponse.json({ status: "error", error: "Unauthorized request." }, { status: 401 });
  }

  const requestedMode = request.nextUrl.searchParams.get("mode");
  if (requestedMode === "confirm") return confirmAuthorization(request);
  const mode = requestedMode === "poll" ? "poll" : "authorize";
  const refresh = request.nextUrl.searchParams.get("refresh") === "1";
  const client = clientAddress(request);
  const sessionKey = storedSessionKey(request);

  if (sessionKey) {
    if (!allowTokenCall(client)) return tooManyRequests();
    try {
      const token = await getTokenResponse(connector, tokenParams(subjectFor(sessionKey)), mode === "authorize" || refresh ? { forceRefresh: true } : undefined);
      return withSessionCookie(NextResponse.json({
        status: "connected",
        accessToken: token.token,
        expiresAt: token.expiresAt,
      }), sessionKey);
    } catch (error) {
      if (!needsAuthorization(error)) return unexpectedConnectError(error);
    }
  }

  if (mode === "poll") return NextResponse.json({ status: "authorization_required" });
  if (!allowAuthorizationCall(client)) return tooManyRequests();

  const browserKey = newSecret();
  const callbackKey = newSecret();
  const subject = subjectFor(`${browserKey}.${callbackKey}`);
  const callbackUrl = new URL("/drive/callback", request.nextUrl.origin);
  callbackUrl.searchParams.set("key", callbackKey);
  callbackUrl.searchParams.set("grant", subject);

  try {
    const authorization = await startAuthorization(connector, tokenParams(subject), {
      callbackUrl: callbackUrl.toString(),
      prompt: "consent",
      expiresInMs: authorizationMs,
    });
    const response = setDriveCookie(NextResponse.json({
      status: "authorization_required",
      authorizationUrl: authorization.url,
    }), pendingCookie, `${browserKey}.${subject}`, authorizationMs / 1000);
    // a session that needs a new sign-in would otherwise be looked up again by every popup poll
    if (sessionKey) response.cookies.delete(sessionCookie);
    return response;
  } catch (error) {
    return unexpectedConnectError(error);
  }
}

export async function DELETE(request: NextRequest) {
  if (!authorizedRequest(request)) {
    return NextResponse.json({ status: "error", error: "Unauthorized request." }, { status: 401 });
  }

  const sessionKey = storedSessionKey(request);
  const subjects = [sessionKey && subjectFor(sessionKey), legacySubject(request)].filter((id): id is string => Boolean(id));
  const client = clientAddress(request);
  // one slot per upstream revocation
  if (!subjects.every(() => allowAuthorizationCall(client))) return tooManyRequests();
  for (const id of subjects) {
    try {
      await revokeToken(connector, { subject: { type: "user", id } });
    } catch (error) {
      const alreadyDisconnected = error instanceof ConnectError && error.status === 404;
      if (!alreadyDisconnected) return unexpectedConnectError(error);
    }
  }

  const response = NextResponse.json({ status: "disconnected" });
  response.cookies.delete(sessionCookie);
  response.cookies.delete(pendingCookie);
  response.cookies.delete(legacySubjectCookie);
  return response;
}
