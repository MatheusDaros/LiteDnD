import type { ChatMessage, DangerReading, GameSession } from "./types";

/** The danger the player is in right now, read from the latest narration so rewriting a turn also rewrites its danger. */
export function activeDanger(session: Pick<GameSession, "activeMessages">): DangerReading | undefined {
  const danger = session.activeMessages.findLast(({ role }) => role === "gm")?.danger;
  return danger?.ended ? undefined : danger;
}

/** Whether a danger or conversation is still playing out. A chapter never ends in the middle of one. */
export function inEncounter(session: Pick<GameSession, "activeMessages" | "activeDialogue">): boolean {
  return Boolean(session.activeDialogue || activeDanger(session));
}

/** Splits messages into stretches of danger, each identified by the message that began it. */
export function dangerBlocks(messages: ChatMessage[]): Map<string, string> {
  const blocks = new Map<string, string>();
  let open: string | undefined;
  for (const message of messages) {
    if (message.role === "gm") {
      if (!message.danger || (message.danger.ended && message.danger.newScene)) open = undefined;
      else {
        open ??= message.id;
        blocks.set(message.id, open);
        if (message.danger.ended) open = undefined;
      }
    } else if (open) blocks.set(message.id, open);
  }
  return blocks;
}

/** The danger's last reading. The narration that closed it may sit just after its block, already in a new scene. */
export function closingReading(block: ChatMessage[], next?: ChatMessage): DangerReading | undefined {
  const last = block.findLast(({ role }) => role === "gm")?.danger;
  return !last?.ended && next?.danger?.ended && next.danger.newScene ? next.danger : last;
}

/** Marks a danger that ended in narration already playing in a new scene. */
export function endedElsewhere(danger: DangerReading | undefined, sceneChanged: boolean): DangerReading | undefined {
  return danger?.ended && sceneChanged ? { ...danger, newScene: true } : danger;
}

const nonblank = (value: unknown): value is string => typeof value === "string" && Boolean(value.trim());

export function validDangerReading(value: unknown): value is DangerReading {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const { title, status, outcome, elapsed, lethal, ended, newScene } = value as Record<string, unknown>;
  return nonblank(title) && typeof status === "string"
    && [outcome, elapsed].every((text) => text === undefined || nonblank(text))
    && [lethal, ended, newScene].every((flag) => flag === undefined || flag === true);
}
