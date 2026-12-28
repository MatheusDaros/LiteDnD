import { listObjects, putObject } from "./playtestStore";
import { cachedContentTokenCountFromReply } from "./playtestAi";

export type AiCall = {
  playSession: string; model: string; at: string; status: number; prompt: unknown; reply: string;
  ms: number; firstMs?: number; cutShort?: boolean;
  /** undefined when Google did not say */
  costUsd?: number;
};

/** Held against the daily limit when a call's real cost is unknown. */
export const unknownCallUsd = 0.05;

export function spendName(at: string, costUsd: number, id: string): string {
  return `spend/${at.slice(0, 10)}/${id}_${Math.ceil(costUsd * 1_000_000)}`;
}

export function spendTotalUsd(names: string[]): number {
  return names.reduce((sum, name) => sum + (Number(/_(\d+)$/.exec(name)?.[1]) || 0), 0) / 1_000_000;
}

let recent: { day: string; read: number; total: Promise<number> } | undefined;

/** Read at most every 20 seconds, since a turn makes several calls. */
export function spentTodayUsd(now = new Date()): Promise<number> {
  const day = now.toISOString().slice(0, 10);
  if (recent?.day !== day || now.getTime() - recent.read > 20_000) {
    const total = listObjects(`spend/${day}/`).then(spendTotalUsd);
    recent = { day, read: now.getTime(), total };
    total.catch(() => { recent = undefined; });
  }
  return recent.total;
}

export async function recordAiCall(call: AiCall): Promise<void> {
  const id = crypto.randomUUID();
  const cachedContentTokenCount = cachedContentTokenCountFromReply(call.reply);
  const recorded = {
    ...call,
    ...(cachedContentTokenCount !== undefined ? { cachedContentTokenCount } : {}),
  };
  const results = await Promise.allSettled([
    putObject(spendName(call.at, call.costUsd ?? unknownCallUsd, id), ""),
    putObject(`sessions/${call.playSession}/ai/${call.at}_${id}.json`, JSON.stringify(recorded)),
  ]);
  for (const result of results) if (result.status === "rejected") console.error("Playtest AI call was not recorded", result.reason);
}
