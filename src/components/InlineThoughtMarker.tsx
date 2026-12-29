"use client";

import { Brain, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import type { InlineThought } from "@/lib/types";

function renderThoughtEmphasis(text: string): ReactNode {
  const nodes: ReactNode[] = [];
  const pairedSingleAsterisks = /(?<!\*)\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/gu;
  let cursor = 0;
  for (const match of text.matchAll(pairedSingleAsterisks)) {
    const index = match.index;
    if (index > cursor) nodes.push(text.slice(cursor, index));
    nodes.push(<em key={index}>{match[1]}</em>);
    cursor = index + match[0].length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes.length ? nodes : text;
}

export function InlineThoughtMarker({ thought, characterName, gmMode = true, initiallyOpen = false, onDeepen, onReveal }: {
  thought: InlineThought;
  characterName: string;
  gmMode?: boolean;
  initiallyOpen?: boolean;
  onDeepen?: () => Promise<string | null>;
  onReveal?: () => Promise<string | null>;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revealed, setRevealed] = useState<string | null>(null);

  async function deepen() {
    setPending(true);
    setFailed(false);
    try {
      if (!onDeepen) throw new Error("Thought expansion is unavailable.");
      await onDeepen();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  async function reveal() {
    setPending(true);
    setFailed(false);
    try {
      const result = await onReveal?.();
      if (!result?.trim()) throw new Error("A safe version of this thought was unavailable.");
      setRevealed(result.trim());
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  const shown = thought.shown ?? revealed;
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !gmMode && !shown && !pending && !failed) void reveal();
  }

  return <span className={open ? "relative my-2 flex w-full items-start gap-1" : "relative mx-1 inline-flex align-middle"}>
    <button type="button" aria-label={`Show ${characterName}'s thought`} aria-expanded={open}
      className="inline-grid size-6 place-items-center rounded-full text-amber-200/80 transition hover:bg-amber-200/10 hover:text-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-200"
      onClick={toggle}>
      <Brain size={14} aria-hidden="true" />
    </button>
    {open && (gmMode
      ? <span className="block min-w-0 max-w-xl flex-1 rounded-r-lg border-l-2 border-amber-300/70 bg-amber-950/30 px-3 py-2 text-left">
          <span className="mb-1 block text-[0.7rem] font-semibold uppercase tracking-wider text-amber-200/80">{characterName} thinks</span>
          <span className="block whitespace-pre-wrap text-sm italic text-amber-100">{renderThoughtEmphasis(thought.text)}</span>
          {thought.monologue
            ? <span className="mt-2 block whitespace-pre-wrap text-sm leading-relaxed text-stone-200">{renderThoughtEmphasis(thought.monologue)}</span>
            : <span className="mt-2 block">
              <button type="button" className="subtle-button text-amber-200!" disabled={pending || !onDeepen} onClick={() => void deepen()}>
                {pending && <LoaderCircle size={13} className="motion-safe:animate-spin" aria-hidden="true" />}
                {pending ? "Going deeper…" : failed ? "Retry Go deeper" : "Go deeper"}
              </button>
              {failed && <span role="status" className="mt-1 block text-xs text-rose-200">Couldn’t expand this thought. Try again.</span>}
            </span>}
          {thought.shown && <span className="mt-2 block text-xs text-stone-400">Player sees: {renderThoughtEmphasis(thought.shown)}</span>}
        </span>
      : <span className="block min-w-0 max-w-xl flex-1 rounded-r-lg border-l-2 border-amber-300/70 bg-amber-950/30 px-3 py-2 text-left">
          <span className="mb-1 block text-[0.7rem] font-semibold uppercase tracking-wider text-amber-200/80">{characterName} feels</span>
          {shown
            ? <span className="block whitespace-pre-wrap text-sm leading-relaxed text-amber-100">{renderThoughtEmphasis(shown)}</span>
            : pending
              ? <span role="status" className="flex items-center gap-1.5 text-sm text-stone-300"><LoaderCircle size={13} className="motion-safe:animate-spin" aria-hidden="true" /> Listening…</span>
              : failed
                ? <span className="block">
                  <span role="status" className="block text-xs text-rose-200">Couldn’t reveal a safe version of this thought.</span>
                  <button type="button" className="subtle-button mt-1 text-amber-200!" disabled={pending} onClick={() => void reveal()}>Try again</button>
                </span>
                : null}
        </span>)}
  </span>;
}
