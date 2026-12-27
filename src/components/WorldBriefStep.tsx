"use client";

import { Zap, Brush, Coins, Hourglass, Landmark, Loader2, MapPin, RefreshCw, ScrollText, Send, Sparkles, Users, VenetianMask, Wand2 } from "lucide-react";
import { ExpandablePortrait } from "./ExpandablePortrait";
import type { LucideIcon } from "lucide-react";
import type { WorldBrief, WorldBriefEntity } from "@/lib/types";

const examplePrompts = [
  "Add magic",
  "Introduce steampunk machinery",
  "Make some more starting characters",
  "Give the local tavern a hidden cellar",
  "Add a faction at war with the others",
];

function EntityTile({ entity, icon: Icon, portrait, painting, canPaint, onPaint }: {
  entity: WorldBriefEntity;
  icon: LucideIcon;
  portrait?: string;
  painting?: boolean;
  canPaint?: boolean;
  onPaint?: () => void;
}) {
  return (
    <li className="journal-card group relative flex gap-3 px-3! py-2.5!">
      {(portrait || canPaint) && <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-stone-700/80 bg-stone-900/60">
        {portrait
          ? <ExpandablePortrait src={portrait} alt={`Portrait of ${entity.name}`} sizes="56px"
              className="absolute inset-0 h-full w-full" />
          : <button type="button" onClick={onPaint} disabled={painting} title={`Paint a portrait of ${entity.name}`}
              className="flex h-full w-full flex-col items-center justify-center gap-1 text-stone-500 transition hover:text-amber-200 disabled:opacity-60">
              {painting ? <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <Brush size={15} aria-hidden="true" />}
              <span className="text-[9px] font-medium uppercase tracking-wide">{painting ? "Painting" : "Paint"}</span>
            </button>}
      </div>}
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-serif text-base leading-snug text-stone-100">
          {!portrait && !canPaint && <Icon size={13} className="accent shrink-0" aria-hidden="true" />}
          {entity.name}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-stone-400">{entity.summary}</p>
      </div>
    </li>
  );
}

function EntitySection({ title, icon: Icon, entries, portraits, portraitBusy, paintable, onPaint }: {
  title: string;
  icon: LucideIcon;
  entries: readonly WorldBriefEntity[];
  portraits?: Record<string, string>;
  portraitBusy?: Record<string, boolean>;
  paintable?: boolean;
  onPaint?: (entity: WorldBriefEntity) => void;
}) {
  if (!entries.length) return null;
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-500"><Icon size={14} className="accent" aria-hidden="true" /> {title}</h3>
      <ul className="grid gap-2 sm:grid-cols-2">
        {entries.map((entity) => (
          <EntityTile key={entity.name} entity={entity} icon={Icon}
            portrait={portraits?.[entity.name]} painting={portraitBusy?.[entity.name]}
            canPaint={paintable} onPaint={paintable ? () => onPaint?.(entity) : undefined} />
        ))}
      </ul>
    </section>
  );
}

