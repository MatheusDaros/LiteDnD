import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import type { PlaytestEvent } from "../../src/lib/playtestRecorder";
import type { GameSession } from "../../src/lib/types";
import type { AiCall } from "../../src/server/playtestLog";
import { getBytes, listObjects } from "../../src/server/playtestStore";
import { heatmaps, timeline } from "./timeline";

const out = path.resolve("eval-results/playtests");

/** Recorded ids come from a browser, and some systems refuse colons, so only plain characters reach a path. */
const fileName = (text: string) => text.replace(/[^\w.-]/g, "-");

async function readAll<T>(names: string[], read: (name: string) => Promise<T>): Promise<T[]> {
  const results: T[] = [];
  for (let start = 0; start < names.length; start += 16) results.push(...await Promise.all(names.slice(start, start + 16).map(read)));
  return results;
}

async function visits(): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  for (const name of await listObjects("sessions/")) found.set(name.split("/")[1], [...found.get(name.split("/")[1]) ?? [], name]);
  return new Map([...found].sort(([a], [b]) => b.localeCompare(a)));
}

async function review(visit: string, names: string[]) {
  const folder = path.join(out, visit);
  await mkdir(path.join(folder, "ai"), { recursive: true });
  const batches = await readAll(names.filter((name) => name.includes("/events/")), async (name) => {
    const bytes = await getBytes(name);
    // Google unzips some downloads by itself
    return (bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).toString();
  });
  const events = batches.flatMap((batch) => batch.split("\n").filter(Boolean).map((line) => JSON.parse(line) as PlaytestEvent)).sort((a, b) => a.at - b.at);
  const calls = await readAll(names.filter((name) => name.includes("/ai/")), async (name) => {
    const file = `ai/${fileName(path.basename(name))}`;
    const text = (await getBytes(name)).toString();
    await writeFile(path.join(folder, file), text);
    return { ...JSON.parse(text) as AiCall, file };
  });
  await writeFile(path.join(folder, "timeline.md"), timeline(visit, events, calls));
  for (const { name, svg } of heatmaps(events)) await writeFile(path.join(folder, `heatmap-${name}.svg`), svg);
  const last = new Map<string, GameSession>();
  for (const event of events) if (event.kind === "save") last.set((event.session as GameSession).id, event.session as GameSession);
  for (const [id, session] of last) await writeFile(path.join(folder, `save-${fileName(id)}.json`), JSON.stringify(session, null, 2));
  const replay = events.filter(({ kind }) => kind === "replay").map(({ event }) => event);
  if (replay.length > 1) {
    const [script, style] = await Promise.all(["rrweb.umd.min.cjs", "style.css"].map((file) => readFile(path.resolve("node_modules/rrweb/dist", file), "utf8")));
    // ?at=<epoch ms> opens the replay at a moment from the timeline
    await writeFile(path.join(folder, "replay.html"), `<!doctype html><meta charset="utf-8"><style>${style}</style><div id="root"></div><script>${script}</script><script>
const events = ${JSON.stringify(replay).replace(/</g, "\\u003c")};
const player = new rrweb.Replayer(events, { root: document.getElementById("root"), skipInactive: true });
const at = Number(new URLSearchParams(location.search).get("at"));
if (at) player.pause(Math.max(0, at - events[0].timestamp)); else player.play();
</script>`);
  }
  console.log(path.join(folder, "timeline.md"));
}

async function main() {
  const [command = "list", argument] = process.argv.slice(2);
  const all = await visits();
  if (command === "list") {
    for (const [visit, names] of all) console.log(`${visit}  ${names.filter((name) => name.includes("/ai/")).length} AI calls, ${names.filter((name) => name.includes("/events/")).length} event batches`);
    return;
  }
  if (command !== "review") throw new Error("Use: npm run playtest -- list | review [visit or number of latest visits]");
  const named = argument && all.get(argument);
  const latest = Number(argument ?? 1);
  if (!named && !(Number.isInteger(latest) && latest > 0)) throw new Error(`No visit called ${argument}.`);
  const chosen: [string, string[]][] = named ? [[argument, named]] : [...all].filter(([, names]) => names.some((name) => name.includes("/ai/"))).slice(0, latest);
  if (!chosen.length) throw new Error("No playtest with AI calls has been recorded yet.");
  for (const [visit, names] of chosen) await review(visit, names);
}

void main().catch((error) => { console.error(error); process.exit(1); });
