"use client";

import { BookOpen, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { RelationshipCard } from "./RelationshipCard";
import type { GameSession } from "@/lib/types";
import { CharacterPortrait, type SavePortrait } from "./CharacterPortrait";
import { ImportSaveButton } from "./ImportSaveButton";

const tabs = ["Characters", "Ledger", "Chapters", "Campaigns"] as const;
type Tab = typeof tabs[number];


function characterName(session: GameSession, id: string): string {
  return session.characterFacts.find((character) => character.id === id)?.name ?? id;
}

function holderLabel(session: GameSession, holder: GameSession["ledger"]["inventory"][number]["holder"]): string {
  if (holder.type === "player") return "Player";
  if (holder.type === "location") return session.ledger.locations.find(({ id }) => id === holder.locationId)?.label ?? holder.locationId;
  return characterName(session, holder.characterId);
}

function presenceLabel(value: boolean | undefined): string {
  return value === true ? "In the current scene" : value === false ? "Away from the current scene" : "Scene presence unknown";
}

function MemoryAudience({ session, label, ids }: { session: GameSession; label: string; ids: string[] }) {
  if (!ids.length) return null;
  return <span><span className="text-stone-500">{label}:</span> {ids.map((id) => characterName(session, id)).join(", ")}</span>;
}

function FactsList({ title, facts }: { title: string; facts: string[] }) {
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wider text-stone-400">{title}</h4>
      {facts.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">{facts.map((fact, index) => <li key={index}>{fact}</li>)}</ul>
        : <p className="mt-1 text-sm text-stone-400">None recorded.</p>}
    </div>
  );
}

