import { PLAYTEST, playSessionId } from "./playtest";
import type { GameSession } from "./types";

export type PlaytestEvent = { at: number; kind: "start" | "view" | "click" | "input" | "scroll" | "visibility" | "turn-failed" | "save" | "delete" | "flag" | "error" | "replay"; [detail: string]: unknown };

const flushMs = 5_000;
const batchCharacters = 6_000_000;
let queue: PlaytestEvent[] = [];
let pendingSaves = new Map<string, GameSession>();
let batchNumber = 0;
let sending: Promise<boolean> | undefined;
let retry: { number: number; body: Blob; flags: PlaytestEvent[] } | undefined;
let view = "loading";

export function record(kind: PlaytestEvent["kind"], detail: Record<string, unknown> = {}): void {
  if (PLAYTEST) queue.push({ at: Date.now(), kind, view, ...detail });
}

export function recordView(next: string): void {
  if (!PLAYTEST || next === view) return;
  view = next;
  record("view");
}

/** Saves repeat many times within a turn, so only the newest of each batch is kept. */
export function recordSave(session: GameSession): void {
  if (PLAYTEST) pendingSaves.set(session.id, session);
}

async function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}

const embeddedMedia = /data:([\w.+-]+\/[\w.+-]+);base64,[A-Za-z0-9+/=]{1000,}/g;

/** One line per event. Pictures and audio become a short label: one save full of them is over the request limit, and the AI log already holds what was generated. */
function toLine(event: PlaytestEvent): string {
  return JSON.stringify(event).replace(embeddedMedia, (media, type) => `[${type}, ${media.length} characters]`);
}

/** The next batch, cut so its compressed form stays under Vercel's request limit. */
export function takeBatch(events: PlaytestEvent[], limit = batchCharacters): { lines: string; rest: PlaytestEvent[] } {
  let size = 0, count = 0;
  const lines: string[] = [];
  for (const event of events) {
    const line = toLine(event);
    if (count && size + line.length > limit) break;
    lines.push(line);
    size += line.length;
    count += 1;
  }
  return { lines: lines.join("\n"), rest: events.slice(count) };
}

async function sendOne(): Promise<boolean> {
  if (!retry) {
    for (const session of pendingSaves.values()) record("save", { session });
    pendingSaves = new Map();
    if (!queue.length) return true;
    const { lines, rest } = takeBatch(queue);
    const flags = queue.slice(0, queue.length - rest.length).filter(({ kind }) => kind === "flag");
    queue = rest;
    // the number is fixed before sending, so sending again replaces the batch instead of adding a copy
    retry = { number: ++batchNumber, body: await gzip(lines), flags };
  }
  const { number, body, flags } = retry;
  try {
    const response = await fetch(`/api/playtest/log?session=${playSessionId()}&batch=${number}`, {
      method: "POST", body, headers: { "content-type": "application/gzip" }, keepalive: body.size < 60_000,
    });
    // too large or malformed will never succeed, and must not hold back everything after it
    if (!response.ok && response.status !== 413 && response.status !== 400) return false;
    retry = undefined;
    // a flag is the player's own words, so it goes out again with the next batch
    if (!response.ok) queue.unshift(...flags);
    if (!response.ok) record("error", { message: `Recorder dropped batch ${number} (${response.status}, ${body.size} bytes)` });
    return response.ok;
  } catch {
    return false;
  }
}

/** Sends everything recorded so far. False when some of it has not been stored yet. */
export async function flushPlaytest(): Promise<boolean> {
  while (sending) await sending;
  sending = (async () => {
    do { if (!await sendOne()) return false; } while (retry || queue.length || pendingSaves.size);
    return true;
  })().finally(() => { sending = undefined; });
  return sending;
}

const controls = "button, a, summary, label, select, input, textarea, [role=button], [role=tab], [role=option]";

function describe(target: EventTarget | null): string {
  if (!(target instanceof Element)) return "";
  const element = target.closest(controls) ?? target;
  const labelled = element.getAttribute("aria-label") || (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
    ? element.labels?.[0]?.textContent || element.getAttribute("placeholder") || element.id
    : element.textContent);
  return `${element.tagName.toLowerCase()} ${(labelled ?? "").replace(/\s+/g, " ").trim().slice(0, 120)}`.trim();
}

let started = false;

export async function startPlaytestRecorder(): Promise<void> {
  if (!PLAYTEST || started) return;
  started = true;
  const size = () => ({ width: innerWidth, height: innerHeight });
  record("start", { ...size(), userAgent: navigator.userAgent, touch: matchMedia("(pointer: coarse)").matches, path: location.pathname, commit: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA });
  addEventListener("click", (event) => record("click", {
    target: describe(event.target), control: event.target instanceof Element && Boolean(event.target.closest(controls)),
    x: event.clientX, y: event.clientY, pageY: event.clientY + scrollY, pageHeight: document.documentElement.scrollHeight, ...size(),
  }), { capture: true });
  addEventListener("change", ({ target }) => {
    if (target instanceof HTMLInputElement && (target.type === "password" || target.type === "file")) return;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
      record("input", { target: describe(target), value: target instanceof HTMLInputElement && target.type === "checkbox" ? target.checked : target.value });
    }
  }, { capture: true });
  let settle: number | undefined;
  addEventListener("scroll", ({ target }) => {
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      const box = target instanceof Element ? target : document.documentElement;
      record("scroll", { target: target instanceof Element ? describe(target).slice(0, 60) : "page", top: Math.round(box.scrollTop), shown: box.clientHeight, full: box.scrollHeight, ...size() });
    }, 300);
  }, { capture: true, passive: true });
  addEventListener("error", ({ message, error }) => record("error", { message, stack: error instanceof Error ? error.stack : undefined }));
  addEventListener("unhandledrejection", ({ reason }) => record("error", { message: String(reason), stack: reason instanceof Error ? reason.stack : undefined }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" || document.visibilityState === "visible") {
      record("visibility", { state: document.visibilityState });
    }
    if (document.visibilityState === "hidden") void flushPlaytest();
  });
  window.setInterval(() => { if (!sending) void flushPlaytest(); }, flushMs);
  const { record: replay } = await import("rrweb");
  replay({ emit: (event) => queue.push({ at: event.timestamp, kind: "replay", event }), maskInputOptions: { password: true }, sampling: { mousemove: 100, scroll: 150, input: "last" }, checkoutEveryNms: 10 * 60_000 });
}
