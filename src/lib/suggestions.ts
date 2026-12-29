import type { VectorKind } from "./types";

export type SuggestionItem = { text: string; kind: VectorKind | null };

export function queuedPickKind(kind?: VectorKind | null): { kind: VectorKind | null } | undefined {
  return kind === undefined ? undefined : { kind };
}

export function combinedSuggestionsForSource<T>(
  state: { messageId: string | null; vectorSignature: string; items: T[] },
  messageId: string | null,
  vectorSignature: string,
): T[] {
  return state.messageId === messageId && state.vectorSignature === vectorSignature ? state.items : [];
}

export function combineSuggestions(a: SuggestionItem, b: SuggestionItem, playerName: string): SuggestionItem {
  const first = a.text.replace(/[\p{P}\s]+$/gu, "");
  let second = b.text.trim();
  const fullName = playerName.trim();
  const firstName = fullName.split(/\s+/)[0] ?? "";
  const names = [...new Set([fullName, firstName].filter(Boolean))].sort((left, right) => right.length - left.length);
  const leadingName = names.find((name) => new RegExp(`^${escapeRegExp(name)}(?=\\s|$)`, "i").test(second));
  if (leadingName) second = second.slice(leadingName.length).trimStart();
  second = second.replace(/^(\p{L})/u, (letter) => letter.toLowerCase());
  const kind = a.kind === "danger" || b.kind === "danger"
    ? "danger"
    : a.kind === "talk" || b.kind === "talk"
      ? "talk"
      : null;
  return { text: `${first}, then ${second}`, kind };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
