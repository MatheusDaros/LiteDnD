"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/types";

export function EditInputDialog({ message, onSave, onClose }: {
  message: ChatMessage;
  onSave: (typedInput: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(message.typedInput ?? message.rawText);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} onCancel={(event) => saving ? event.preventDefault() : onClose()} aria-labelledby="edit-input-title" className="modal max-w-[calc(100%-1.5rem)] overflow-auto sm:w-xl!">
      <form className="space-y-4 p-5" onSubmit={(event) => {
        event.preventDefault();
        setError("");
        setSaving(true);
        void Promise.resolve().then(() => onSave(draft)).catch((cause) => {
          setSaving(false);
          setError(cause instanceof Error && cause.message && !cause.message.startsWith("Could not")
            ? cause.message
            : "Could not save this input and regenerate the turn. Check your API key and that this is still the latest turn.");
        });
      }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">GM Mode · Turn {message.turnNumber}</p>
            <h2 id="edit-input-title" className="mt-1 font-serif text-2xl">Edit player input</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close input editor" onClick={onClose} disabled={saving}><X size={17} /></button>
        </div>
        <p className="text-sm text-stone-400">Edit what was originally typed. The input is re-baked into in-fiction action text, then the turn regenerates from it with the same dice outcome.</p>
        {message.typedInput && <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3 text-sm">
          <p className="mb-1 text-xs font-semibold tracking-wide text-stone-400">Baked into the story as</p>
          <p className="whitespace-pre-wrap text-stone-300">{message.prose}</p>
        </div>}
        <label className="block text-sm font-medium text-stone-200">Original typed input
          <textarea className="field mt-1 block w-full resize-y font-normal" rows={4}
            value={draft} onChange={(event) => setDraft(event.target.value)} disabled={saving} />
        </label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="button" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="button button-primary" type="submit" disabled={saving || !draft.trim()}>{saving ? "Re-baking & regenerating…" : "Save & regenerate"}</button>
        </div>
      </form>
    </dialog>
  );
}
