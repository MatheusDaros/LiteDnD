"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DEFAULT_MODEL_CONFIG, MODEL_CATALOG, type ModelConfig } from "@/lib/types";

type ModelKey = keyof ModelConfig;

const modelGroups: {
  title: string;
  description?: string;
  fields: readonly (readonly [ModelKey, string])[];
}[] = [
  {
    title: "Core Gameplay",
    fields: [
      ["narrationModel", "Narration"],
      ["mechanicsModel", "Mechanics & Memory"],
      ["decisionModel", "Decisions"],
      ["imageModel", "Scene Images"],
    ],
  },
  {
    title: "Audio & Music",
    description: "These preferences are saved for future audio features. Gameplay is currently text-first.",
    fields: [
      ["voiceModel", "Voice / Live"],
      ["ttsModel", "Text-to-Speech"],
      ["sttModel", "Speech-to-Text"],
      ["musicModel", "Music"],
    ],
  },
];

export function SettingsModal({ apiKey, models, onSave, onClose }: {
  apiKey: string;
  models: ModelConfig;
  onSave: (key: string, models: ModelConfig) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState(apiKey);
  const [draft, setDraft] = useState(models);
  const [customFields, setCustomFields] = useState(() => new Set(
    (Object.keys(MODEL_CATALOG) as ModelKey[]).filter((field) =>
      !MODEL_CATALOG[field].some(({ id }) => id === models[field])),
  ));
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = { ...draft };
    for (const field of Object.keys(MODEL_CATALOG) as ModelKey[]) {
      next[field] = draft[field].trim();
      if (!next[field]) {
        setError("Enter a model ID for each role, or reset to the defaults.");
        return;
      }
    }
    try {
      onSave(key.trim(), next);
    } catch {
      setError("Settings could not be saved in this browser.");
    }
  }

  function selectModel(field: ModelKey, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setCustomFields((current) => {
      const next = new Set(current);
      if (value) next.delete(field);
      else next.add(field);
      return next;
    });
    setError("");
  }

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="settings-title" className="modal">
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-1.75rem)] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-stone-800 px-6 py-4">
          <h2 id="settings-title" className="font-serif text-3xl">Settings</h2>
          <button type="button" onClick={onClose} className="icon-button" aria-label="Close settings"><X size={18} /></button>
        </div>
        <div className="min-h-0 space-y-5 overflow-y-auto px-6 py-5">
          <label className="grid gap-2 text-sm font-medium">
            Google AI Studio API key
            <input className="field min-w-0" type="password" value={key} onChange={(event) => setKey(event.target.value)}
              placeholder="Paste your API key" autoComplete="off" spellCheck={false} />
          </label>
          <p className="text-sm text-stone-400">
            Get a key in <a className="accent underline underline-offset-4" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.
            {" "}This browser stores it locally and sends it directly to Google for play. Nano Banana 3 requires a paid-tier key.
          </p>
          {modelGroups.map(({ title, description, fields }) => (
            <fieldset key={title} className="min-w-0 space-y-4">
              <legend className="font-serif text-xl">{title}</legend>
              {description && <p className="text-sm text-stone-400">{description}</p>}
              {fields.map(([field, label]) => {
                const options = MODEL_CATALOG[field];
                const custom = customFields.has(field);
                const selected = custom ? undefined : options.find(({ id }) => id === draft[field]);
                return (
                  <div key={field} className="space-y-2 text-sm">
                    <label className="grid gap-2 font-medium">
                      <span className="flex flex-wrap items-center gap-2">
                        {label}
                        {selected?.recommended && <span className="accent rounded-full border border-amber-900/60 px-2 py-0.5 text-xs" aria-hidden="true">Recommended</span>}
                      </span>
                      <select className="field w-full min-w-0" value={custom ? "" : draft[field]}
                        onChange={(event) => selectModel(field, event.target.value)}>
                        {options.map(({ id, label: name, recommended }) => (
                          <option key={id} value={id}>{name} — {id}{recommended ? " ★ (Recommended)" : ""}</option>
                        ))}
                        <option value="">Custom...</option>
                      </select>
                    </label>
                    {custom && <input aria-label={`Custom model ID for ${label}`} className="field w-full min-w-0"
                      value={draft[field]} placeholder="Enter a model ID" spellCheck={false}
                      onChange={(event) => setDraft({ ...draft, [field]: event.target.value })} />}
                    {selected?.note && <p className="text-stone-400">{selected.note}</p>}
                  </div>
                );
              })}
            </fieldset>
          ))}
        </div>
        <div className="shrink-0 space-y-3 border-t border-stone-800 px-6 py-4">
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" className="button" onClick={() => {
              setDraft({ ...DEFAULT_MODEL_CONFIG });
              setCustomFields(new Set());
              setError("");
            }}>Reset defaults</button>
            <button type="submit" className="button button-primary">Save settings</button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
