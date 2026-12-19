"use client";

import { ArrowUp, MessageSquare, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GameSession } from "@/lib/types";

export function GmChatPanel({ session, hasKey, onClose, onAsk, onRemoveTweaks }: {
  session: GameSession;
  hasKey: boolean;
  onClose: () => void;
  onAsk: (question: string, createdAt: number) => Promise<void>;
  onRemoveTweaks: (values: string[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    const element = feed.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [pending, session.gmChat]);

  function removeTweaks(values: string[]) {
    setError("");
    try {
      onRemoveTweaks(values);
    } catch {
      setError("The game tweaks could not be updated.");
    }
  }

  async function ask(createdAt: number) {
    if (!hasKey || pending || !question.trim()) return;
    setPending(true);
    setError("");
    try {
      await onAsk(question.trim(), createdAt);
      setQuestion("");
    } catch {
      setError("The GM could not reply or save the chat. Check Settings and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="gm-chat-title" className="modal drawer overflow-hidden">
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-800 p-4 sm:p-5">
          <div>
            <p className="eyebrow"><MessageSquare size={14} aria-hidden="true" /> Out of character</p>
            <h2 id="gm-chat-title" className="mt-1 font-serif text-2xl">GM Chat</h2>
            <p className="mt-1 text-sm text-stone-400">Ask about the story or tell the GM what to change going forward. This won’t advance the game.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Close GM Chat" onClick={onClose}><X size={17} /></button>
        </header>
        {session.narrationTweaks.length > 0 && <section aria-label="Active Game Tweaks" className="shrink-0 space-y-2 border-b border-stone-800 bg-stone-950/20 p-4 sm:px-5">
          <h3 className="text-sm font-semibold text-stone-100">Active Game Tweaks</h3>
          <ul className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {session.narrationTweaks.map((rule) => <li key={rule} className="flex max-w-full items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 py-1 pl-2.5 pr-1.5 text-xs text-amber-100">
              <span className="[overflow-wrap:anywhere]">{rule}</span>
              <button type="button" className="shrink-0 rounded-full p-1 hover:bg-amber-400/20" onClick={() => removeTweaks([rule])} aria-label={`Remove tweak: ${rule}`}><X size={12} /></button>
            </li>)}
          </ul>
        </section>}
        <div ref={feed} aria-label="GM Chat messages" role="log" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {!session.gmChat.length && !pending && <p className="journal-card text-sm text-stone-400">Try asking “What do we know about the harbor?” or “From now on, write in shorter paragraphs.”</p>}
          {session.gmChat.map((message) => {
            const applied = (message.appliedTweaks ?? (message.appliedTweak ? [message.appliedTweak] : []))
              .filter((rule) => session.narrationTweaks.includes(rule));
            return <article key={message.id} className={`max-w-[92%] rounded-xl border px-3 py-2.5 text-sm leading-relaxed ${message.role === "user" ? "ml-auto border-amber-400/20 bg-amber-400/10" : "border-stone-800 bg-stone-900"}`}>
              <p className="eyebrow mb-1">{message.role === "user" ? "You" : "GM"}</p>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
              {applied.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-200">
                <span className="rounded-full bg-amber-400/10 px-2 py-1">Added {applied.length} {applied.length === 1 ? "game tweak" : "game tweaks"}</span>
                <button type="button" className="underline underline-offset-2" onClick={() => removeTweaks(applied)}>Undo</button>
              </div>}
            </article>;
          })}
          {pending && <p role="status" className="text-sm text-stone-400">The GM is replying…</p>}
        </div>
        <form className="shrink-0 space-y-2 border-t border-stone-800 p-4 sm:px-5" onSubmit={(event) => { event.preventDefault(); void ask(Date.now()); }}>
          {!hasKey && <p className="text-xs text-stone-400">Add a Google AI Studio key in Settings to chat with the GM.</p>}
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
            <textarea className="block w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-sm leading-relaxed placeholder:text-stone-400 focus-visible:outline-none! disabled:opacity-60" rows={2} aria-label="Ask the GM" placeholder="Ask the GM a question…" disabled={pending}
              value={question} onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void ask(Date.now());
                }
              }} />
            <div className="flex items-center justify-between gap-3 pb-2 pl-3.5 pr-2">
              <p className="text-xs leading-snug text-stone-500">
                Enter to send <span className="hidden min-[420px]:inline" aria-hidden="true">· </span>
                <span className="block min-[420px]:inline">Shift+Enter for a new line</span>
              </p>
              <button type="submit" className="button button-primary shrink-0 rounded-xl!" disabled={!hasKey || pending || !question.trim()}>
                <ArrowUp size={16} aria-hidden="true" /> Ask GM
              </button>
            </div>
          </div>
        </form>
      </div>
    </dialog>
  );
}
