"use client";

import { useEffect, useRef } from "react";
import type { ConversationShift, GameSession } from "@/lib/types";

const list = new Intl.ListFormat("en", { type: "conjunction" });

function describe(session: GameSession, shift: ConversationShift): { title: string; note?: string; confirm: string; decline?: string } {
  if (shift.danger) return { title: "This puts you in danger", note: shift.danger + (shift.ends ? " It also ends the conversation." : ""), confirm: "Go ahead" };
  const names = (ids: string[]) => list.format(ids.map((id) => session.characterFacts.find((character) => character.id === id)?.name ?? "someone"));
  if (!session.activeDialogue) return { title: `This starts a conversation with ${names(shift.joining)}`, confirm: "Start conversation", decline: "Play it as a normal action" };
  if (shift.ends) return { title: "This ends the conversation", confirm: "End conversation", decline: "Keep talking" };
  const verb = (ids: string[], one: string, many: string) => ids.length ? `${names(ids)} ${ids.length === 1 ? one : many} the conversation` : "";
  return { title: [verb(shift.joining, "joins", "join"), verb(shift.leaving, "leaves", "leave")].filter(Boolean).join(", and "), confirm: "Confirm", decline: "Keep the same people" };
}

export function ConversationShiftDialog({ session, action, shift, titleOverride, confirmLabel, declineLabel, cancelLabel, onConfirm, onDecline, onCancel }: {
  session: GameSession;
  action: string;
  shift: ConversationShift;
  titleOverride?: string;
  confirmLabel?: string;
  declineLabel?: string;
  cancelLabel?: string | null;
  onConfirm: () => void;
  onDecline: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const description = describe(session, shift);
  const title = titleOverride ?? description.title;
  const confirm = confirmLabel ?? description.confirm;
  const decline = declineLabel ?? description.decline;
  const cancel = cancelLabel === undefined ? "Cancel and edit" : cancelLabel;
  return <dialog ref={dialog} className="modal w-[calc(100%-1.5rem)]! max-w-md p-5!" aria-labelledby="conversation-shift-title"
    onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <h2 id="conversation-shift-title" className="font-serif text-2xl leading-tight">{title}</h2>
    {description.note && <p className="mt-2 text-sm leading-relaxed text-stone-300">{description.note}</p>}
    {action && <p className="player-line mt-3 line-clamp-4 whitespace-pre-wrap text-sm">{action}</p>}
    <div className="mt-5 grid gap-2">
      <button type="button" autoFocus className="button button-primary" onClick={onConfirm}>{confirm}</button>
      {decline && <button type="button" className="button" onClick={onDecline}>{decline}</button>}
      {cancel && <button type="button" className="subtle-button py-2" onClick={onCancel}>{cancel}</button>}
    </div>
  </dialog>;
}
