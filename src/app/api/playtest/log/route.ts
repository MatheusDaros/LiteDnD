import { putObject } from "../../../../server/playtestStore";

export const runtime = "nodejs";

/** Who Vercel signed in, for telling playtests apart. Read without checking the signature, so never use it to grant access. */
function signedIn(request: Request): string | null {
  const token = /(?:^|;\s*)_vercel_jwt=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  // only the account: the other claims can hold a bypass secret
  try { return token ? String(JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub ?? "") || null : null; } catch { return null; }
}

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_PLAYTEST !== "1") return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const session = query.get("session") ?? "", batch = query.get("batch") ?? "";
  if (!/^[0-9A-Za-z-]{8,64}$/.test(session) || !/^\d{1,6}$/.test(batch)) return new Response(null, { status: 400 });
  const body = await request.arrayBuffer();
  if (!body.byteLength) return new Response(null, { status: 400 });
  if (Number(batch) === 1) await putObject(`sessions/${session}/visitor.json`, JSON.stringify({ signedIn: signedIn(request), at: new Date().toISOString() }));
  await putObject(`sessions/${session}/events/${batch.padStart(6, "0")}.jsonl.gz`, body, "application/gzip");
  return new Response(null, { status: 204 });
}
