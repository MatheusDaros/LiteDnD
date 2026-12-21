"use client";

import { Dices, Feather, Scale, Skull } from "lucide-react";
import { useRef } from "react";
import type { GameDifficulty } from "@/lib/dice";

const DIFFICULTY_CARDS: {
  id: GameDifficulty;
  label: string;
  tagline: string;
  details: string[];
  icon: typeof Feather;
}[] = [
  {
    id: "sandbox",
    label: "Sandbox",
    tagline: "Pure co-authoring",
    icon: Feather,
    details: [
      "No dice — everything you attempt succeeds",
      "Narrate outcomes, NPCs, and reality itself",
      "Any character power, even godlike",
    ],
  },
  {
    id: "easy",
    label: "Easy",
    tagline: "A gentle story",
    icon: Scale,
    details: [
      "Rare checks at low difficulty",
      "The story leans toward your intent",
      "Powerful heroes welcome",
    ],
  },
  {
    id: "normal",
    label: "Normal",
    tagline: "A real game",
    icon: Dices,
    details: [
      "Risky actions are checked by dice",
      "Only your character's intent counts",
      "Plausible starting characters",
    ],
  },
  {
    id: "hard",
    label: "Hard",
    tagline: "A brutal world",
    icon: Skull,
    details: [
      "Almost everything is checked, often hard",
      "Failure escalates and costs",
      "Strictly weak starting characters",
    ],
  },
];

export function DifficultyStep({ value, onChange, disabled }: {
  value: GameDifficulty;
  onChange: (difficulty: GameDifficulty) => void;
  disabled: boolean;
}) {
  const cards = useRef<(HTMLButtonElement | null)[]>([]);

  function move(index: number, delta: number) {
    const nextIndex = (index + delta + DIFFICULTY_CARDS.length) % DIFFICULTY_CARDS.length;
    onChange(DIFFICULTY_CARDS[nextIndex].id);
    window.requestAnimationFrame(() => cards.current[nextIndex]?.focus());
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Game difficulty">
      {DIFFICULTY_CARDS.map((card, index) => {
        const Icon = card.icon;
        const selected = value === card.id;
        return (
          <button key={card.id} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1} disabled={disabled}
            ref={(element) => { cards.current[index] = element; }}
            onClick={() => onChange(card.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                move(index, 1);
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                move(index, -1);
              }
            }}
            className={`journal-card group space-y-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:opacity-60 ${selected ? "border-amber-400/70 ring-1 ring-amber-400/40" : "hover:border-stone-600"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-serif text-xl"><Icon size={18} aria-hidden="true" className={selected ? "text-amber-300" : "text-stone-400"} /> {card.label}</span>
              <span className={`rounded-full border px-2 py-0.5 text-xs ${selected ? "border-amber-400/50 text-amber-200" : "border-stone-700 text-stone-400"}`}>{card.tagline}</span>
            </div>
            <ul className="space-y-1.5 text-sm leading-relaxed text-stone-300">
              {card.details.map((detail) => <li key={detail} className="flex gap-2"><span aria-hidden="true" className={selected ? "text-amber-300" : "text-stone-500"}>•</span>{detail}</li>)}
            </ul>
          </button>
        );
      })}
    </div>
  );
}
