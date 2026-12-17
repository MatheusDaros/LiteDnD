"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DEFAULT_MODEL_CONFIG, type ModelConfig } from "@/lib/types";

const modelFields = [
  ["narrationModel", "Narration"],
  ["mechanicsModel", "Mechanics / Compression"],
  ["decisionModel", "Decisions"],
  ["imageModel", "Scene Images"],
] as const;

export function SettingsModal({ apiKey, models, onSave, onClose }: {
  apiKey: string;
  models: ModelConfig;
  onSave: (key: string, models: ModelConfig) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState(apiKey);
  const [draft, setDraft] = useState(models);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = {
      narrationModel: draft.narrationModel.trim(),
      mechanicsModel: draft.mechanicsModel.trim(),
      decisionModel: draft.decisionModel.trim(),
      imageModel: draft.imageModel.trim(),
    };
    if (Object.values(next).some((model) => !model)) {
      setError("Enter a model ID for each role, or reset to the defaults.");
      return;
    }
    try {
      onSave(key.trim(), next);
    } catch {
      setError("Settings could not be saved in this browser.");
    }
  }

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="settings-title" className="modal">
      <form onSubmit={submit} className="space-y-5 p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <h2 id="settings-title" className="font-serif text-3xl">Settings</h2>
          <button type="button" onClick={onClose} className="icon-button" aria-label="Close settings"><X size={18} /></button>
        </div>
        <label className="grid gap-2 text-sm font-medium">
          Google AI Studio API key
          <input className="field" type="password" value={key} onChange={(event) => setKey(event.target.value)}
            placeholder="Paste your API key" autoComplete="off" spellCheck={false} />
        </label>
        <p className="text-sm text-stone-400">
          Get a key in <a className="accent underline underline-offset-4" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.
          {" "}This browser stores it locally and sends it directly to Google for play. Nano Banana 3 requires a paid-tier key.
        </p>
        {modelFields.map(([field, label]) => (
          <label key={field} className="grid gap-2 text-sm font-medium">
            {label}
            <input className="field" value={draft[field]} spellCheck={false}
              onChange={(event) => setDraft({ ...draft, [field]: event.target.value })} />
          </label>
        ))}
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-between gap-3 pt-2">
          <button type="button" className="button" onClick={() => { setDraft({ ...DEFAULT_MODEL_CONFIG }); setError(""); }}>Reset defaults</button>
          <button type="submit" className="button button-primary">Save settings</button>
        </div>
      </form>
    </dialog>
  );
}
