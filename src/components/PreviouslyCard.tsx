"use client";

import { X } from "lucide-react";
import { useState } from "react";
import type { GameSession } from "@/lib/types";

const DAY_MS = 86_400_000;

/** Shown after a day or more away; it goes when the player takes a turn. */
export function PreviouslyCard({ session, onOpenChapters }: { session: GameSession; onOpenChapters: () => void }) {
  const [opened] = useState(() => ({ away: Date.now() - Date.parse(session.updatedAt) >= DAY_MS, turnCount: session.turnCount }));
  const [dismissed, setDismissed] = useState(false);
  if (!opened.away || dismissed || !session.turnCount || session.turnCount !== opened.turnCount) return null;
  const chapter = session.chapters.at(-1);
  const place = session.ledger.locations.find(({ id }) => id === session.ledger.playerLocationId)?.label;
  const company = session.characterFacts.filter((character) => !character.isPlayer && character.presentInScene).map(({ name }) => name);
  const now = [place && `You’re at ${place}`, session.ledger.worldTime].filter(Boolean).join(" · ");
  if (!chapter && !now && !company.length) return null;
  return <section className="journal-card turn-enter max-w-2xl border-amber-900/40" aria-labelledby="previously-title">
    <div className="flex items-start justify-between gap-3">
      <h2 id="previously-title" className="font-serif text-xl">Previously…</h2>
      <button type="button" className="icon-button -mr-1 -mt-1" aria-label="Dismiss recap" onClick={() => setDismissed(true)}><X size={15} aria-hidden="true" /></button>
    </div>
    {chapter && <p className="mt-2 line-clamp-5 whitespace-pre-wrap font-serif leading-relaxed text-stone-200">{chapter.summary}</p>}
    {now && <p className="mt-2 text-sm text-stone-300">{now}</p>}
    {company.length > 0 && <p className="mt-1 text-sm text-stone-400">With you: {company.join(", ")}</p>}
    {chapter && <button type="button" className="subtle-button mt-2 text-amber-200!" onClick={onOpenChapters}>Read past chapters</button>}
  </section>;
}
