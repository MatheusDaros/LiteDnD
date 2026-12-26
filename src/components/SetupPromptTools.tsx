"use client";

import { Plus, RotateCw } from "lucide-react";
import type { CharacterSuggestion, SetupPromptKind } from "@/lib/geminiClient";

const suggestions = {
  world: [
    ["Flooded city", "Setting: A city built across flooded streets where boats are the only way between neighborhoods."],
    ["Quiet dread", "Tone: Grounded and uneasy; leave room for small acts of kindness amid the tension."],
    ["Rival guilds", "Conflict: Two guilds claim the right to control a newly opened trade route."],
    ["Last ferry", "Opening: The last ferry is about to leave when someone asks for help finding a missing passenger."],
  ],
  character: [
    ["Exiled courier", "Background: I carried messages for a powerful household before being driven out for opening the wrong letter."],
    ["Pay a debt", "Motivation: I want to repay the person who helped me disappear before they come to collect."],
    ["Old friend", "Connection: An old friend in the city knows my real name and why I left."],
    ["Broken promise", "Complication: I once promised never to return here, and someone is still counting on me to keep that promise."],
  ],
} as const;

export function SetupPromptTools({ kind, draft, setDraft, disabled = false, customSuggestions, suggestionStatus, onRefreshSuggestions }: {
  kind: SetupPromptKind;
  draft: string;
  setDraft: (text: string) => void;
  disabled?: boolean;
  customSuggestions?: CharacterSuggestion[];
  suggestionStatus?: "loading" | "ready" | "failed";
  onRefreshSuggestions?: () => void;
}) {
  const pills = customSuggestions ?? suggestions[kind].map(([label, snippet]) => ({ label, snippet }));

  function append(text: string) {
    setDraft([draft.trimEnd(), text].filter(Boolean).join("\n\n"));
  }

  return (
    <section className="space-y-2" aria-label="Prompt suggestions">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-stone-400">{customSuggestions ? "Add from your world" : "Add to draft"}</span>
        {pills.map(({ label, snippet }) => <button key={label} className="vector max-w-full rounded-full! px-2.5! py-1! text-xs! [overflow-wrap:anywhere]" type="button"
          disabled={disabled || draft.includes(snippet)} onClick={() => append(snippet)}><Plus size={12} aria-hidden="true" /> {label}</button>)}
        {onRefreshSuggestions && <button type="button" className="subtle-button inline-flex items-center gap-1 px-1 text-xs"
          disabled={disabled || suggestionStatus === "loading"} onClick={onRefreshSuggestions}>
          <RotateCw size={12} aria-hidden="true" /> Refresh
        </button>}
      </div>
      {suggestionStatus === "loading" && <p role="status" className="text-xs text-stone-400">Finding ideas for your world…</p>}
      {suggestionStatus === "failed" && <p role="status" className="text-xs text-stone-400">World suggestions are unavailable. Showing starter ideas.</p>}
    </section>
  );
}
