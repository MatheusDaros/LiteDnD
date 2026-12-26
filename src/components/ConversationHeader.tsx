"use client";

import { deriveRelationship } from "@/lib/relationships";
import type { CharacterFacts, GameSession } from "@/lib/types";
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

export function ConversationHeader({ session, leaveDisabled, onOpen, onLeave }: {
  session: GameSession;
  leaveDisabled: boolean;
  onOpen: (characterId: string) => void;
  onLeave: () => void;
}) {
  const people = (session.activeDialogue?.participantIds ?? []).flatMap((id) => session.characterFacts.find((character) => character.id === id) ?? []);
  return <section className="conversation-header" aria-label="Active conversation">
    <div className="flex min-w-0 gap-1 overflow-x-auto">
      {people.map((character) => <Participant key={character.id} session={session} character={character} onOpen={() => onOpen(character.id)} />)}
    </div>
    <button type="button" className="button shrink-0 rounded-xl! px-3! py-1.5! text-xs!" disabled={leaveDisabled} onClick={onLeave}>
      Leave<span className="max-sm:sr-only"> conversation</span>
    </button>
  </section>;
}
