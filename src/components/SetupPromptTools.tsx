"use client";

import { BookOpen, Plus, RotateCw, Search, Sparkles } from "lucide-react";
import { useState } from "react";
import type { CharacterSuggestion, SetupPromptKind, SetupReferences, SetupRevision } from "@/lib/geminiClient";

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

export function SetupPromptTools({ kind, draft, hasKey, setDraft, onSettings, onImprove, onSearch, customSuggestions, suggestionStatus, onRefreshSuggestions }: {
  kind: SetupPromptKind;
  draft: string;
  hasKey: boolean;
  setDraft: (text: string) => void;
  onSettings: () => void;
  onImprove: (instruction?: string) => Promise<SetupRevision>;
  onSearch: (query: string) => Promise<SetupReferences | null>;
  customSuggestions?: CharacterSuggestion[];
  suggestionStatus?: "loading" | "ready" | "failed";
  onRefreshSuggestions?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [improveOpen, setImproveOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [pending, setPending] = useState<"improve" | "search" | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState<SetupRevision | null>(null);
  const [references, setReferences] = useState<SetupReferences | null>(null);
  const isCharacter = kind === "character";
  const canImprove = Boolean(draft.trim() || (isCharacter && instruction.trim()));
  const pills = customSuggestions ?? suggestions[kind].map(([label, snippet]) => ({ label, snippet }));

  function append(text: string) {
    setDraft([draft.trimEnd(), text].filter(Boolean).join("\n\n"));
  }

  async function improve() {
    if (!canImprove || pending) return;
    if (!hasKey) return onSettings();
    setPending("improve");
    setRevision(null);
    setError("");
    try { setRevision(await onImprove(instruction.trim() || undefined)); }
    catch { setError("The draft could not be improved. Check your AI settings or try again."); }
    finally { setPending(null); }
  }

  function applyRevision(text: string, appendToDraft: boolean) {
    if (appendToDraft) append(text);
    else setDraft(text);
    setRevision(null);
    setInstruction("");
    setImproveOpen(false);
  }

  async function search() {
    if (!query.trim() || pending) return;
    if (!hasKey) return onSettings();
    setPending("search");
    setReferences(null);
    setError("");
    try {
      const result = await onSearch(query.trim());
      setReferences(result);
      if (!result) setError("No sourced references were returned. Try a more specific topic.");
    } catch { setError("Google Search could not return references. Check that your mechanics model supports Google Search."); }
    finally { setPending(null); }
  }

  return (
    <section className="mt-4 space-y-3" aria-label="Prompt workshop">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-stone-400">{customSuggestions ? "World suggestions" : "Suggestions"}</span>
        {pills.map(({ label, snippet }) => <button key={label} className="vector rounded-full! px-2.5! py-1! text-xs!" type="button"
          disabled={draft.includes(snippet)} onClick={() => append(snippet)}><Plus size={12} aria-hidden="true" /> {label}</button>)}
        {onRefreshSuggestions && <button type="button" className="subtle-button inline-flex items-center gap-1 px-1 text-xs"
          disabled={suggestionStatus === "loading"} onClick={onRefreshSuggestions}>
          <RotateCw size={12} aria-hidden="true" /> Refresh
        </button>}
      </div>
      {suggestionStatus === "loading" && <p role="status" className="text-xs text-stone-400">Finding ideas for your world…</p>}
      {suggestionStatus === "failed" && <p role="status" className="text-xs text-stone-400">World suggestions are unavailable. Showing starter ideas.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button" aria-expanded={improveOpen} aria-controls="setup-improve-panel"
          disabled={Boolean(pending) || (!isCharacter && !improveOpen && !draft.trim())} onClick={() => setImproveOpen(!improveOpen)}>
          <Sparkles size={15} className="accent" aria-hidden="true" /> Improve with AI
        </button>
        <button type="button" className="button" aria-expanded={searchOpen} onClick={() => setSearchOpen(!searchOpen)}>
          <Search size={15} aria-hidden="true" /> Search references
        </button>
      </div>
      {improveOpen && <div id="setup-improve-panel" className="journal-card space-y-2">
        <label className="block text-sm font-medium" htmlFor="setup-improve-instruction">Revision instructions <span className="text-xs text-stone-400">(optional)</span></label>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <input id="setup-improve-instruction" className="field w-full min-w-0 text-sm" value={instruction}
            disabled={pending === "improve"} onChange={(event) => setInstruction(event.target.value)}
            placeholder="Optional: e.g., make it medieval, darker tone, or pull in 1920s Chicago dock details…"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void improve();
              }
            }} />
          <button type="button" className="button button-primary shrink-0" disabled={!canImprove || Boolean(pending)} onClick={() => void improve()}>
            {pending === "improve" ? "Improving…" : "Improve"}
          </button>
        </div>
        <p className="text-xs text-stone-400">{isCharacter
          ? "Leave blank to polish your draft, or ask for something to add, like a secret or a rival. Research requests may use Google Search."
          : "Leave blank for a general polish. Requests for real-world details may use Google Search."}</p>
        {revision && <div className="space-y-2 border-t border-stone-700 pt-2">
          <h3 className="text-sm font-semibold">Suggested revision</h3>
          <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm text-stone-300">{revision.text}</p>
          {revision.sources.length > 0 && <ul aria-label="Web sources" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {revision.sources.map(({ title, url }) => <li key={url}><a className="text-amber-200 underline underline-offset-2" href={url} target="_blank" rel="noreferrer">{title}</a></li>)}
          </ul>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button button-primary" onClick={() => applyRevision(revision.text, false)}>{isCharacter ? "Replace draft" : "Apply"}</button>
            {isCharacter && <button type="button" className="button" onClick={() => applyRevision(revision.text, true)}>Append to draft</button>}
            <button type="button" className="button" onClick={() => setRevision(null)}>Discard</button>
          </div>
        </div>}
      </div>}
      {searchOpen && <div className="journal-card space-y-2">
        <label className="block text-sm font-medium" htmlFor="setup-reference-query">Reference topic</label>
        <div className="flex gap-2">
          <input id="setup-reference-query" className="field min-w-0 flex-1 text-sm" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder={kind === "world" ? "e.g., medieval tidal mills" : "e.g., duties of a harbor pilot"}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void search();
              }
            }} />
          <button type="button" className="button shrink-0" disabled={!query.trim() || Boolean(pending)} onClick={() => void search()}>
            {pending === "search" ? "Searching…" : "Search"}
          </button>
        </div>
        <p className="text-xs text-stone-400">Google Search receives the topic, not your setup draft.</p>
        {references && <div className="space-y-2 border-t border-stone-700 pt-2">
          <p className="whitespace-pre-wrap text-sm text-stone-300">{references.summary}</p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {references.sources.map(({ title, url }) => <li key={url}><a className="text-amber-200 underline underline-offset-2" href={url} target="_blank" rel="noreferrer">{title}</a></li>)}
          </ul>
          <button type="button" className="button" onClick={() => {
            append("Research notes (optional inspiration):\n" + references.summary + "\nSources:\n" +
              references.sources.map(({ title, url }) => "- " + title + ": " + url).join("\n"));
            setReferences(null);
          }}><BookOpen size={14} aria-hidden="true" /> Add references to prompt</button>
        </div>}
      </div>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </section>
  );
}
