"use client";

import { ArrowUp, Bot, LoaderCircle, RotateCcw, RotateCw, Search, Sparkles, User } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SetupAssistantChatMessage, SetupAssistantProgress, SetupAssistantResult, SetupPromptKind } from "@/lib/geminiClient";
import { sampleSetupExamples } from "@/lib/setupExamples";
import type { CharacterSetupProperties } from "@/lib/types";

type AssistantMessage = SetupAssistantChatMessage & {
  id: string;
  usedWebSearch?: boolean;
  draftChanged?: boolean;
  searchQuery?: string;
  sources?: { title: string; url: string }[];
};

export type SetupSnapshot = {
  draft: string;
  properties: CharacterSetupProperties;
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

export function SetupAssistantChat({ kind, draft, properties, hasKey, disabled, onSettings, onSubmit, onApply, onRestore, onBusyChange }: {
  kind: SetupPromptKind;
  draft: string;
  properties: CharacterSetupProperties;
  hasKey: boolean;
  disabled: boolean;
  onSettings: () => void;
  onSubmit: (instruction: string, history: SetupAssistantChatMessage[], onProgress: (progress: SetupAssistantProgress) => void) => Promise<SetupAssistantResult>;
  onApply: (result: SetupAssistantResult) => void;
  onRestore: (snapshot: SetupSnapshot) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [chats, setChats] = useState<Record<SetupPromptKind, AssistantMessage[]>>({ world: [], character: [] });
  const [undoSnapshots, setUndoSnapshots] = useState<Partial<Record<SetupPromptKind, UndoRecord>>>({});
  const [inputs, setInputs] = useState<Record<SetupPromptKind, string>>({ world: "", character: "" });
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
  const endRef = useRef<HTMLDivElement>(null);
  const messages = chats[kind];
  const input = inputs[kind];
  const undoRecord = undoSnapshots[kind] ?? null;
  const canUndo = Boolean(undoRecord && draft === undoRecord.after.draft && (kind === "world" || sameProperties(properties, undoRecord.after.properties)));
  const busy = pending || disabled;

  function setInput(value: string) {
    setInputs((current) => ({ ...current, [kind]: value }));
  }

  function setMessages(update: (current: AssistantMessage[]) => AssistantMessage[]) {
    setChats((current) => ({ ...current, [kind]: update(current[kind]) }));
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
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
    const snapshot = { draft, properties: { ...properties } };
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
        setUndoSnapshots((current) => ({ ...current, [kind]: {
          before: snapshot,
          after: {
            draft: result.draftChanged ? result.draft : draft,
            properties: { ...properties, ...result.characterProperties },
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
    <section className="journal-card flex h-[32rem] flex-col overflow-hidden p-0 lg:h-[36rem]" aria-label={kind === "world" ? "World setup assistant" : "Character setup assistant"}>
      <div className="border-b border-stone-700 px-4 py-3">
        <p className="eyebrow"><Sparkles size={13} aria-hidden="true" /> Setup assistant</p>
        <p className="mt-1 text-xs leading-relaxed text-stone-400">
          Chat with the AI to build or revise this {kind}. It searches the web only when a reference needs checking.
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!messages.length && <div className="space-y-3 text-sm text-stone-300">
          <div className="flex gap-3">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-stone-700 bg-[#2b241c] text-amber-200"><Bot size={14} /></span>
            <p className="rounded-lg border border-stone-700 bg-[#29231d] px-3 py-2 leading-relaxed">
              Describe what you want, or ask for a change. You can also edit the draft directly at any time.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 pl-10">
            {exampleState.choices[kind].map((example) => <button key={example} type="button" className="vector rounded-full! px-2.5! py-1! text-xs!" onClick={() => setInput(example)}>{example}</button>)}
            <button type="button" className="subtle-button inline-flex items-center gap-1 px-1.5 py-1 text-xs" onClick={recycleExamples}>
              <RotateCw size={12} aria-hidden="true" /> More examples
            </button>
          </div>
        </div>}
        {messages.map((message) => <div key={message.id} className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}>
          {message.role === "assistant" && <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border border-stone-700 bg-[#2b241c] text-amber-200"><Bot size={14} /></span>}
          <div className={`max-w-[85%] rounded-lg border px-3 py-2 text-sm leading-relaxed ${message.role === "user" ? "border-[#5d4931] bg-[#342818] text-amber-100" : "border-stone-700 bg-[#29231d] text-stone-200"}`}>
            <p className="whitespace-pre-wrap">{message.text}</p>
            {message.role === "assistant" && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-stone-400">
              {message.usedWebSearch ? <span className="inline-flex items-center gap-1 rounded-full border border-amber-200/20 px-2 py-0.5 text-amber-200"><Search size={11} /> Web search{message.searchQuery ? `: ${message.searchQuery}` : ""}</span>
                : <span className="inline-flex items-center gap-1 rounded-full border border-stone-700 px-2 py-0.5"><Sparkles size={11} /> {message.draftChanged ? "Edited directly" : "No draft change"}</span>}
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
        <div ref={endRef} />
      </div>
      {(canUndo || error) && <div className="flex flex-wrap items-center gap-2 border-t border-stone-700 px-4 py-2 text-xs">
        {canUndo && <button type="button" className="subtle-button inline-flex items-center gap-1" disabled={busy} onClick={undo}><RotateCcw size={12} /> Undo last AI edit</button>}
        {error && <p role="alert" className="text-rose-300">{error}</p>}
      </div>}
      <form onSubmit={(event) => void send(event)} className="border-t border-stone-700 p-3">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
          <textarea aria-label={`Ask the ${kind} assistant`} rows={2} value={input} disabled={busy} onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
            placeholder={kind === "world" ? "Ask for a world, a reference, or a change…" : "Ask for a character concept or a change…"}
            className="block min-h-11 w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-sm leading-relaxed placeholder:text-stone-400 focus-visible:outline-none! disabled:opacity-60" />
          <div className="flex items-center justify-between gap-3 pb-2 pl-3.5 pr-2">
            <p className="text-xs leading-snug text-stone-500">
              Enter to send <span className="hidden min-[420px]:inline" aria-hidden="true">· </span>
              <span className="block min-[420px]:inline">Shift+Enter for a new line</span>
            </p>
            <button type="submit" className="button button-primary shrink-0 rounded-xl!" disabled={!input.trim() || busy} aria-label="Send setup message">
              {pending ? <LoaderCircle className="motion-safe:animate-spin" size={16} /> : <ArrowUp size={16} aria-hidden="true" />}
              <span>Send</span>
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
