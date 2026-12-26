import type { ChatMessage, DangerReading, GameSession } from "./types";

/** The danger the player is in right now, read from the latest narration so rewriting a turn also rewrites its danger. */
export function activeDanger(session: Pick<GameSession, "activeMessages">): DangerReading | undefined {
  const danger = session.activeMessages.findLast(({ role }) => role === "gm")?.danger;
  return danger?.ended ? undefined : danger;
}

/** True once the player character is permanently gone and nothing in the world can bring them back. */
export function storyIsOver(session: Pick<GameSession, "activeMessages">): boolean {
  return Boolean(session.activeMessages.findLast(({ role }) => role === "gm")?.danger?.storyOver);
}

/** Splits messages into stretches of danger, each identified by the message that began it. */
export function dangerBlocks(messages: ChatMessage[]): Map<string, string> {
  const blocks = new Map<string, string>();
  let open: string | undefined;
  for (const message of messages) {
    if (message.role === "gm") {
      if (!message.danger) open = undefined;
      else {
        open ??= message.id;
        blocks.set(message.id, open);
        if (message.danger.ended) open = undefined;
      }
    } else if (open) blocks.set(message.id, open);
  }
  return blocks;
}

const nonblank = (value: unknown): value is string => typeof value === "string" && Boolean(value.trim());

export function validDangerReading(value: unknown): value is DangerReading {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const { title, status, outcome, elapsed, lethal, ended, storyOver } = value as Record<string, unknown>;
  return nonblank(title) && typeof status === "string"
    && [outcome, elapsed].every((text) => text === undefined || nonblank(text))
    && [lethal, ended, storyOver].every((flag) => flag === undefined || flag === true);
}
