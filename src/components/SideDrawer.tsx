"use client";

import { BookOpen, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GameSession } from "@/lib/types";

const tabs = ["Known Facts", "Chapters", "Campaigns"] as const;
type Tab = typeof tabs[number];

function FactsList({ title, facts }: { title: string; facts: string[] }) {
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wider text-stone-400">{title}</h4>
      {facts.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">{facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul>
        : <p className="mt-1 text-sm text-stone-500">None recorded.</p>}
    </div>
  );
}

export function SideDrawer({ session, sessions, onSelect, onNew, onDelete, onClose, locked }: {
  session: GameSession | null;
  sessions: GameSession[];
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  locked: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>(session ? "Known Facts" : "Campaigns");
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="drawer-title" className="modal drawer">
      <div className="flex items-center justify-between gap-4 px-5 py-5">
        <h2 id="drawer-title" className="flex items-center gap-2 font-serif text-2xl"><BookOpen size={19} className="accent" /> Story journal</h2>
        <button type="button" onClick={onClose} className="icon-button" aria-label="Close story journal"><X size={18} /></button>
      </div>
      <nav aria-label="Journal sections" className="flex gap-1 border-y border-stone-800 px-3 py-2">
        {tabs.map((item) => <button key={item} type="button" aria-pressed={tab === item}
          className={tab === item ? "button accent" : "button"} onClick={() => { setTab(item); setDeleteId(null); }}>{item}</button>)}
      </nav>
      <div className="space-y-4 px-5 py-5">
        {tab === "Known Facts" && (session?.characterFacts.length ? session.characterFacts.map((character) => (
          <section key={character.id} className="journal-card space-y-4">
            <div><h3 className="font-serif text-xl">{character.name}</h3>{character.role && <p className="text-sm text-stone-400">{character.role}</p>}</div>
            <FactsList title="Knows / Believes" facts={character.knownFacts} />
            <FactsList title="Ignorant of" facts={character.ignorantOf} />
            <FactsList title="Visual Anchor" facts={character.visualAnchor ? [character.visualAnchor] : []} />
          </section>
        )) : <p className="text-stone-400">No character facts recorded yet.</p>)}
        {tab === "Chapters" && (session?.chapters.length ? session.chapters.map((chapter) => (
          <section key={chapter.id} className="journal-card">
            <p className="eyebrow">Chapter {chapter.chapterNumber}</p>
            <h3 className="my-2 font-serif text-2xl">{chapter.title}</h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-300">{chapter.summary}</p>
          </section>
        )) : <p className="text-stone-400">Compressed chapters will be kept here.</p>)}
        {tab === "Campaigns" && <>
          <button type="button" className="button button-primary" disabled={locked} onClick={onNew}><Plus size={16} /> New Game</button>
          {sessions.length === 0 && <p className="text-stone-400">No saved campaigns yet.</p>}
          {sessions.map((saved) => (
            <section key={saved.id} className="journal-card">
              <div className="flex items-center justify-between gap-2">
                <button type="button" className="min-w-0 break-words text-left font-medium hover:text-amber-200"
                  aria-current={session?.id === saved.id ? "true" : undefined} disabled={locked}
                  onClick={() => onSelect(saved.id)}>{saved.title}</button>
                <button type="button" className="icon-button" disabled={locked} onClick={() => setDeleteId(saved.id)} aria-label={"Delete " + saved.title}><Trash2 size={16} /></button>
              </div>
              <p className="mt-1 text-xs text-stone-400">{session?.id === saved.id ? "Current campaign · " : ""}Chapter {saved.chapters.length + 1}</p>
              {deleteId === saved.id && <div className="mt-3 space-y-2">
                <p className="text-sm text-stone-300">Delete this campaign and its local history?</p>
                <div className="flex gap-2">
                  <button type="button" className="button text-rose-300" disabled={locked} onClick={() => { onDelete(saved.id); setDeleteId(null); }}>Delete campaign</button>
                  <button type="button" className="button" onClick={() => setDeleteId(null)}>Cancel</button>
                </div>
              </div>}
            </section>
          ))}
        </>}
      </div>
    </dialog>
  );
}
