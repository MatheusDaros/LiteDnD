"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/types";

export type TurnDraft = { prose: string; gmTick: string; vectors: string };

export function EditTurnDialog({ message, onSave, onClose }: {
  message: ChatMessage;
  onSave: (draft: TurnDraft) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<TurnDraft>({
    prose: message.prose, gmTick: message.gmTick ?? "", vectors: message.vectors?.join("\n") ?? "",
  });
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="edit-turn-title" className="modal max-w-[calc(100%-1.5rem)] overflow-auto sm:w-2xl!">
      <form className="space-y-4 p-5" onSubmit={(event) => {
        event.preventDefault();
        try { onSave(draft); } catch { setError("Could not save this edit. Check that this is still the latest GM turn."); }
      }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">GM Mode · Turn {message.turnNumber}</p>
            <h2 id="edit-turn-title" className="mt-1 font-serif text-2xl">Edit turn outcome</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close turn editor" onClick={onClose}><X size={17} /></button>
        </div>
        <p className="text-sm text-stone-400">Changes become part of future story context. Existing scene art and recorded facts aren’t regenerated.</p>
        {([
          ["prose", "Narration", 5], ["gmTick", "GM details (gm_tick)", 5], ["vectors", "Possible vectors (one per line)", 3],
        ] as const).map(([field, label, rows]) => (
          <label key={field} className="block text-sm font-medium text-stone-200">{label}
            <textarea className="field mt-1 block w-full resize-y font-normal" rows={rows}
              value={draft[field]} onChange={(event) => setDraft({ ...draft, [field]: event.target.value })} />
          </label>
        ))}
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="button" type="button" onClick={onClose}>Cancel</button>
          <button className="button button-primary" type="submit" disabled={!draft.prose.trim()}>Save changes</button>
        </div>
      </form>
    </dialog>
  );
}
