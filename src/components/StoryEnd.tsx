import type { GameSession } from "@/lib/types";

export function StoryEnd({ session, onMenu, onContinue }: { session: GameSession; onMenu: () => void; onContinue: () => void }) {
  const name = session.characterFacts.find(({ isPlayer }) => isPlayer)?.name;
  return <section className="story-end max-w-2xl" aria-label="The end">
    <p className="font-serif text-3xl text-stone-100">The end</p>
    <p className="mt-2 text-sm leading-relaxed text-stone-300">{name ? `${name}’s story` : "This story"} is finished. You can come back and read it any time.</p>
    <div className="mt-5 flex flex-wrap justify-center gap-2">
      <button type="button" className="button button-primary" onClick={onMenu}>Main menu</button>
      <button type="button" className="subtle-button px-3 py-2" onClick={onContinue}>This isn’t the end, keep playing</button>
    </div>
  </section>;
}
