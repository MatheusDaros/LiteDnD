// Transcript artifact helpers shared by live runs and offline rejudging.

import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

export function normalizeMessages(messages) {
  return (messages ?? []).map((message) => ({
    id: message.id,
    role: message.role,
    turnNumber: message.turnNumber,
    rawText: message.rawText,
    prose: message.prose,
    typedInput: message.typedInput,
    vectors: message.vectors,
    diceCheck: message.diceCheck,
    memoryRejections: message.memoryRejections,
    inventoryDelta: message.inventoryDelta,
    createdAt: message.createdAt,
  }));
}

export function mergeTranscript(target, state) {
  for (const message of normalizeMessages(state?.activeMessages)) {
    const existing = target.get(message.id);
    if (existing) existing.message = message;
    else target.set(message.id, { order: target.size, message });
  }
  // Message ids are random and player/GM messages share a turn number. Preserve
  // the first-seen transcript order; lexical id ordering can reverse action and outcome.
  return [...target.values()].sort((a, b) => a.order - b.order).map((entry) => entry.message);
}

export function transcriptMarkdown(messages) {
  return messages.map((message) => `## turn ${message.turnNumber} — ${message.role}${message.typedInput ? `\ntyped: ${message.typedInput}` : ""}\n\n${message.prose ?? message.rawText ?? ""}`).join("\n\n") + "\n";
}

export function writeTranscriptFiles(runDir, messages) {
  writeFileSync(join(runDir, "transcript.json"), JSON.stringify(messages, null, 2));
  writeFileSync(join(runDir, "transcript.md"), transcriptMarkdown(messages));
}

export function readTurnRecords(runDir) {
  try {
    return readFileSync(join(runDir, "events.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((entry) => entry.type === "turn");
  } catch {
    return [];
  }
}
