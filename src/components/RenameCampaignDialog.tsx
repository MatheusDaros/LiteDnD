"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

export function RenameCampaignDialog({ title, onSave, onClose }: { title: string; onSave: (title: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(title);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = draft.replace(/\s+/g, " ").trim();
    if (!next) return;
    onSave(next.slice(0, 80));
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} className="modal w-[calc(100%-1.5rem)]! max-w-md overflow-visible!" aria-labelledby="rename-campaign-title" onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
      <form className="grid gap-4 rounded-xl p-4" onSubmit={submit}>
        <div className="flex items-center justify-between gap-3">
          <h3 id="rename-campaign-title" className="eyebrow">Rename campaign</h3>
          <button type="button" className="icon-button" aria-label="Close rename campaign" onClick={() => dialog.current?.close()}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <label className="grid gap-2 text-sm text-stone-300">
          Campaign title
          <input className="field w-full" value={draft} maxLength={80} autoFocus onChange={(event) => setDraft(event.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="button-primary" type="submit" disabled={!draft.trim()}>Save title</button>
        </div>
      </form>
    </dialog>
  );
}
