import { putObject } from "../../../../server/playtestStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (process.env.NEXT_PUBLIC_PLAYTEST !== "1") return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const session = query.get("session") ?? "", batch = query.get("batch") ?? "";
  if (!/^[0-9A-Za-z-]{8,64}$/.test(session) || !/^\d{1,6}$/.test(batch)) return new Response(null, { status: 400 });
  const body = await request.arrayBuffer();
  if (!body.byteLength) return new Response(null, { status: 400 });
  await putObject(`sessions/${session}/events/${batch.padStart(6, "0")}.jsonl.gz`, body, "application/gzip");
  return new Response(null, { status: 204 });
}
