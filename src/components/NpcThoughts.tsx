"use client";

import { useState } from "react";
import { Brain, LoaderCircle } from "lucide-react";
import { createCharacterMatcher } from "@/lib/characterLinks";
import { describeTurnFailure } from "@/lib/turnFailure";
import type { CharacterFacts, ChatMessage } from "@/lib/types";

type View = { status: "covered" | "writing" | "open" | "absent" } | { status: "failed"; error: string };

function Thought({ character, message, onThink }: {
  character: CharacterFacts;
  message: ChatMessage;
  onThink: (message: ChatMessage, characterId: string) => Promise<string | null>;
}) {
  const saved = message.thoughts?.find(({ characterId }) => characterId === character.id)?.text;
  const [view, setView] = useState<View>({ status: "covered" });
  const open = view.status === "open" && Boolean(saved);
  async function toggle() {
    if (open) return setView({ status: "covered" });
    if (saved) return setView({ status: "open" });
    setView({ status: "writing" });
    try {
      setView({ status: await onThink(message, character.id) ? "open" : "absent" });
    } catch (error) {
      setView({ status: "failed", error: describeTurnFailure(error, "The thought could not be written. Try again.") });
    }
  }
  const writing = view.status === "writing";
  return <div className={open ? "basis-full" : undefined}>
    <button type="button" className="subtle-button text-xs text-amber-300!" aria-expanded={open} disabled={writing || view.status === "absent"} onClick={() => void toggle()}>
      {writing ? <LoaderCircle className="motion-safe:animate-spin" size={13} aria-hidden="true" /> : <Brain size={13} aria-hidden="true" />}
      {writing ? `Reading ${character.name}…` : open ? `Hide ${character.name}’s thought` : saved ? `Show ${character.name}’s thought` : `Generate ${character.name}’s thought`}
    </button>
    {open && <p className="mt-1.5 max-w-2xl border-l-2 border-amber-400/40 pl-3 text-[0.95rem] leading-relaxed whitespace-pre-wrap text-stone-300 italic [overflow-wrap:anywhere]">{saved}</p>}
    {view.status === "absent" && <p role="status" className="text-xs text-stone-400">{character.name} wasn’t part of this moment.</p>}
    {view.status === "failed" && <p role="status" className="text-xs text-stone-300">{view.error}</p>}
  </div>;
}

export function NpcThoughts({ message, characters, onThink }: {
  message: ChatMessage;
  characters: CharacterFacts[];
  onThink: (message: ChatMessage, characterId: string) => Promise<string | null>;
}) {
  const named = new Set(createCharacterMatcher(characters)(message.prose).flatMap(({ characterId }) => characterId ? [characterId] : []));
  // a saved thought stays reachable after its owner is renamed
  for (const { characterId } of message.thoughts ?? []) named.add(characterId);
  const people = characters.filter(({ id, isPlayer }) => !isPlayer && named.has(id));
  if (!people.length) return null;
  return <div className="mt-2 flex flex-wrap items-start gap-x-3 gap-y-1.5" data-npc-thoughts>
    {people.map((character) => <Thought key={character.id} character={character} message={message} onThink={onThink} />)}
  </div>;
}
