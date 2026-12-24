"use client";

import { Loader2, Send } from "lucide-react";
import { useState } from "react";
import { ABILITIES, abilityModifier, type CharacterSheetProposal } from "@/lib/dice";
import type { GameDifficulty } from "@/lib/dice";

export function SheetDisplay({ proposal, compact = false, inventoryTitle = "Starting inventory", emptyInventoryLabel = "Nothing but the clothes on their back." }: {
  proposal: Pick<CharacterSheetProposal, "mechanics" | "startingInventory">;
  compact?: boolean;
  inventoryTitle?: string;
  emptyInventoryLabel?: string;
}) {
  const { mechanics, startingInventory } = proposal;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ABILITIES.map((ability) => {
          const score = mechanics.abilityScores[ability];
          const modifier = abilityModifier(score);
          return (
            <div key={ability} className="rounded-lg border border-stone-700/80 bg-stone-900/50 px-2 py-2 text-center">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">{ability}</div>
              <div className="font-serif text-xl leading-tight">{score}</div>
              <div className={`text-xs ${modifier >= 0 ? "text-emerald-300/90" : "text-red-300/90"}`}>{modifier >= 0 ? "+" : ""}{modifier}</div>
            </div>
          );
        })}
      </div>
      <div className={`grid gap-3 ${compact ? "" : "sm:grid-cols-2"}`}>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">Skills <span className="normal-case text-stone-600">(+{mechanics.proficiencyBonus} proficiency)</span></h3>
          {mechanics.skills.length ? <ul className="flex flex-wrap gap-1.5">
            {mechanics.skills.map((skill) => (
              <li key={skill.label} className="rounded-full border border-stone-700 bg-stone-900/60 px-2.5 py-1 text-xs text-stone-200">
                {skill.label} <span className="text-stone-500">{skill.ability}</span>
              </li>
            ))}
          </ul> : <p className="text-sm text-stone-500">No trained proficiencies.</p>}
        </div>
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">Feats</h3>
          {mechanics.feats.length ? <ul className="space-y-1">
            {mechanics.feats.map((feat) => <li key={feat} className="text-sm leading-snug text-stone-200">• {feat}</li>)}
          </ul> : <p className="text-sm text-stone-500">No feats yet — they are earned in play.</p>}
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">{inventoryTitle}</h3>
        {startingInventory.length ? <ul className="space-y-1.5">
          {startingInventory.map((item, index) => (
            <li key={`${item.name}-${index}`} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 text-stone-200">{item.name}{item.quantity > 1 ? <span className="text-stone-500"> ×{item.quantity}</span> : null}
                {item.description && compact ? <span className="block text-xs text-stone-500">{item.description}</span> : null}
              </span>
              {item.description && !compact ? <span className="text-right text-xs text-stone-500">{item.description}</span> : null}
            </li>
          ))}
        </ul> : <p className="text-sm text-stone-500">{emptyInventoryLabel}</p>}
      </div>
      {mechanics.powerSummary ? <p className="border-t border-stone-800 pt-3 text-sm italic leading-relaxed text-stone-400">{mechanics.powerSummary}</p> : null}
    </div>
  );
}

export function SheetStep({ proposal, explanation, adjustments, deriving, difficulty, onTweak }: {
  proposal: (CharacterSheetProposal & { adjustments: string[] }) | undefined;
  explanation: string;
  adjustments: string[];
  deriving: boolean;
  difficulty: GameDifficulty;
  onTweak: (instruction: string) => Promise<void>;
}) {
  const [instruction, setInstruction] = useState("");
  const [tweakError, setTweakError] = useState("");

  async function submit() {
    const text = instruction.trim();
    if (!text || deriving) return;
    setTweakError("");
    try {
      await onTweak(text);
      setInstruction("");
    } catch {
      setTweakError("The sheet could not be revised. Try again.");
    }
  }

  return (
    <div className="space-y-5">
      {deriving && !proposal ? <div className="journal-card flex items-center justify-center gap-3 py-16 text-stone-300">
        <Loader2 className="animate-spin" size={20} aria-hidden="true" /> Drafting the character sheet…
      </div> : proposal ? <div className="journal-card space-y-4">
        <SheetDisplay proposal={proposal} />
      </div> : null}

      {explanation ? <p className="text-sm leading-relaxed text-stone-300">{explanation}</p> : null}
      {adjustments.length ? <ul className="space-y-1 rounded-lg border border-amber-400/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-100/90">
        {adjustments.map((adjustment) => <li key={adjustment}>• {adjustment}</li>)}
      </ul> : null}

      <div className="space-y-2">
        <label htmlFor="sheet-tweak" className="block text-sm font-medium text-stone-300">
          Revise the sheet
        </label>
        <p className="text-xs leading-relaxed text-stone-500">
          Describe changes in words. The adjudicator applies what {difficulty} mode and the world allow, and refuses what they don’t.
        </p>
        <div className="flex items-end gap-2">
          <textarea id="sheet-tweak" rows={2} value={instruction} disabled={deriving}
            placeholder="“I trained as a battlefield medic” or “make me sneakier, less strong”…"
            className="field block min-w-0 flex-1 resize-none px-2.5! py-2! text-sm disabled:opacity-60"
            onChange={(event) => setInstruction(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }} />
          <button type="button" className="button button-primary px-3 py-2" disabled={deriving || !instruction.trim()} onClick={() => void submit()} aria-label="Apply sheet revision">
            {deriving ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
          </button>
        </div>
        {tweakError ? <p role="alert" className="text-xs text-red-300">{tweakError}</p> : null}
      </div>
    </div>
  );
}