export function WorldBriefStep({ brief, status, stale, iterating, replies, iterationError, portraits, portraitBusy, hasKey, busy, instruction, onInstructionChange: setInstruction, onIterate, onRegenerate, onPaint }: {
  brief: WorldBrief | undefined;
  status: "idle" | "loading" | "ready" | "failed";
  stale: boolean;
  iterating: boolean;
  replies: readonly { instruction: string; reply: string }[];
  iterationError: string;
  portraits: Record<string, string>;
  portraitBusy: Record<string, boolean>;
  hasKey: boolean;
  busy: boolean;
  instruction: string;
  onInstructionChange: (instruction: string) => void;
  onIterate: (instruction: string) => Promise<void>;
  onRegenerate: () => void;
  onPaint: (entity: WorldBriefEntity) => void;
}) {
  async function submit() {
    const text = instruction.trim();
    if (!text || iterating || busy) return;
    await onIterate(text);
  }

  if (status === "loading" && !brief) {
    return (
      <div role="status" className="journal-card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <Loader2 size={22} className="accent motion-safe:animate-spin" aria-hidden="true" />
        <p className="font-serif text-xl text-stone-200">Raising the world…</p>
        <p className="max-w-md text-sm leading-relaxed text-stone-400">The assistant is expanding your seed into its canonical brief: era, history, locations, people, currency, factions.</p>
      </div>
    );
  }

  if (status === "failed" && !brief) {
    return (
      <div role="alert" className="journal-card space-y-3 border-red-400/40 px-5 py-6 text-sm">
        <p className="text-red-200">The world brief could not be generated.</p>
        <p className="text-stone-300">Retry, check AI settings, or continue without it; the story works from your seed alone.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="button button-primary px-3 py-1.5" disabled={busy} onClick={onRegenerate}>Retry</button>
        </div>
      </div>
    );
  }

  if (!brief) {
    return (
      <div className="journal-card space-y-3 px-5 py-6 text-sm text-stone-300">
        <p>{hasKey ? "No world brief yet. You can continue from your seed." : "No world brief yet. Add a Google AI Studio key to generate one, or continue from your seed."}</p>
        {hasKey && <button type="button" className="button button-primary px-3 py-1.5" disabled={busy} onClick={onRegenerate}>Generate world brief</button>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {stale && <p role="alert" className="rounded-lg border border-amber-400/35 bg-amber-950/25 px-3 py-2 text-sm text-amber-100">
        This brief no longer matches the seed and will not be included. Regenerate it or revise it with the assistant.
      </p>}

      <section aria-label="Age or era" className="journal-card relative overflow-hidden px-5! py-4!">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-500"><Hourglass size={13} className="accent" aria-hidden="true" /> Age / era</p>
        <p className="mt-1.5 font-serif text-xl leading-snug text-stone-100 sm:text-2xl">{brief.era}</p>
      </section>

      <EntitySection title="The world" icon={Wand2} entries={brief.facets} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-label="Brief history" className="journal-card px-5! py-4!">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-500"><ScrollText size={13} className="accent" aria-hidden="true" /> Brief history</p>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-300">{brief.history}</p>
        </section>
        <section aria-label="Currency" className="journal-card flex flex-col justify-center px-5! py-4!">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-500"><Coins size={13} className="accent" aria-hidden="true" /> Currency</p>
          <p className="mt-1.5 text-sm leading-relaxed text-stone-200">{brief.currency}</p>
        </section>
      </div>

      <EntitySection title="Locations" icon={MapPin} entries={brief.locations} />
      <EntitySection title="Starting characters" icon={Users} entries={brief.startingCharacters}
        portraits={portraits} portraitBusy={portraitBusy} paintable={hasKey} onPaint={onPaint} />
      <EntitySection title="Public figures" icon={VenetianMask} entries={brief.publicFigures}
        portraits={portraits} portraitBusy={portraitBusy} paintable={hasKey} onPaint={onPaint} />
      <EntitySection title="Factions" icon={Landmark} entries={brief.factions} />
      {brief.systemPressures?.length ? <section aria-label="World mechanics" className="space-y-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-stone-500"><Zap size={14} className="accent" aria-hidden="true" /> World mechanics</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {brief.systemPressures.map((pressure) => (
            <li key={pressure.name} className="journal-card px-3! py-2.5!">
              <p className="text-sm font-medium text-stone-200">{pressure.name}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-400"><span className="text-stone-500">In play: </span>{pressure.trigger}</p>
              <p className="mt-1 text-xs leading-relaxed text-stone-400">{pressure.mechanics}</p>
            </li>
          ))}
        </ul>
      </section> : null}

      <section aria-label="Shape the world" className="journal-card space-y-3 border-amber-900/30 px-4! py-3.5!">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-200/80"><Sparkles size={13} aria-hidden="true" /> Shape the world</p>
        {replies.length > 0 && <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
          {replies.slice(-6).map((entry, index) => (
            <li key={index} className="space-y-1 text-sm">
              <p className="text-stone-500"><span className="font-medium text-stone-300">You:</span> {entry.instruction}</p>
              <p className="text-stone-400"><span className="font-medium text-amber-200/90">Assistant:</span> {entry.reply}</p>
            </li>
          ))}
        </ul>}
        <div className="flex flex-wrap gap-1.5">
          {examplePrompts.map((example) => (
            <button key={example} type="button" disabled={iterating || busy}
              className="rounded-full border border-stone-700 bg-stone-900/60 px-2.5 py-1 text-xs text-stone-300 transition hover:border-amber-200/50 hover:text-amber-100 disabled:opacity-50"
              onClick={() => { setInstruction(example); }}>
              {example}
            </button>
          ))}
        </div>
        <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <textarea rows={1} value={instruction} onChange={(event) => setInstruction(event.target.value)} disabled={iterating || busy}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (instruction.trim()) event.currentTarget.form?.requestSubmit();
            }}
            placeholder="Add magic. Make the princess charming. Anything, in plain words…"
            aria-label="Direct a change to the world brief"
            className="field field-sizing-content max-h-36 min-h-10 min-w-0 flex-1 resize-none overflow-y-auto px-3! py-2! text-sm" />
          <button type="submit" disabled={!instruction.trim() || iterating || busy} className="button button-primary shrink-0 px-3.5 py-2" aria-label="Apply change">
            {iterating ? <Loader2 size={15} className="motion-safe:animate-spin" aria-hidden="true" /> : <Send size={15} aria-hidden="true" />}
          </button>
        </form>
        {iterationError && <p role="alert" className="text-xs text-red-300">{iterationError}</p>}
        <div className="flex items-center justify-between gap-3 border-t border-stone-800 pt-2.5">
          <p className="text-[11px] leading-relaxed text-stone-500">Changes reshape the brief in place; nothing is final until the story begins.</p>
          {hasKey && <button type="button" className="subtle-button flex shrink-0 items-center gap-1 text-xs text-stone-400" disabled={iterating || busy} onClick={onRegenerate}>
            <RefreshCw size={12} aria-hidden="true" /> Start over
          </button>}
        </div>
      </section>
    </div>
  );
}
