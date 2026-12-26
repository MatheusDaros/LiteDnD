import type { ChatMessage, GameSession } from "@/lib/types";
import { visibleTurnChanges } from "@/lib/turnChanges";

export function TurnChanges({ session, message, onOpen }: {
  session: GameSession;
  message: ChatMessage;
  onOpen: (target: { characterId?: string; tab?: "World" }) => void;
}) {
  const isLastOfTurn = session.activeMessages.findLast(({ role, turnNumber }) => role === "gm" && turnNumber === message.turnNumber)?.id === message.id;
  const changes = isLastOfTurn ? visibleTurnChanges(session, message) : [];
  if (!changes.length) return null;
  return <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="What changed this turn">
    {changes.map((change) => <li key={change.key}>
      <button type="button" className="change-chip" data-tone={change.tone}
        onClick={() => onOpen(change.characterId ? { characterId: change.characterId } : { tab: "World" })}>{change.text}</button>
    </li>)}
  </ul>;
}
