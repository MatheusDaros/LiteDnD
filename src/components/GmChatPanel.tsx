"use client";

import { MessageSquare, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GameSession } from "@/lib/types";

export function GmChatPanel({ session, hasKey, onClose, onAsk, onTweak }: {
  session: GameSession;
  hasKey: boolean;
  onClose: () => void;
  onAsk: (question: string, createdAt: number) => Promise<void>;
  onTweak: (value: string, remove: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const [question, setQuestion] = useState("");
  const [tweak, setTweak] = useState("");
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

  function changeTweak(value: string, remove: boolean) {
    setError("");
    try {
      onTweak(value, remove);
      if (!remove) setTweak("");
    } catch {
      setError("The narration preferences could not be saved.");
    }
  }

  async function ask(createdAt: number) {
    if (pending || !question.trim()) return;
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
            <p className="mt-1 text-sm text-stone-400">Ask about the story or change how it’s told. This won’t advance the game.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Close GM Chat" onClick={onClose}><X size={17} /></button>
        </header>
        <section aria-label="Permanent Narration Tweaks" className="shrink-0 space-y-2 border-b border-stone-800 bg-stone-950/20 p-4 sm:px-5">
          <h3 className="text-sm font-semibold text-stone-100">Permanent Narration Tweaks</h3>
          {session.narrationTweaks.length ? <ul className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {session.narrationTweaks.map((rule) => <li key={rule} className="flex max-w-full items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 py-1 pl-2.5 pr-1.5 text-xs text-amber-100">
              <span className="[overflow-wrap:anywhere]">{rule}</span>
              <button type="button" className="shrink-0 rounded-full p-1 hover:bg-amber-400/20" onClick={() => changeTweak(rule, true)} aria-label={`Remove tweak: ${rule}`}><X size={12} /></button>
            </li>)}
          </ul> : <p className="text-xs text-stone-400">No permanent tweaks yet.</p>}
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); changeTweak(tweak, false); }}>
            <input aria-label="New narration tweak" className="field min-w-0 flex-1 text-sm" value={tweak} onChange={(event) => setTweak(event.target.value)}
              placeholder="e.g., Keep combat descriptions brief" />
            <button type="submit" className="button shrink-0" disabled={!tweak.trim()}><Plus size={14} aria-hidden="true" /> Add</button>
          </form>
        </section>
        <div ref={feed} aria-label="GM Chat messages" role="log" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {!session.gmChat.length && !pending && <p className="journal-card text-sm text-stone-400">Try asking “What do we know about the harbor?” or “From now on, write in shorter paragraphs.”</p>}
          {session.gmChat.map((message) => <article key={message.id} className={`max-w-[92%] rounded-xl border px-3 py-2.5 text-sm leading-relaxed ${message.role === "user" ? "ml-auto border-amber-400/20 bg-amber-400/10" : "border-stone-800 bg-stone-900"}`}>
            <p className="eyebrow mb-1">{message.role === "user" ? "You" : "GM"}</p>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
            {message.appliedTweak && session.narrationTweaks.includes(message.appliedTweak) && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-200">
              <span className="rounded-full bg-amber-400/10 px-2 py-1">Added permanent tweak</span>
              <button type="button" className="underline underline-offset-2" onClick={() => changeTweak(message.appliedTweak!, true)}>Undo</button>
            </div>}
          </article>)}
          {pending && <p role="status" className="text-sm text-stone-400">The GM is replying…</p>}
        </div>
        <form className="shrink-0 space-y-2 border-t border-stone-800 p-4 sm:px-5" onSubmit={(event) => { event.preventDefault(); void ask(Date.now()); }}>
          {!hasKey && <p className="text-xs text-stone-400">Add a Google AI Studio key in Settings to chat. Manual tweaks still work.</p>}
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <textarea className="field block w-full resize-none text-sm" rows={2} aria-label="Ask the GM" placeholder="Ask the GM a question…" disabled={pending}
            value={question} onChange={(event) => setQuestion(event.target.value)} />
          <div className="flex justify-end"><button type="submit" className="button button-primary" disabled={!hasKey || pending || !question.trim()}>Ask GM</button></div>
        </form>
      </div>
    </dialog>
  );
}
