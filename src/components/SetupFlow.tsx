"use client";

import { ArrowLeft, ArrowRight, Feather } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ImportSaveButton } from "./ImportSaveButton";
import { SetupPromptTools } from "./SetupPromptTools";
import { SetupPortrait } from "./SetupPortrait";
import type { CharacterSuggestion, SetupPromptKind, SetupReferences, SetupRevision } from "@/lib/geminiClient";
import type { CharacterSetupProperties } from "@/lib/types";

const characterFields = [
  ["name", "Name", "Ari Vance"],
  ["gender", "Gender", "Non-binary, Female, Male"],
  ["age", "Age", "28"],
  ["height", "Height", "5'10\" / 178 cm"],
  ["weight", "Weight", "160 lb / 73 kg"],
] as const;

export function SetupFlow({ hasKey, locked, onSettings, onBegin, onImport, onImprove, onSearch, onGeneratePortrait, onCharacterSuggestions }: {
  hasKey: boolean;
  locked: boolean;
  onSettings: () => void;
  onBegin: (worldPrompt: string, characterPrompt: string, properties: CharacterSetupProperties, portrait?: string) => Promise<void>;
  onGeneratePortrait: (worldPrompt: string, characterPrompt: string) => Promise<string>;
  onImport: (file: File) => Promise<void>;
  onImprove: (kind: SetupPromptKind, draft: string, world?: string, instruction?: string, characterProperties?: CharacterSetupProperties) => Promise<SetupRevision>;
  onSearch: (query: string) => Promise<SetupReferences | null>;
  onCharacterSuggestions: (world: string, previousLabels?: string[]) => Promise<CharacterSuggestion[]>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [world, setWorld] = useState("");
  const [character, setCharacter] = useState("");
  const [properties, setProperties] = useState<CharacterSetupProperties>({});
  const [portrait, setPortrait] = useState<string>();
  const [suggestions, setSuggestions] = useState<{
    world: string;
    status: "loading" | "ready" | "failed";
    pills?: CharacterSuggestion[];
  }>();
  const isWorld = step === 1;
  const kind = isWorld ? "world" : "character";
  const draft = isWorld ? world : character;
  const setDraft = isWorld ? setWorld : setCharacter;
  const profile: CharacterSetupProperties = {};
  const details = characterFields.flatMap(([key, label]) => {
    const value = properties[key]?.trim();
    if (!value) return [];
    profile[key] = value;
    return [label + ": " + value];
  }).join("\n");
  const characterPrompt = [details, character.trim()].filter(Boolean).join("\n\n");
  const worldPrompt = world.trim();
  const currentSuggestions = suggestions?.world === worldPrompt && hasKey ? suggestions : undefined;

  async function loadSuggestions(refresh = false) {
    if (!hasKey || !worldPrompt || currentSuggestions?.status === "loading" || (!refresh && currentSuggestions?.status === "ready")) return;
    const previous = currentSuggestions?.pills;
    const pending = { world: worldPrompt, status: "loading" as const, pills: previous };
    setSuggestions(pending);
    try {
      const pills = await onCharacterSuggestions(worldPrompt, previous?.map(({ label }) => label));
      setSuggestions((current) => current === pending ? { world: worldPrompt, status: "ready", pills } : current);
    } catch {
      setSuggestions((current) => current === pending ? { world: worldPrompt, status: "failed" } : current);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (isWorld && worldPrompt) {
      setStep(2);
      void loadSuggestions();
    }
    else if (!isWorld && characterPrompt) {
      if (!hasKey) onSettings();
      else void onBegin(world.trim(), characterPrompt, profile, portrait);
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
        {!isWorld && <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-6">
          {characterFields.map(([key, label, placeholder]) => <label key={key}
            className={`space-y-1 text-sm font-medium text-stone-300 ${key === "name" ? "col-span-2 sm:col-span-3" : key === "gender" ? "sm:col-span-3" : "sm:col-span-2"}`}>
            <span>{label}</span>
            <input className="field block w-full min-w-0 text-sm" value={properties[key] ?? ""} placeholder={placeholder}
              onChange={(event) => setProperties({ ...properties, [key]: event.target.value })} />
          </label>)}
        </div>}
        {!isWorld && <label htmlFor="setup-draft" className="mt-4 block text-sm font-medium text-stone-300">Character description</label>}
        <textarea key={step} id="setup-draft" aria-label={isWorld ? "World Settings" : "Character description"} aria-describedby="setup-prompt" rows={isWorld ? 6 : 4}
          className={`field block w-full resize-y leading-relaxed placeholder:text-stone-400 ${isWorld ? "mt-6" : "mt-1"}`}
          placeholder={isWorld ? "A harbor city where the bells ring only at low tide…" : "A courier returning home with a letter they never opened…"}
          value={draft} onChange={(event) => setDraft(event.target.value)} />
        {!isWorld && <SetupPortrait portrait={portrait} onChange={setPortrait} locked={locked} canGenerate={Boolean(characterPrompt)}
          onGenerate={async () => {
            if (!hasKey) { onSettings(); return; }
            return onGeneratePortrait(world.trim(), characterPrompt);
          }} />}
        <SetupPromptTools key={kind} kind={kind} draft={draft} setDraft={setDraft} hasKey={hasKey} onSettings={onSettings}
          customSuggestions={isWorld ? undefined : currentSuggestions?.pills}
          suggestionStatus={isWorld ? undefined : currentSuggestions?.status}
          onRefreshSuggestions={!isWorld && hasKey ? () => void loadSuggestions(true) : undefined}
          onImprove={(instruction) => onImprove(kind, draft, world, instruction, isWorld ? undefined : profile)} onSearch={onSearch} />
        <div className="mt-4 flex items-center justify-between gap-3">
          {!isWorld && <button className="button" type="button" disabled={locked} onClick={() => setStep(1)}><ArrowLeft size={16} /> Back</button>}
          <button type="submit" className="button button-primary ml-auto" disabled={locked || !(isWorld ? world.trim() : characterPrompt)}>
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
