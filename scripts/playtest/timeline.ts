import { calculateDiceOdds, formatOdds } from "../../src/lib/dice";
import type { PlaytestEvent } from "../../src/lib/playtestRecorder";
import type { ChatMessage, GameSession } from "../../src/lib/types";
import type { AiCall } from "../../src/server/playtestLog";

type Call = AiCall & { file: string };

const oneLine = (text: unknown, limit = 200) => {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit)}…` : flat;
};
const clock = (at: number) => new Date(at).toISOString().slice(11, 19);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const device = ({ width }: PlaytestEvent) => Number(width) < 768 ? "phone" : "desktop";

/** The first words sent to the model, which name the job in every prompt the game writes. */
export function promptStart(prompt: unknown): string {
  if (typeof prompt === "string") return oneLine(prompt, 90);
  if (Array.isArray(prompt)) return prompt.map(promptStart).find(Boolean) ?? "";
  if (!prompt || typeof prompt !== "object") return "";
  const fields = prompt as Record<string, unknown>;
  return [fields.systemInstruction, fields.system_instruction, fields.instructions, fields.contents, fields.input, fields.parts, fields.content, fields.text].map(promptStart).find(Boolean) ?? "";
}

function messageLines(message: ChatMessage, again: boolean, { playerMechanics }: GameSession): string[] {
  const lines: string[] = [];
  const check = message.diceCheck;
  const odds = check && playerMechanics && calculateDiceOdds(check.plan, playerMechanics);
  if (check) lines.push(`DICE ${check.visibility} "${oneLine(check.actionSummary)}": ${check.roll.componentRolls.map((roll, index) => `${check.plan.components[index]?.label ?? ""} rolled ${roll.naturalRolls.join("/")} total ${roll.total} vs ${check.plan.components[index]?.difficultyClass ?? "?"} (${check.plan.components[index]?.advantage ?? "?"})`).join("; ")}${odds ? `, odds ${Object.entries(odds).map(([outcome, percent]) => `${outcome} ${formatOdds(percent)}`).join(" / ")}` : ""} → ${check.roll.outcome}`);
  const who = message.role === "player" ? "PLAYER" : message.role === "gm" ? "GM" : "SYSTEM";
  lines.push(`${who} turn ${message.turnNumber}${again ? " (rewritten)" : ""}: ${message.typedInput ? `typed "${oneLine(message.typedInput, 1000)}" → ` : ""}${message.prose.replace(/\n+/g, " / ")}`);
  if (message.memoryRejections?.length) lines.push(`MEMORY REFUSED: ${message.memoryRejections.join(" | ")}`);
  return lines;
}

export function timeline(visit: string, events: PlaytestEvent[], calls: Call[]): string {
  const rows: { at: number; text: string }[] = [];
  const seen = new Map<string, string>();
  const scrolled = new Map<unknown, string>();
  for (const event of events) {
    const add = (text: string) => rows.push({ at: event.at, text });
    if (event.kind === "start") add(`START ${device(event)} ${event.width}×${event.height}, ${oneLine(event.userAgent, 160)}, commit ${String(event.commit ?? "?").slice(0, 7)}`);
    if (event.kind === "view") add(`VIEW ${event.view}`);
    if (event.kind === "visibility") add(`VISIBILITY ${event.state}`);
    if (event.kind === "turn-failed") add(`TURN-FAILED ${oneLine(event.reason, 400)}`);
    if (event.kind === "click") add(`CLICK${event.control ? "" : " (nothing there)"} ${event.target}`);
    if (event.kind === "input") add(`TYPED ${event.target}: ${oneLine(event.value, 400)}`);
    if (event.kind === "scroll") {
      const text = `SCROLL ${event.target} to ${Math.round(100 * (Number(event.top) + Number(event.shown)) / Number(event.full))}%`;
      // the story scrolls itself while text arrives
      if (scrolled.get(event.target) !== text) add(text);
      scrolled.set(event.target, text);
    }
    if (event.kind === "delete") add(`DELETED campaign ${event.campaignId}`);
    if (event.kind === "error") add(`ERROR ${oneLine(event.message, 400)}`);
    if (event.kind === "flag") add(`FLAG ${event.text || "(no note)"} [turn ${event.turn ?? "-"}, replay.html?at=${event.flaggedAt}]`);
    if (event.kind === "save") for (const message of (event.session as GameSession).activeMessages) {
      if (!seen.has(message.id) && Date.parse(message.createdAt) < events[0].at) seen.set(message.id, message.prose);
      const before = seen.get(message.id);
      if (before === message.prose) continue;
      seen.set(message.id, message.prose);
      for (const line of messageLines(message, before !== undefined, event.session as GameSession)) add(line);
    }
  }
  for (const call of calls) {
    rows.push({ at: Date.parse(call.at), text: `AI ${call.status === 200 ? "" : `FAILED ${call.status} `}${call.cutShort ? "CUT SHORT " : ""}${call.model} ${seconds(call.ms)}${call.firstMs === undefined ? "" : ` (first data ${seconds(call.firstMs)})`}, ${call.costUsd === undefined ? "cost unknown" : `$${call.costUsd.toFixed(4)}`}: ${promptStart(call.prompt)} [${call.file}]` });
  }
  rows.sort((a, b) => a.at - b.at);

  const models = new Map<string, Call[]>();
  for (const call of calls) models.set(call.model, [...models.get(call.model) ?? [], call]);
  const flags = rows.filter(({ text }) => text.startsWith("FLAG"));
  const problems = rows.filter(({ text }) => /^(ERROR|TURN-FAILED|AI FAILED|AI CUT SHORT|MEMORY REFUSED)/.test(text));
  return [
    `# Playtest ${visit}`,
    rows.length ? `${new Date(rows[0].at).toISOString()} to ${new Date(rows.at(-1)!.at).toISOString()} (times below are UTC)` : "Nothing was recorded.",
    "\n## Flags", ...flags.length ? flags.map(({ at, text }) => `- ${clock(at)} ${text}`) : ["None"],
    "\n## Errors", ...problems.length ? problems.map(({ at, text }) => `- ${clock(at)} ${text}`) : ["None"],
    "\n## AI calls", "| Model | Calls | Failed | Median | Slowest | Known cost |", "|---|---|---|---|---|---|",
    ...[...models].map(([model, group]) => {
      const times = group.map(({ ms }) => ms).sort((a, b) => a - b);
      return `| ${model} | ${group.length} | ${group.filter(({ status }) => status !== 200).length} | ${seconds(times[Math.floor(times.length / 2)])} | ${seconds(times.at(-1)!)} | $${group.reduce((sum, { costUsd }) => sum + (costUsd ?? 0), 0).toFixed(2)} |`;
    }),
    "\n## Timeline", ...rows.map(({ at, text }) => `${clock(at)} ${text}`), "",
  ].join("\n");
}

