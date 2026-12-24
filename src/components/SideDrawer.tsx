"use client";

import { BookOpen, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { RelationshipCard } from "./RelationshipCard";
import type { GameSession } from "@/lib/types";
import { derivePlayerKnowledge } from "@/lib/ledger";
import { CharacterPortrait, type SavePortrait } from "./CharacterPortrait";
const tabs = ["Characters", "World", "Chapters"] as const;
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

export function SideDrawer({ session, onClose, savePortrait, locked, focusCharacterId, showHiddenTruth = false }: {
  session: GameSession | null;
  onClose: () => void;
  savePortrait: SavePortrait;
  locked: boolean;
  focusCharacterId?: string;
  showHiddenTruth?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const targetCard = useRef<HTMLElement>(null);
  const nestedCancelAt = useRef(0);
  const onCloseRef = useRef(onClose);
  const [tab, setTab] = useState<Tab>("Characters");
  const [highlightId, setHighlightId] = useState(focusCharacterId);
  const playerId = session?.characterFacts.find((character) => character.isPlayer)?.id;
  const visibleJournal = (session?.ledger.journal ?? []).filter((memory) => showHiddenTruth || Boolean(playerId && (
    memory.witnessIds.includes(playerId) || memory.informedIds.includes(playerId)
  )));
  const hiddenMemoryCount = (session?.ledger.journal.length ?? 0) - visibleJournal.length;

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
        <nav aria-label="Journal sections" className="grid grid-cols-3 gap-1 rounded-xl border border-stone-800 bg-stone-950/30 p-1">
          {tabs.map((item) => <button key={item} type="button" aria-pressed={tab === item}
            className="whitespace-nowrap rounded-lg border border-transparent px-1 py-2 text-xs font-medium text-stone-300 hover:bg-stone-800 aria-pressed:border-amber-300/25 aria-pressed:bg-amber-300/10 aria-pressed:text-amber-200 sm:text-sm"
            onClick={() => setTab(item)}>{item}</button>)}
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
              {(character.healthState || character.conditions?.length) ? <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {character.healthState ? <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${/critically|incapacitat/i.test(character.healthState) ? "border-red-700/60 bg-red-950/40 text-red-300" : "border-amber-700/50 bg-amber-950/30 text-amber-200"}`}>{character.healthState}</span> : null}
                {(character.conditions ?? []).map((condition) => <span key={condition} className="rounded-full border border-red-900/50 bg-red-950/25 px-2 py-0.5 text-xs text-red-200/90">{condition}</span>)}
              </div> : null}
            </div>
            <CharacterPortrait character={character} savePortrait={savePortrait} locked={locked} />
            {!character.isPlayer && <RelationshipCard session={session} npcId={character.id} />}
            {character.isPlayer || showHiddenTruth ? <>
              <FactsList title={character.isPlayer ? "What you know or believe" : "What they know or believe"} facts={character.isPlayer
                ? [...character.knownFacts, ...derivePlayerKnowledge(session).filter((text) => !character.knownFacts.includes(text))]
                : character.knownFacts} />
              <FactsList title={character.isPlayer ? "What you don't know" : "What they don't know"} facts={character.ignorantOf} />
            </> : <p className="rounded-lg border border-stone-800 bg-stone-950/25 px-3 py-2 text-sm text-stone-400">
              What {character.name} knows or doesn’t know stays hidden while playing. Turn on GM Mode to inspect it.
            </p>}
            {showHiddenTruth && <FactsList title="Visual anchor" facts={character.visualAnchor ? [character.visualAnchor] : []} />}
          </section>
        )) : <p className="journal-card text-sm text-stone-400">No character facts recorded yet.</p>)}
        {tab === "World" && (session ? <>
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
            {visibleJournal.length ? <ol className="mt-3 space-y-3">
              {[...visibleJournal].sort((a, b) => b.turnNumber - a.turnNumber).map((memory) => <li key={memory.id} className="rounded-xl border border-stone-800 bg-stone-950/25 p-3">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full border border-stone-700 px-2 py-0.5 capitalize text-stone-300">{memory.kind}</span>
                  {playerId && memory.actorIds.includes(playerId) && <span className="rounded-full border border-sky-300/20 bg-sky-300/10 px-2 py-0.5 text-sky-200">You were part of this</span>}
                  {playerId && !memory.actorIds.includes(playerId) && memory.witnessIds.includes(playerId) && <span className="rounded-full border border-sky-300/20 bg-sky-300/10 px-2 py-0.5 text-sky-200">You witnessed this</span>}
                  {playerId && !memory.witnessIds.includes(playerId) && memory.informedIds.includes(playerId) && <span className="rounded-full border border-stone-600 bg-stone-800/60 px-2 py-0.5 text-stone-300">You were told</span>}
                  {showHiddenTruth && <span className={`rounded-full border px-2 py-0.5 ${memory.provenance === "observed" || memory.provenance === "world" ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200" : "border-amber-300/20 bg-amber-300/10 text-amber-200"}`}>{memory.provenance}</span>}
                  {memory.status !== "active" && <span className="rounded-full border border-rose-300/20 bg-rose-300/10 px-2 py-0.5 text-rose-200">{memory.status}</span>}
                  <span className="ml-auto text-stone-500">Turn {memory.turnNumber}</span>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-200">{memory.text}</p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-400">
                  {memory.locationId && <span><span className="text-stone-500">At:</span> {session.ledger.locations.find(({ id }) => id === memory.locationId)?.label ?? memory.locationId}</span>}
                  {showHiddenTruth && <>
                    <MemoryAudience session={session} label="Participants" ids={memory.actorIds} />
                    <MemoryAudience session={session} label="Witnessed by" ids={memory.witnessIds} />
                    <MemoryAudience session={session} label="Told to" ids={memory.informedIds} />
                  </>}
                </div>
              </li>)}
            </ol> : <p className="mt-2 text-sm text-stone-400">Events you witnessed or heard about will appear here.</p>}
            {!showHiddenTruth && hiddenMemoryCount > 0 && <p className="mt-3 border-t border-stone-800 pt-3 text-xs text-stone-500">
              {hiddenMemoryCount} hidden {hiddenMemoryCount === 1 ? "truth" : "truths"} remain out of the player journal. Turn on GM Mode to inspect them.
            </p>}
          </section>
        </> : <p className="journal-card text-sm text-stone-400">Open a campaign to inspect its world.</p>)}
        {tab === "Chapters" && (session?.chapters.length ? session.chapters.map((chapter) => (
          <section key={chapter.id} className="journal-card">
            <p className="eyebrow">Chapter {chapter.chapterNumber}</p>
            <h3 className="my-2 font-serif text-2xl">{chapter.title}</h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-300">{chapter.summary}</p>
          </section>
        )) : <p className="journal-card text-sm text-stone-400">Compressed chapters will be kept here.</p>)}
      </div>
    </dialog>
  );
}
