"use client";

import { ArrowUp, Bot, LoaderCircle, RotateCcw, RotateCw, Search, Sparkles, User } from "lucide-react";
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import type { SetupAssistantChatMessage, SetupAssistantProgress, SetupAssistantResult, SetupPromptKind } from "@/lib/geminiClient";
import { sampleSetupExamples } from "@/lib/setupExamples";
import type { AssistantMessage, SetupChats, SetupGenderSource, SetupInputs } from "@/lib/setupDraft";
import type { CharacterSetupProperties } from "@/lib/types";

export type SetupSnapshot = {
  draft: string;
  properties: CharacterSetupProperties;
  genderSource?: SetupGenderSource;
};

type UndoRecord = {
  before: SetupSnapshot;
  after: SetupSnapshot;
};

function sameProperties(left: CharacterSetupProperties, right: CharacterSetupProperties): boolean {
  return ["name", "gender", "age", "height", "weight"].every((key) => {
    const property = key as keyof CharacterSetupProperties;
    return (left[property] ?? "") === (right[property] ?? "");
  });
}

export function SetupAssistantChat({ kind, draft, properties, genderSource, hasKey, disabled, chats, onChatsChange: setChats, inputs, onInputsChange: setInputs, onSettings, onSubmit, onApply, onRestore, onBusyChange }: {
  kind: SetupPromptKind;
  draft: string;
  properties: CharacterSetupProperties;
  genderSource?: SetupGenderSource;
  hasKey: boolean;
  disabled: boolean;
  chats: SetupChats;
  onChatsChange: Dispatch<SetStateAction<SetupChats>>;
  inputs: SetupInputs;
  onInputsChange: Dispatch<SetStateAction<SetupInputs>>;
  onSettings: () => void;
  onSubmit: (instruction: string, history: SetupAssistantChatMessage[], onProgress: (progress: SetupAssistantProgress) => void) => Promise<SetupAssistantResult>;
  onApply: (result: SetupAssistantResult) => void;
  onRestore: (snapshot: SetupSnapshot) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [undoSnapshots, setUndoSnapshots] = useState<Partial<Record<SetupPromptKind, UndoRecord>>>({});
  const [exampleState, setExampleState] = useState(() => ({
    kind,
    choices: {
      world: sampleSetupExamples("world"),
      character: sampleSetupExamples("character"),
    } as Record<SetupPromptKind, string[]>,
  }));
  if (exampleState.kind !== kind) {
    setExampleState((current) => ({
      kind,
      choices: { ...current.choices, [kind]: sampleSetupExamples(kind) },
    }));
  }
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<SetupAssistantProgress>();
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const messages = chats[kind];
  const input = inputs[kind];
  const undoRecord = undoSnapshots[kind] ?? null;
  const canUndo = Boolean(undoRecord && draft === undoRecord.after.draft && (kind === "world" ||
    (sameProperties(properties, undoRecord.after.properties) && genderSource === undoRecord.after.genderSource)));
  const busy = pending || disabled;

  function setInput(value: string) {
    setInputs((current) => ({ ...current, [kind]: value }));
  }

  function setMessages(update: (current: AssistantMessage[]) => AssistantMessage[]) {
    setChats((current) => ({ ...current, [kind]: update(current[kind]) }));
  }

  useEffect(() => {
    // Scroll only the chat itself: scrollIntoView would also drag the page past the step heading.
    const log = logRef.current;
    if (log && (messages.length || pending)) log.scrollTop = log.scrollHeight;
  }, [messages, pending]);

  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [pending]);

  function recycleExamples() {
    setExampleState((current) => ({
      ...current,
      choices: { ...current.choices, [kind]: sampleSetupExamples(kind) },
    }));
  }

  function setBusy(value: boolean) {
    setPending(value);
    onBusyChange(value);
  }

  async function send(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const instruction = input.trim();
    if (!instruction || busy) return;
    if (!hasKey) {
      onSettings();
      return;
    }
    const snapshot = { draft, properties: { ...properties }, genderSource };
    const history = messages.map(({ role, text }) => ({ role, text }));
    setMessages((current) => [...current, { id: crypto.randomUUID(), role: "user", text: instruction }]);
    setInput("");
    setError("");
    setProgress({ stage: "planning", message: "Understanding the request…" });
    setElapsed(0);
    setBusy(true);
    try {
      const result = await onSubmit(instruction, history, setProgress);
      setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: "assistant",
        text: result.reply,
        usedWebSearch: result.usedWebSearch,
        draftChanged: result.draftChanged,
        searchQuery: result.searchQuery,
        sources: result.sources,
      }]);
      if (result.draftChanged || Object.keys(result.characterProperties ?? {}).length) {
        const nextGenderSource = result.characterProperties?.gender !== undefined && genderSource !== "player"
          ? "assistant" : genderSource;
        setUndoSnapshots((current) => ({ ...current, [kind]: {
          before: snapshot,
          after: {
            draft: result.draftChanged ? result.draft : draft,
            properties: {
              ...properties,
              ...result.characterProperties,
              ...(genderSource === "player" ? { gender: properties.gender } : {}),
            },
            genderSource: nextGenderSource,
          },
        } }));
        onApply(result);
      }
    } catch {
      setError("The setup assistant could not answer. Check your AI settings or try again.");
    } finally {
      setProgress(undefined);
      setBusy(false);
    }
  }

  function undo() {
    if (!undoRecord || !canUndo || busy) return;
    onRestore(undoRecord.before);
    setUndoSnapshots((current) => ({ ...current, [kind]: undefined }));
  }

  return (
    <section className="journal-card flex flex-col self-start overflow-hidden p-0! lg:max-h-[38rem]" aria-label={kind === "world" ? "World setup assistant" : "Character setup assistant"}>
      <div className="px-4 pt-4">
        <p className="eyebrow"><Sparkles size={13} aria-hidden="true" /> Setup assistant</p>
        <h2 className="mt-2 font-serif text-2xl">{messages.length ? "What should change?" : kind === "world" ? "What world do you want?" : "Who do you want to play?"}</h2>
        {!hasKey && <p className="mt-2 text-sm leading-relaxed text-stone-400">
          The assistant needs a Google AI Studio key. <button type="button" className="accent underline underline-offset-4" onClick={onSettings}>Add key</button>, or write the draft yourself.
        </p>}
      </div>
      {(messages.length > 0 || pending) && <div ref={logRef} className="mt-3 max-h-72 min-h-0 space-y-4 overflow-y-auto border-t border-stone-700 px-4 py-4 lg:max-h-none lg:flex-1">
        {messages.map((message) => <div key={message.id} className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}>
          {message.role === "assistant" && <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-stone-700 bg-[#2b241c] text-amber-200"><Bot size={14} /></span>}
          <div className={`max-w-[85%] rounded-lg border px-3 py-2 text-sm leading-relaxed ${message.role === "user" ? "border-[#5d4931] bg-[#342818] text-amber-100" : "border-stone-700 bg-[#29231d] text-stone-200"}`}>
            <p className="whitespace-pre-wrap">{message.text}</p>
            {message.role === "assistant" && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-stone-400">
              {message.usedWebSearch ? <span className="inline-flex items-center gap-1 rounded-full border border-amber-200/20 px-2 py-0.5 text-amber-200"><Search size={11} /> Web search{message.searchQuery ? `: ${message.searchQuery}` : ""}</span>
                : !message.draftChanged && <span className="inline-flex items-center gap-1 rounded-full border border-stone-700 px-2 py-0.5"><Sparkles size={11} /> No draft change</span>}
              {message.draftChanged && <button type="button" className="subtle-button inline-flex items-center gap-1 text-amber-200!"
                onClick={() => document.getElementById("setup-draft")?.scrollIntoView({ block: "start" })}><Sparkles size={11} aria-hidden="true" /> Draft updated · View</button>}
            </div>}
            {message.sources?.length ? <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {message.sources.map(({ title, url }) => <li key={url}><a className="text-amber-200 underline underline-offset-2" href={url} target="_blank" rel="noreferrer">{title}</a></li>)}
            </ul> : null}
          </div>
          {message.role === "user" && <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-[#5d4931] bg-[#342818] text-amber-100"><User size={14} /></span>}
        </div>)}
        {pending && <div className="flex items-start gap-2 text-sm text-stone-400" role="status" aria-live="polite">
          <LoaderCircle className="mt-0.5 motion-safe:animate-spin" size={15} />
          <div className="min-w-0">
            <p>{progress?.message ?? "Thinking through the revision…"} <span className="text-xs text-stone-500">{elapsed}s</span></p>
            {progress?.detail && <p className="mt-1 text-xs leading-relaxed text-stone-500">{progress.detail}</p>}
          </div>
        </div>}
      </div>}
      {(canUndo || error) && <div className="flex flex-wrap items-center gap-2 border-t border-stone-700 px-4 py-2 text-xs">
        {canUndo && <button type="button" className="subtle-button inline-flex items-center gap-1" disabled={busy} onClick={undo}><RotateCcw size={12} /> Undo last AI edit</button>}
        {error && <p role="alert" className="text-rose-300">{error}</p>}
      </div>}
      <form onSubmit={(event) => void send(event)} className={messages.length || pending ? "border-t border-stone-700 p-3" : "p-3"}>
        <div className="rounded-2xl border border-stone-700/80 bg-[#1b1815] transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
          <textarea aria-label={`Ask the ${kind} assistant`} rows={messages.length ? 2 : 4} value={input} disabled={busy} onChange={(event) => setInput(event.target.value)}
            placeholder={kind === "world" ? messages.length ? "Make it darker, add a rival city…" : "A harbor city built over a drowned one, where magic comes with the tide…" : messages.length ? "Make her older, give her a secret…" : "A smuggler who can’t swim and owes the harbor queen a favor…"}
            className="block min-h-11 w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-sm leading-relaxed placeholder:text-stone-400 focus-visible:outline-none! disabled:opacity-60" />
          <div className="flex items-center justify-between gap-3 pb-2 pl-3.5 pr-2">
            <p className="text-xs leading-snug text-stone-500 max-sm:sr-only">
              Enter adds a new line · Send submits
            </p>
            <button type="submit" className="button button-primary ml-auto shrink-0 rounded-xl!" disabled={!input.trim() || busy}>
              {pending ? <LoaderCircle className="motion-safe:animate-spin" size={16} /> : <ArrowUp size={16} aria-hidden="true" />}
              <span>{messages.length ? "Send" : "Write it"}</span>
            </button>
          </div>
        </div>
      </form>
      {!messages.length && !pending && <div className="flex flex-wrap gap-1.5 px-3 pb-4">
        {exampleState.choices[kind].map((example) => <button key={example} type="button" className="vector rounded-xl! px-2.5! py-1.5! text-xs!" disabled={busy} onClick={() => setInput(example)}>{example}</button>)}
        <button type="button" className="subtle-button inline-flex items-center gap-1 px-1.5 py-1 text-xs" onClick={recycleExamples}>
          <RotateCw size={12} aria-hidden="true" /> More examples
        </button>
      </div>}
    </section>
  );
}
