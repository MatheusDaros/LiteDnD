"use client";

import { ArrowLeft, ArrowRight, Feather } from "lucide-react";
import { useState } from "react";
import { ImportSaveButton } from "./ImportSaveButton";
import { SetupAssistantChat, type SetupSnapshot } from "./SetupAssistantChat";
import { SetupPromptTools } from "./SetupPromptTools";
import { SetupPortrait } from "./SetupPortrait";
import type {
  CharacterSuggestion,
  SetupAssistantChatMessage,
  SetupAssistantResult,
  SetupPromptKind,
} from "@/lib/geminiClient";
import type { CharacterSetupProperties } from "@/lib/types";

const characterFields = [
  ["name", "Name", "Ari Vance"],
  ["gender", "Gender", "Non-binary, Female, Male"],
  ["age", "Age", "28"],
  ["height", "Height", "5'10\" / 178 cm"],
  ["weight", "Weight", "160 lb / 73 kg"],
] as const;

export function SetupFlow({ hasKey, locked, onSettings, onBegin, onImport, onAssistant, onGeneratePortrait, onCharacterSuggestions }: {
  hasKey: boolean;
  locked: boolean;
  onSettings: () => void;
  onBegin: (worldPrompt: string, characterPrompt: string, properties: CharacterSetupProperties, portrait?: string) => Promise<void>;
  onGeneratePortrait: (worldPrompt: string, characterPrompt: string) => Promise<string>;
  onImport: (file: File) => Promise<void>;
  onAssistant: (kind: SetupPromptKind, input: {
    instruction: string;
    history: SetupAssistantChatMessage[];
    draft: string;
    world?: string;
    characterProperties?: CharacterSetupProperties;
  }) => Promise<SetupAssistantResult>;
  onCharacterSuggestions: (world: string, previousLabels?: string[]) => Promise<CharacterSuggestion[]>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [world, setWorld] = useState("");
  const [character, setCharacter] = useState("");
  const [properties, setProperties] = useState<CharacterSetupProperties>({});
  const [portrait, setPortrait] = useState<string>();
  const [assistantBusy, setAssistantBusy] = useState(false);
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
  const busy = locked || assistantBusy;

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

  function advance() {
    if (busy) return;
    if (isWorld && worldPrompt) {
      setStep(2);
      void loadSuggestions();
    } else if (!isWorld && characterPrompt) {
      if (!hasKey) onSettings();
      else void onBegin(world.trim(), characterPrompt, profile, portrait);
    }
  }

  function applyAssistantResult(result: SetupAssistantResult) {
    if (result.draftChanged) setDraft(result.draft);
    if (!isWorld && result.characterProperties) {
      setProperties((current) => ({ ...current, ...result.characterProperties }));
    }
  }

  function restoreSnapshot(snapshot: SetupSnapshot) {
    setDraft(snapshot.draft);
    if (!isWorld) setProperties(snapshot.properties);
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-5 py-8 sm:px-8 lg:py-12">
      <div className="w-full">
        <div className="max-w-3xl">
          <p className="eyebrow mb-5"><Feather aria-hidden="true" size={15} /> A new story <span className="rounded-full border border-stone-700 px-2 py-1 text-stone-300">Step {step} of 2</span></p>
          <h1 className="font-serif text-4xl tracking-tight sm:text-6xl">{isWorld ? "World Settings" : "Character Setup"}</h1>
          <p id="setup-prompt" className="mt-4 max-w-2xl leading-relaxed text-stone-300">
            {isWorld
              ? "Write the setting yourself, or chat with the assistant to shape it through references, tone, genre, and lore."
              : "Write the character yourself, or chat with the assistant to revise their concept, nature, personality, body, and ties to the world."}
          </p>
        </div>

        <div className="mt-8 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)]">
          <section className="journal-card space-y-4" aria-label={isWorld ? "World draft" : "Character draft"}>
            {!isWorld && <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              {characterFields.map(([key, label, placeholder]) => <label key={key}
                className={`space-y-1 text-sm font-medium text-stone-300 ${key === "name" ? "col-span-2 sm:col-span-3" : key === "gender" ? "sm:col-span-3" : "sm:col-span-2"}`}>
                <span>{label}</span>
                <input className="field block w-full min-w-0 text-sm" value={properties[key] ?? ""} placeholder={placeholder} disabled={busy}
                  onChange={(event) => setProperties({ ...properties, [key]: event.target.value })} />
              </label>)}
            </div>}
            <div className="flex flex-wrap items-end justify-between gap-2">
              <label htmlFor="setup-draft" className="block text-sm font-medium text-stone-300">{isWorld ? "World description" : "Character description"}</label>
              <span className="text-xs text-stone-500">Editable manually — AI changes appear here</span>
            </div>
            <textarea key={step} id="setup-draft" aria-describedby="setup-prompt" rows={isWorld ? 10 : 8}
              className="field block min-h-48 w-full resize-y leading-relaxed placeholder:text-stone-500 disabled:opacity-70"
              placeholder={isWorld ? "A harbor city where the bells ring only at low tide…" : "A courier returning home with a letter they never opened…"}
              value={draft} disabled={busy} onChange={(event) => setDraft(event.target.value)} />
            <SetupPromptTools key={kind} kind={kind} draft={draft} setDraft={setDraft} disabled={busy}
              customSuggestions={isWorld ? undefined : currentSuggestions?.pills}
              suggestionStatus={isWorld ? undefined : currentSuggestions?.status}
              onRefreshSuggestions={!isWorld && hasKey ? () => void loadSuggestions(true) : undefined} />
            {!isWorld && <SetupPortrait portrait={portrait} onChange={setPortrait} locked={busy} canGenerate={Boolean(characterPrompt)}
              onGenerate={async () => {
                if (!hasKey) { onSettings(); return; }
                return onGeneratePortrait(world.trim(), characterPrompt);
              }} />}
          </section>

          <SetupAssistantChat kind={kind} draft={draft} properties={isWorld ? {} : profile} hasKey={hasKey} disabled={busy} onSettings={onSettings}
            onBusyChange={setAssistantBusy} onApply={applyAssistantResult} onRestore={restoreSnapshot}
            onSubmit={(instruction, history) => onAssistant(kind, {
              instruction,
              history,
              draft,
              world: worldPrompt,
              characterProperties: isWorld ? undefined : profile,
            })} />
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          {!isWorld && <button className="button" type="button" disabled={busy} onClick={() => setStep(1)}><ArrowLeft size={16} /> Back</button>}
          <button type="button" className="button button-primary ml-auto" disabled={busy || !(isWorld ? worldPrompt : characterPrompt)} onClick={advance}>
            {isWorld ? "Next" : locked ? "Please wait…" : "Begin Story"} <ArrowRight size={16} />
          </button>
        </div>
        {!hasKey && <p className="mt-6 text-sm text-stone-400">To play, <button type="button" className="accent underline underline-offset-4" onClick={onSettings}>add a Google AI Studio key</button>.</p>}
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-stone-800 pt-4 text-sm text-stone-400">
          <span>Already have a campaign file?</span>
          <ImportSaveButton onImport={onImport} disabled={locked} />
        </div>
      </div>
    </main>
  );
}