const escape = (text: string) => text.replace(/[<>&"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** One picture per screen and device: where clicks landed in the window, and how far each area was scrolled. */
export function heatmaps(events: PlaytestEvent[]): { name: string; svg: string }[] {
  const groups = new Map<string, PlaytestEvent[]>();
  for (const event of events) if (event.kind === "click" || event.kind === "scroll") {
    const name = `${String(event.view).replace(/[^\w-]+/g, "-")}-${device(event)}`;
    groups.set(name, [...groups.get(name) ?? [], event]);
  }
  return [...groups].map(([name, group]) => {
    const [width, height] = name.endsWith("phone") ? [390, 844] : [1280, 800];
    const clicks = group.filter(({ kind }) => kind === "click");
    const reach = new Map<string, number>();
    for (const event of group) if (event.kind === "scroll") reach.set(String(event.target), Math.max(reach.get(String(event.target)) ?? 0, (Number(event.top) + Number(event.shown)) / Number(event.full)));
    const notes = [`${name}: ${clicks.length} clicks, red where nothing was clickable`, ...[...reach].map(([target, share]) => `${target}: scrolled to ${Math.round(share * 100)}%`)];
    return { name, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height + 24 + notes.length * 18}" font-family="sans-serif" font-size="13"><rect width="100%" height="100%" fill="#14110f"/><rect width="${width}" height="${height}" fill="#221d19"/>${clicks.map(({ x, y, width: from, height: tall, control, target }) => `<circle cx="${(Number(x) / Number(from) * width).toFixed(1)}" cy="${(Number(y) / Number(tall) * height).toFixed(1)}" r="18" fill="${control ? "#f5b942" : "#ef4444"}" fill-opacity="0.35"><title>${escape(String(target))}</title></circle>`).join("")}${notes.map((note, index) => `<text x="10" y="${height + 22 + index * 18}" fill="#e7e0d8">${escape(note)}</text>`).join("")}</svg>` };
  });
}
