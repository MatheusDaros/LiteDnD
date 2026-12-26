import { after } from "next/server";
import { googleProject, googleToken } from "../../../../../server/google";
import { replyCostUsd, vertexTarget } from "../../../../../server/playtestAi";
import { recordAiCall, spentTodayUsd } from "../../../../../server/playtestLog";

export const runtime = "nodejs";
// making music and the Interactions API can take minutes
export const maxDuration = 800;

const refuse = (status: number, message: string) => Response.json({ error: { code: status, message } }, { status });
const sessionPattern = /^[0-9A-Za-z-]{8,64}$/;

export async function POST(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  if (process.env.NEXT_PUBLIC_PLAYTEST !== "1") return refuse(404, "Not found.");
  const playSession = request.headers.get("x-play-session") ?? "";
  if (!sessionPattern.test(playSession)) return refuse(400, "Missing play session.");
  const prompt = await request.text();
  let body: unknown;
  try { body = JSON.parse(prompt); } catch { return refuse(400, "The request is not JSON."); }
  const target = vertexTarget((await params).path, body, googleProject(), new URL(request.url).searchParams.get("alt") === "sse");
  if (!target) return refuse(403, "The playtest site does not allow this call.");
  const limit = Number(process.env.PLAYTEST_DAILY_USD ?? 100);
  if (await spentTodayUsd() >= limit) return refuse(403, `Today's playtest limit of $${limit} is used up. It resets at midnight UTC.`);

  const startedAt = new Date();
  const call = { playSession, model: target.model, at: startedAt.toISOString(), prompt: body };
  let response: Response;
  try {
    response = await fetch(target.url, {
      method: "POST", signal: request.signal, body: prompt,
      // the revision picks the reply format the Google SDK reads; without it music comes back in an older one
      headers: { "content-type": "application/json", "api-revision": "2026-05-20", authorization: `Bearer ${await googleToken()}` },
    });
  } catch (error) {
    after(() => recordAiCall({ ...call, status: 0, ms: Date.now() - startedAt.getTime(), reply: String(error), cutShort: true }));
    return refuse(502, "Google AI could not be reached.");
  }
  const entry = { ...call, status: response.status };
  const headers = { "content-type": response.headers.get("content-type") ?? "application/json", "cache-control": "no-store" };
  if (!response.body) {
    after(() => recordAiCall({ ...entry, ms: Date.now() - startedAt.getTime(), reply: "" }));
    return new Response(null, { status: response.status, headers });
  }
  const [toPlayer, toLog] = response.body.tee();
  // read as it arrives: after() alone starts only once the player has the whole reply, which hides when the first data came
  const logged = (async () => {
    const reader = toLog.pipeThrough(new TextDecoderStream()).getReader();
    let reply = "", firstMs: number | undefined, cutShort = false;
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        firstMs ??= Date.now() - startedAt.getTime();
        reply += chunk.value;
      }
    } catch { cutShort = true; }
    return {
      ...entry, ms: Date.now() - startedAt.getTime(), firstMs, reply, ...(cutShort ? { cutShort } : {}),
      ...(response.ok ? { costUsd: replyCostUsd(target.model, reply) } : { costUsd: 0 }),
    };
  })();
  after(async () => recordAiCall(await logged));
  return new Response(toPlayer, { status: response.status, headers });
}
