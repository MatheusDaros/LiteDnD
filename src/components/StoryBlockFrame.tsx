"use client";

import { ChevronDown, MessageCircle } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { deriveRelationship } from "@/lib/relationships";
import type { CharacterFacts, ChatMessage, GameSession, StoryBlock } from "@/lib/types";
import { TurnChanges } from "./TurnChanges";
import { useStoredImage } from "./useStoredImage";

function Participant({ session, character, onOpen }: { session: GameSession; character: CharacterFacts; onOpen: () => void }) {
  const image = useStoredImage(character.referenceImageId);
  const { tiers } = deriveRelationship(session, character.id);
  const mood = [...new Set([tiers.trust.label, tiers.warmth.label].filter((label) => label !== "Neutral"))].join(" · ") || "Neutral";
  return <button type="button" className="conversation-person" onClick={onOpen}>
    {image
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={image} alt="" className="size-9 shrink-0 rounded-full border border-emerald-200/25 object-cover object-top" />
      : <span className="grid size-9 shrink-0 place-items-center rounded-full border border-stone-700 bg-stone-950/60 font-semibold text-stone-400" aria-hidden="true">{character.name.trim().charAt(0).toUpperCase() || "?"}</span>}
    <span className="min-w-0 text-left leading-tight">
      <span className="block truncate text-sm font-medium text-emerald-50">{character.name}</span>
      {/* the key restarts the pulse whenever the mood changes */}
      <span key={mood} className="conversation-mood">{mood}</span>
    </span>
  </button>;
}

/** One stretch of the story in a single frame. It stays open until the story moves on, then folds to what came of it. */
export function StoryBlockFrame({ session, block, messages, movedOn, leaveDisabled, onOpen, onLeave, children }: {
  session: GameSession;
  block: StoryBlock;
  messages: ChatMessage[];
  movedOn: boolean;
  leaveDisabled: boolean;
  onOpen: (target: { characterId?: string; tab?: "World" }) => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState<boolean>();
  const contentId = useId();
  const active = !block.ended;
  const open = active || (chosen ?? !movedOn);
  const present = active ? session.activeDialogue?.participantIds ?? [] : block.people;
  const people = present.flatMap((id) => session.characterFacts.find((character) => character.id === id) ?? []);
  const names = people.map(({ name }) => name);
  return <section className="story-block" data-kind={block.kind} data-open={open} aria-label={active ? "Active conversation" : "Past conversation"}>
    {active ? <header className="story-block-header">
      <div className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]">
        {people.map((character) => <Participant key={character.id} session={session} character={character} onOpen={() => onOpen({ characterId: character.id })} />)}
      </div>
      <button type="button" className="button shrink-0 rounded-xl! px-3! py-1.5! text-xs!" disabled={leaveDisabled} onClick={onLeave}>
        Leave<span className="max-sm:sr-only"> conversation</span>
      </button>
    </header> : <button type="button" className="story-block-header story-block-summary" aria-expanded={open} aria-controls={contentId} onClick={() => setChosen(!open)}>
      <MessageCircle size={16} className="mt-0.5 shrink-0 text-emerald-300/80" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-emerald-50">Spoke with {names.length ? new Intl.ListFormat("en").format(names) : "someone"}</span>
        {block.summary && <span className="mt-0.5 block text-sm leading-snug text-stone-300">{block.summary}</span>}
      </span>
      <ChevronDown size={16} className={`mt-0.5 shrink-0 text-stone-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
    </button>}
    <div id={contentId} hidden={!open} className="story-block-body">{children}</div>
    {!open && <div className="story-block-changes empty:hidden">
      {messages.filter(({ role }) => role === "gm").map((message) => <TurnChanges key={message.id} session={session} message={message} onOpen={onOpen} />)}
    </div>}
  </section>;
}
