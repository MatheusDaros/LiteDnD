import { ConnectError, NoValidTokenError, UserAuthorizationRequiredError, getTokenResponse, revokeToken, startAuthorization, type ConnectTokenParams } from "@vercel/connect";
import { NextRequest, NextResponse } from "next/server";

const connector = process.env.VERCEL_CONNECT_GOOGLE_CONNECTOR ?? "google/litednd-google";
const subjectCookie = "litednd_drive_subject";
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

function storedSubjectId(request: NextRequest): string | null {
  const value = request.cookies.get(subjectCookie)?.value;
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function tokenParams(subjectId: string): TokenParams {
  return {
    subject: { type: "user", id: subjectId },
    scopes,
  };
}

function withSubjectCookie(response: NextResponse, subjectId: string): NextResponse {
  response.cookies.set(subjectCookie, subjectId, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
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

export async function POST(request: NextRequest) {
  if (!authorizedRequest(request)) {
    return NextResponse.json({ status: "error", error: "Unauthorized request." }, { status: 401 });
  }

  const mode = request.nextUrl.searchParams.get("mode") === "poll" ? "poll" : "authorize";
  const refresh = request.nextUrl.searchParams.get("refresh") === "1";
  const subjectId = storedSubjectId(request) ?? crypto.randomUUID();
  const params = tokenParams(subjectId);

  try {
    const token = await getTokenResponse(connector, params, mode === "authorize" || refresh ? { forceRefresh: true } : undefined);
    return withSubjectCookie(NextResponse.json({
      status: "connected",
      accessToken: token.token,
      expiresAt: token.expiresAt,
    }), subjectId);
  } catch (error) {
    if (!needsAuthorization(error)) return unexpectedConnectError(error);
  }

  if (mode === "poll") {
    return withSubjectCookie(NextResponse.json({ status: "authorization_required" }), subjectId);
  }

  try {
    const authorization = await startAuthorization(connector, params, {
      callbackUrl: new URL("/drive/callback", request.nextUrl.origin).toString(),
    });
    return withSubjectCookie(NextResponse.json({
      status: "authorization_required",
      authorizationUrl: authorization.url,
    }), subjectId);
  } catch (error) {
    return unexpectedConnectError(error);
  }
}

export async function DELETE(request: NextRequest) {
  if (!authorizedRequest(request)) {
    return NextResponse.json({ status: "error", error: "Unauthorized request." }, { status: 401 });
  }

  const subjectId = storedSubjectId(request);
  if (subjectId) {
    try {
      await revokeToken(connector, { subject: { type: "user", id: subjectId } });
    } catch (error) {
      const alreadyDisconnected = error instanceof ConnectError && error.status === 404;
      if (!alreadyDisconnected) return unexpectedConnectError(error);
    }
  }

  const response = NextResponse.json({ status: "disconnected" });
  response.cookies.delete(subjectCookie);
  return response;
}
