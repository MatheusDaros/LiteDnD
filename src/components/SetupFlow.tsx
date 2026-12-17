"use client";

import { ArrowLeft, ArrowRight, Feather } from "lucide-react";
import { useState, type FormEvent } from "react";

export function SetupFlow({ hasKey, onSettings, onBegin }: {
  hasKey: boolean;
  onSettings: () => void;
  onBegin: (worldPrompt: string, characterPrompt: string) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [world, setWorld] = useState("");
  const [character, setCharacter] = useState("");
  const isWorld = step === 1;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isWorld && world.trim()) setStep(2);
    else if (!isWorld && character.trim()) {
      if (!hasKey) onSettings();
      else onBegin(world.trim(), character.trim());
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 items-center px-5 py-12 sm:px-8 sm:py-20">
      <form onSubmit={submit} className="w-full">
        <p className="eyebrow mb-5"><Feather aria-hidden="true" size={15} /> A new story <span className="text-stone-500">/ {step} of 2</span></p>
        <h1 className="font-serif text-4xl tracking-tight sm:text-6xl">{isWorld ? "World Settings" : "Character Setup"}</h1>
        <p className="mt-4 max-w-lg text-stone-400">
          {isWorld ? "Where does the story take place? Describe the setting, the tone, and what makes this world yours." : "Who will you play? Describe your character in your own words."}
        </p>
        <textarea key={step} aria-label={isWorld ? "World Settings" : "Character Setup"} rows={6}
          className="field mt-8 w-full resize-y leading-relaxed"
          placeholder={isWorld ? "A harbor city where the bells ring only at low tide…" : "A courier returning home with a letter they never opened…"}
          value={isWorld ? world : character} onChange={(event) => (isWorld ? setWorld : setCharacter)(event.target.value)} />
        <div className="mt-4 flex items-center justify-between gap-3">
          {!isWorld && <button className="button" type="button" onClick={() => setStep(1)}><ArrowLeft size={16} /> Back</button>}
          <button type="submit" className="button button-primary ml-auto" disabled={!(isWorld ? world : character).trim()}>
            {isWorld ? "Next" : "Begin Story"} <ArrowRight size={16} />
          </button>
        </div>
        {!hasKey && <p className="mt-6 text-sm text-stone-400">To play, <button type="button" className="accent underline underline-offset-4" onClick={onSettings}>add a Google AI Studio key</button>.</p>}
      </form>
    </main>
  );
}
