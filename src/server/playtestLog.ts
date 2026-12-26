import { listObjects, putObject } from "./playtestStore";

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

export async function spentTodayUsd(now = new Date()): Promise<number> {
  return spendTotalUsd(await listObjects(`spend/${now.toISOString().slice(0, 10)}/`));
}

export async function recordAiCall(call: AiCall): Promise<void> {
  const id = crypto.randomUUID();
  const results = await Promise.allSettled([
    putObject(spendName(call.at, call.costUsd ?? unknownCallUsd, id), ""),
    putObject(`sessions/${call.playSession}/ai/${call.at}_${id}.json`, JSON.stringify(call)),
  ]);
  for (const result of results) if (result.status === "rejected") console.error("Playtest AI call was not recorded", result.reason);
}
