import type { ConversationShift, VectorKind } from "./types";

export function resolvePickedShift(
  kind: VectorKind | null,
  shift: ConversationShift,
  inDialogue: boolean,
): "confirm" | "decline" | "ask" {
  if (shift.danger) return kind === "danger" ? "confirm" : "ask";
  if (shift.leaving.length || shift.ends) return "ask";
  if (!inDialogue && shift.joining.length) return kind === "talk" ? "confirm" : "decline";
  if (inDialogue && shift.joining.length) {
    return kind === "talk" ? "confirm" : "ask";
  }
  return "ask";
}
