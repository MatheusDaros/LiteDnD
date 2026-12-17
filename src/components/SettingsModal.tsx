"use client";

import { Cpu, GitBranch, Image as ImageIcon, KeyRound, Mic, Music, Radio, RotateCcw, SlidersHorizontal, Sparkles, Volume2, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DEFAULT_MODEL_CONFIG, MODEL_CATALOG, type ModelConfig } from "@/lib/types";
import { ModelPicker } from "./ModelPicker";

type ModelKey = keyof ModelConfig;

const modelGroups: {
  title: string;
  description: string;
  fields: readonly { key: ModelKey; label: string; subtitle: string; icon: LucideIcon }[];
}[] = [
  {
    title: "Core Gameplay",
    description: "Choose what drives the story, its memory, and its illustrations.",
    fields: [
      { key: "narrationModel", label: "Narration", subtitle: "Story & dialogue", icon: Sparkles },
      { key: "mechanicsModel", label: "Mechanics & Memory", subtitle: "Facts & recaps", icon: Cpu },
      { key: "decisionModel", label: "Decisions", subtitle: "Turn & scene cues", icon: GitBranch },
      { key: "imageModel", label: "Scene Images", subtitle: "Visual continuity", icon: ImageIcon },
    ],
  },
  {
    title: "Audio & Music",
    description: "Save preferences for future audio features. These aren’t active in gameplay yet.",
    fields: [
      { key: "voiceModel", label: "Voice / Live", subtitle: "Live conversation", icon: Radio },
      { key: "ttsModel", label: "Text-to-Speech", subtitle: "Read-aloud voice", icon: Volume2 },
      { key: "sttModel", label: "Speech-to-Text", subtitle: "Microphone input", icon: Mic },
      { key: "musicModel", label: "Music", subtitle: "Score & ambience", icon: Music },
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

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="settings-title"
      className="modal w-[calc(100%-1.5rem)]! max-w-2xl overflow-visible! rounded-2xl! border-zinc-700/80! bg-zinc-950!">
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-1.75rem)] flex-col overflow-hidden rounded-2xl">
        <header className="flex shrink-0 items-start gap-3 border-b border-amber-200/10 bg-linear-to-br from-amber-400/10 via-zinc-900 to-zinc-950 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-400/25 bg-amber-400/10 text-amber-200 shadow-lg shadow-amber-950/30">
            <SlidersHorizontal size={19} strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-300/90">LiteDnD · Preferences</p>
            <h2 id="settings-title" className="mt-1 font-serif text-3xl leading-none text-stone-50">Settings</h2>
            <p className="mt-2 text-sm text-zinc-400">Choose how the world sounds, looks, and tells its story.</p>
          </div>
          <button type="button" onClick={onClose} className="icon-button text-zinc-400" aria-label="Close settings"><X size={17} aria-hidden="true" /></button>
        </header>

        <div data-settings-scroll className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/65 px-3.5 py-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="settings-api-key" className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <KeyRound size={15} strokeWidth={1.8} className="text-amber-300" aria-hidden="true" /> API Key
              </label>
              <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[10px] font-medium text-zinc-400">Stored in this browser</span>
            </div>
            <input id="settings-api-key" className="field w-full min-w-0 border-zinc-800! bg-zinc-950/80! text-sm" type="password"
              value={key} onChange={(event) => setKey(event.target.value)} placeholder="Paste your Google AI Studio API key" autoComplete="off" spellCheck={false} />
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Get a key in <a className="text-amber-300 underline underline-offset-4" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.
              {" "}Your browser sends it directly to Google. Nano Banana 3 requires a paid-tier key.
            </p>
          </section>

          {modelGroups.map(({ title, description, fields }) => (
            <section key={title} aria-label={title} className="border-t border-zinc-800 pt-4">
              <h3 className="font-serif text-xl leading-tight text-stone-50">{title}</h3>
              <p className="mb-3 mt-1 text-xs leading-relaxed text-zinc-400">{description}</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {fields.map(({ key: field, label, subtitle, icon }) => (
                  <ModelPicker key={field} label={label} subtitle={subtitle} icon={icon}
                    value={draft[field]} options={MODEL_CATALOG[field]}
                    onChange={(value) => {
                      setDraft((current) => ({ ...current, [field]: value }));
                      setError("");
                    }} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <footer className="shrink-0 space-y-3 border-t border-zinc-800 bg-zinc-900/85 px-4 py-3 sm:px-6">
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" className="button border-transparent! text-zinc-300" onClick={() => {
              setDraft({ ...DEFAULT_MODEL_CONFIG });
              setError("");
            }}><RotateCcw size={14} aria-hidden="true" /> Reset defaults</button>
            <button type="submit" className="button button-primary px-4!">Save settings</button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
