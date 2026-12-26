import { createSign } from "node:crypto";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

let cached: { token: string; expires: number } | undefined;
let minting: Promise<string> | undefined;

function serviceAccount(): ServiceAccount {
  const raw = process.env.PLAYTEST_GOOGLE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("PLAYTEST_GOOGLE_SERVICE_ACCOUNT is not set.");
  return JSON.parse(raw) as ServiceAccount;
}

export function googleProject(): string {
  return serviceAccount().project_id;
}

async function mint(): Promise<string> {
  const { client_email, private_key } = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/cloud-platform",
  })}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(private_key, "base64url")}`,
    }),
  });
  if (!response.ok) throw new Error(`Google sign-in failed (${response.status}).`);
  const { access_token, expires_in } = await response.json() as { access_token: string; expires_in: number };
  cached = { token: access_token, expires: Date.now() + (expires_in - 300) * 1000 };
  return access_token;
}

export async function googleToken(): Promise<string> {
  if (cached && Date.now() < cached.expires) return cached.token;
  return minting ??= mint().finally(() => { minting = undefined; });
}