export function SideDrawer({ session, sessions, onSelect, onNew, onDelete, onClose, onImport, savePortrait, locked, focusCharacterId }: {
  session: GameSession | null;
  sessions: GameSession[];
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  onImport: (file: File) => Promise<void>;
  savePortrait: SavePortrait;
  locked: boolean;
  focusCharacterId?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const targetCard = useRef<HTMLElement>(null);
  const nestedCancelAt = useRef(0);
  const onCloseRef = useRef(onClose);
  const [tab, setTab] = useState<Tab>(session || focusCharacterId ? "Characters" : "Campaigns");
  const [highlightId, setHighlightId] = useState(focusCharacterId);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const captureNestedCancel = (event: Event) => {
      if (event.target !== element) nestedCancelAt.current = performance.now();
    };
    const cancel = (event: Event) => {
      if (event.target !== element) return;
      // Chrome also cancels the parent modal for the same Escape keypress after a nested modal closes.
      if (nestedCancelAt.current > 0 && performance.now() - nestedCancelAt.current < 100) {
        event.preventDefault();
        return;
      }
      onCloseRef.current();
    };
    const reopenAfterNestedCancel = () => {
      if (!element || element.open || !nestedCancelAt.current || performance.now() - nestedCancelAt.current >= 100) return;
      nestedCancelAt.current = 0;
      element.showModal();
    };
    element?.addEventListener("cancel", captureNestedCancel, true);
    element?.addEventListener("cancel", cancel);
    element?.addEventListener("close", reopenAfterNestedCancel);
    targetCard.current?.focus({ preventScroll: true });
    targetCard.current?.scrollIntoView({ block: "start" });
    const timeout = targetCard.current ? window.setTimeout(() => setHighlightId(undefined), 2200) : undefined;
    return () => {
      element?.removeEventListener("cancel", captureNestedCancel, true);
      element?.removeEventListener("cancel", cancel);
      element?.removeEventListener("close", reopenAfterNestedCancel);
      if (timeout !== undefined) window.clearTimeout(timeout);
      element?.close();
    };
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="drawer-title" className="modal drawer">
      <div className="sticky top-0 z-10 border-b border-stone-800 bg-[#1c1916] px-4 pb-3 pt-4 sm:px-5">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="drawer-title" className="flex items-center gap-2 font-serif text-2xl"><BookOpen size={19} className="accent" aria-hidden="true" /> Story journal</h2>
          <button type="button" onClick={onClose} className="icon-button" aria-label="Close story journal"><X size={18} aria-hidden="true" /></button>
        </div>
        <nav aria-label="Journal sections" className="grid grid-cols-4 gap-1 rounded-xl border border-stone-800 bg-stone-950/30 p-1">
          {tabs.map((item) => <button key={item} type="button" aria-pressed={tab === item}
            className="whitespace-nowrap rounded-lg border border-transparent px-1 py-2 text-xs font-medium text-stone-300 hover:bg-stone-800 aria-pressed:border-amber-300/25 aria-pressed:bg-amber-300/10 aria-pressed:text-amber-200 sm:text-sm"
            onClick={() => { setTab(item); setDeleteId(null); }}>{item}</button>)}
        </nav>
      </div>
      <div className="space-y-4 px-5 py-5">
        {tab === "Characters" && (session?.characterFacts.length ? session.characterFacts.map((character) => (
          <section key={character.id} ref={character.id === focusCharacterId ? targetCard : undefined}
            tabIndex={character.id === focusCharacterId ? -1 : undefined}
            aria-label={character.name}
            className={`journal-card scroll-mt-32 space-y-4 transition-shadow motion-reduce:transition-none ${character.id === highlightId ? "ring-2 ring-amber-400/55" : ""}`}>
            <div>
              <h3 className="font-serif text-xl">{character.name}</h3>
              {character.role && <p className="text-sm text-stone-400">{character.role}</p>}
              <p className="mt-1 text-xs text-stone-500">
                {character.locationId ? (session.ledger.locations.find(({ id }) => id === character.locationId)?.label ?? character.locationId) : "Location unknown"} · {presenceLabel(character.presentInScene)}
              </p>
            </div>
            <CharacterPortrait character={character} savePortrait={savePortrait} locked={locked} />
            {!character.isPlayer && <RelationshipCard session={session} npcId={character.id} />}
            <FactsList title="Knows / Believes" facts={character.knownFacts} />
            <FactsList title="Ignorant of" facts={character.ignorantOf} />
            <FactsList title="Visual Anchor" facts={character.visualAnchor ? [character.visualAnchor] : []} />
          </section>
        )) : <p className="journal-card text-sm text-stone-400">No character facts recorded yet.</p>)}
        {tab === "Ledger" && (session ? <>
          <section className="journal-card" aria-labelledby="ledger-inventory-title">
            <p className="eyebrow" id="ledger-inventory-title">Inventory</p>
            {session.ledger.inventory.length ? <ul className="mt-3 divide-y divide-stone-800/80">
              {session.ledger.inventory.map((item) => <li key={item.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-stone-200">{item.name}{item.quantity > 1 ? ` × ${item.quantity}` : ""}</p>
                  {item.state && <p className="mt-0.5 text-xs text-stone-400">{item.state}</p>}
                </div>
                <span className="shrink-0 rounded-full border border-stone-700 px-2 py-1 text-xs text-stone-400">{holderLabel(session, item.holder)}</span>
              </li>)}
            </ul> : <p className="mt-2 text-sm text-stone-400">No tracked items yet.</p>}
          </section>

          <section className="journal-card" aria-labelledby="ledger-locations-title">
            <p className="eyebrow" id="ledger-locations-title">Locations</p>
            {session.ledger.locations.length ? <ul className="mt-3 space-y-3">
              {session.ledger.locations.map((location) => {
                const occupants = session.characterFacts.filter((character) => character.locationId === location.id);
                return <li key={location.id} className="rounded-xl border border-stone-800 bg-stone-950/25 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium text-stone-200">{location.label}</h3>
                    {session.ledger.playerLocationId === location.id && <span className="rounded-full border border-amber-300/25 bg-amber-300/10 px-2 py-0.5 text-xs text-amber-200">Player here</span>}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">{occupants.length ? `Here: ${occupants.map(({ name }) => name).join(", ")}` : "No tracked characters here."}</p>
                </li>;
              })}
            </ul> : <p className="mt-2 text-sm text-stone-400">No tracked locations yet.</p>}
          </section>

          <section className="journal-card" aria-labelledby="ledger-memories-title">
            <p className="eyebrow" id="ledger-memories-title">Memories</p>
            {session.ledger.journal.length ? <ol className="mt-3 space-y-3">
              {[...session.ledger.journal].sort((a, b) => b.turnNumber - a.turnNumber).map((memory) => <li key={memory.id} className="rounded-xl border border-stone-800 bg-stone-950/25 p-3">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full border border-stone-700 px-2 py-0.5 capitalize text-stone-300">{memory.kind}</span>
                  <span className={`rounded-full border px-2 py-0.5 ${memory.provenance === "observed" || memory.provenance === "world" ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200" : "border-amber-300/20 bg-amber-300/10 text-amber-200"}`}>{memory.provenance}</span>
                  {memory.status !== "active" && <span className="rounded-full border border-rose-300/20 bg-rose-300/10 px-2 py-0.5 text-rose-200">{memory.status}</span>}
                  <span className="ml-auto text-stone-500">Turn {memory.turnNumber}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-200">{memory.text}</p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-400">
                  {memory.locationId && <span><span className="text-stone-500">At:</span> {session.ledger.locations.find(({ id }) => id === memory.locationId)?.label ?? memory.locationId}</span>}
                  <MemoryAudience session={session} label="Participants" ids={memory.actorIds} />
                  <MemoryAudience session={session} label="Witnessed by" ids={memory.witnessIds} />
                  <MemoryAudience session={session} label="Told to" ids={memory.informedIds} />
                </div>
              </li>)}
            </ol> : <p className="mt-2 text-sm text-stone-400">Durable events, jokes, promises, and secrets will appear here.</p>}
          </section>
        </> : <p className="journal-card text-sm text-stone-400">Open a campaign to inspect its ledger.</p>)}
        {tab === "Chapters" && (session?.chapters.length ? session.chapters.map((chapter) => (
          <section key={chapter.id} className="journal-card">
            <p className="eyebrow">Chapter {chapter.chapterNumber}</p>
            <h3 className="my-2 font-serif text-2xl">{chapter.title}</h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-300">{chapter.summary}</p>
          </section>
        )) : <p className="journal-card text-sm text-stone-400">Compressed chapters will be kept here.</p>)}
        {tab === "Campaigns" && <>
          <div className="flex flex-wrap items-start gap-2">
            <button type="button" className="button button-primary" disabled={locked} onClick={onNew}><Plus size={16} /> New Game</button>
            <ImportSaveButton disabled={locked} onImport={onImport} />
          </div>
          {sessions.length === 0 && <p className="journal-card text-sm text-stone-400">No saved campaigns yet.</p>}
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
