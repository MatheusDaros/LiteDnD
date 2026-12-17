"use client";

import { ArrowLeft, ArrowRight, Feather } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ImportSaveButton } from "./ImportSaveButton";
import { SetupPromptTools } from "./SetupPromptTools";
import { SetupPortrait } from "./SetupPortrait";
import type { SetupPromptKind, SetupReferences, SetupRevision } from "@/lib/geminiClient";

export function SetupFlow({ hasKey, locked, onSettings, onBegin, onImport, onImprove, onSearch, onGeneratePortrait }: {
  hasKey: boolean;
  locked: boolean;
  onSettings: () => void;
  onBegin: (worldPrompt: string, characterPrompt: string, portrait?: string) => Promise<void>;
  onGeneratePortrait: (worldPrompt: string, characterPrompt: string) => Promise<string>;
  onImport: (file: File) => Promise<void>;
  onImprove: (kind: SetupPromptKind, draft: string, world?: string, instruction?: string) => Promise<SetupRevision>;
  onSearch: (query: string) => Promise<SetupReferences | null>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [world, setWorld] = useState("");
  const [character, setCharacter] = useState("");
  const [portrait, setPortrait] = useState<string>();
  const isWorld = step === 1;
  const kind = isWorld ? "world" : "character";
  const draft = isWorld ? world : character;
  const setDraft = isWorld ? setWorld : setCharacter;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (isWorld && world.trim()) setStep(2);
    else if (!isWorld && character.trim()) {
      if (!hasKey) onSettings();
      else void onBegin(world.trim(), character.trim(), portrait);
    }
  }

  return (
    <main className={`mx-auto flex w-full max-w-2xl flex-1 items-center px-5 py-10 sm:px-8 ${isWorld ? "sm:py-20" : "sm:py-10"}`}>
      <form onSubmit={submit} className="w-full">
        <p className="eyebrow mb-5"><Feather aria-hidden="true" size={15} /> A new story <span className="rounded-full border border-stone-700 px-2 py-1 text-stone-300">Step {step} of 2</span></p>
        <h1 className="font-serif text-4xl tracking-tight sm:text-6xl">{isWorld ? "World Settings" : "Character Setup"}</h1>
        <p id="setup-prompt" className="mt-4 max-w-lg text-stone-300 sm:min-h-12">
          {isWorld ? "Where does the story take place? Describe the setting, the tone, and what makes this world yours." : "Who will you play? Describe your character in your own words."}
        </p>
        <textarea key={step} aria-label={isWorld ? "World Settings" : "Character Setup"} aria-describedby="setup-prompt" rows={isWorld ? 6 : 5}
          className="field mt-6 block w-full resize-y leading-relaxed placeholder:text-stone-400"
          placeholder={isWorld ? "A harbor city where the bells ring only at low tide…" : "A courier returning home with a letter they never opened…"}
          value={draft} onChange={(event) => setDraft(event.target.value)} />
        {!isWorld && <SetupPortrait portrait={portrait} onChange={setPortrait} locked={locked} canGenerate={Boolean(character.trim())}
          onGenerate={async () => {
            if (!hasKey) { onSettings(); return; }
            return onGeneratePortrait(world.trim(), character.trim());
          }} />}
        <SetupPromptTools key={kind} kind={kind} draft={draft} setDraft={setDraft} hasKey={hasKey} onSettings={onSettings}
          onImprove={(instruction) => onImprove(kind, draft, world, instruction)} onSearch={onSearch} />
        <div className="mt-4 flex items-center justify-between gap-3">
          {!isWorld && <button className="button" type="button" disabled={locked} onClick={() => setStep(1)}><ArrowLeft size={16} /> Back</button>}
          <button type="submit" className="button button-primary ml-auto" disabled={locked || !(isWorld ? world : character).trim()}>
            {isWorld ? "Next" : locked ? "Please wait…" : "Begin Story"} <ArrowRight size={16} />
          </button>
        </div>
        {!hasKey && <p className="mt-6 text-sm text-stone-400">To play, <button type="button" className="accent underline underline-offset-4" onClick={onSettings}>add a Google AI Studio key</button>.</p>}
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-stone-800 pt-4 text-sm text-stone-400">
          <span>Already have a campaign file?</span>
          <ImportSaveButton onImport={onImport} disabled={locked} />
        </div>
      </form>
    </main>
  );
}
