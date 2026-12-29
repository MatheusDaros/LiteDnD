"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { MouseEvent, ReactNode } from "react";
import { BookOpen, Brain, ChevronDown, Dices, Heart, Package, X } from "lucide-react";
import { formatRollForDisplay } from "@/lib/dice";
import { parseGmTick } from "@/lib/parser";
import { relationshipMomentVisibleToPlayer } from "@/lib/relationships";
import type { ChatMessage, GameSession, InlineThought, InventoryItem, JournalEntry } from "@/lib/types";
import { InlineThoughtMarker } from "./InlineThoughtMarker";
import { changeStrength } from "./RelationshipCard";

const card = "min-w-0 rounded-xl border border-stone-800 bg-stone-900/80 p-3 [overflow-wrap:anywhere]";
const heading = "mb-2 text-xs font-semibold tracking-wide text-stone-200";

function subscribeToPhoneWidth(onChange: () => void) {
  const query = window.matchMedia("(max-width: 639px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function phoneWidthMatches() {
  return window.matchMedia("(max-width: 639px)").matches;
}

function usePhoneWidth() {
  return useSyncExternalStore(subscribeToPhoneWidth, phoneWidthMatches, () => false);
}

function Lines({ lines }: { lines: string[] }) {
  return <ul className="list-disc space-y-1 pl-4">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>;
}

function holderLabel(item: { holder: InventoryItem["holder"] }, names: Map<string, string>): string {
  if (item.holder.type === "player") return "you";
  if (item.holder.type === "character") return names.get(item.holder.characterId) ?? "an NPC";
  return "a place";
}

function DeltaArrows({ label, value }: { label: string; value: number }) {
  const { arrows, word } = changeStrength(value);
  const rising = value > 0;
  return <span className={rising ? "text-emerald-300" : "text-rose-300"}>
    <span aria-hidden="true">{label} {(rising ? "▲" : "▼").repeat(arrows)}</span>
    <span className="sr-only">{label} {rising ? "rose" : "fell"} {word}</span>
  </span>;
}

function SummaryPill({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <span className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-full border border-stone-700/80 bg-stone-900/80 px-2 py-0.5 text-[11px] leading-tight text-stone-200">
    <span className="shrink-0 text-amber-200/90">{icon}</span><span className="min-w-0">{children}</span>
  </span>;
}

function relationshipChanges(impact: { trust?: number; warmth?: number; respectFear?: number }) {
  return [
    { label: "Trust", value: impact.trust },
    { label: "Warmth", value: impact.warmth },
    { label: "Respect", value: impact.respectFear },
  ].filter((change): change is { label: string; value: number } => change.value !== undefined && change.value !== 0);
}

export function TurnDetails({ tick, session, message, showRaw, onDeepenThought, onRevealThought }: {
  tick?: string;
  session?: GameSession;
  message?: ChatMessage;
  showRaw?: boolean;
  onDeepenThought?: (messageId: string, thoughtId: string) => Promise<string | null>;
  onRevealThought?: (messageId: string, thoughtId: string) => Promise<string | null>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const isPhone = usePhoneWidth();
  useEffect(() => {
    if (isPhone) detailsRef.current?.removeAttribute("open");
    else dialogRef.current?.close();
  }, [isPhone]);
  const { outcomes, knowledge, knowledgeNotes, clocks, cutOff, notes } = parseGmTick(tick ?? "");

  const enrichment = (() => {
    if (!session || !message || message.role !== "gm") return null;
    const names = new Map<string, string>();
    for (const character of [...session.characterFacts, ...(message.memoryBefore?.characterFacts ?? [])]) {
      if (character.name) names.set(character.id, character.name);
    }
    const playerId = session.characterFacts.find((character) => character.isPlayer)?.id;
    const entries = session.ledger.journal.filter((entry) => entry.turnNumber === message.turnNumber
      && (showRaw || relationshipMomentVisibleToPlayer(entry, playerId)));
    const impacts = entries.flatMap((entry) => (entry.socialImpact?.targets ?? []).map((target) => ({
      entryId: entry.id,
      entry: entry.text,
      name: names.get(target.id) ?? target.id,
      trust: target.trust, warmth: target.warmth, respectFear: target.respectFear,
    })));
    const inventoryLines = (message.inventoryDelta ?? []).map((line) => {
      if (line.kind === "added") return `+ ${line.name}${line.quantity > 1 ? ` ×${line.quantity}` : ""} — now with ${holderLabel(line, names)}`;
      if (line.kind === "removed") return `− ${line.name}${line.quantity > 1 ? ` ×${line.quantity}` : ""} — gone`;
      if (line.kind === "quantity") return `${line.name}: ${line.before} → ${line.after}`;
      return `${line.name} moved to ${holderLabel(line, names)}`;
    });
    return { entries, impacts, inventoryLines, dice: message.diceCheck };
  })();

  const kindColors: Record<string, string> = {
    promise: "border-amber-400/30 bg-amber-400/10 text-amber-200",
    secret: "border-purple-400/30 bg-purple-400/10 text-purple-200",
    joke: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
    betrayal: "border-red-400/30 bg-red-400/10 text-red-200",
  };
  const inlineThoughts = message?.inlineThoughts ?? [];
  const legacyThoughts = showRaw ? message?.thoughts ?? [] : [];
  const thoughtCount = inlineThoughts.length + legacyThoughts.length;
  const showTick = Boolean(showRaw && (outcomes.length || clocks.length || knowledge.length || knowledgeNotes.length || cutOff.length || notes.length));
  const hasContent = Boolean(
    thoughtCount || enrichment?.dice || enrichment?.entries.length || enrichment?.impacts.length
    || enrichment?.inventoryLines.length || showTick || message?.memoryRejections?.length || (showRaw && message?.rawText),
  );
  if (!hasContent) return null;

  const firstImpact = enrichment?.impacts[0];
  const summaryPills: Array<{ key: string; icon: ReactNode; content: ReactNode }> = [];
  if (thoughtCount) summaryPills.push({
    key: "thoughts", icon: <Brain size={12} aria-hidden="true" />,
    content: thoughtCount > 1 ? `${thoughtCount} thoughts` : `${session?.characterFacts.find(({ id }) => id === (inlineThoughts[0]?.characterId ?? legacyThoughts[0]?.characterId))?.name ?? "NPC"}'s thought`,
  });
  if (firstImpact) {
    const changes = relationshipChanges(firstImpact);
    if (changes.length) summaryPills.push({
      key: "relationship", icon: <Heart size={12} aria-hidden="true" />,
      content: <>{firstImpact.name} · {changes.map(({ label, value }, index) => <span key={label}>{index > 0 ? " · " : ""}<DeltaArrows label={label} value={value} /></span>)}</>,
    });
  }
  if (enrichment?.entries.length) summaryPills.push({
    key: "memories", icon: <BookOpen size={12} aria-hidden="true" />,
    content: `${enrichment.entries.length} ${enrichment.entries.length === 1 ? "memory" : "memories"}`,
  });
  if (enrichment?.dice) {
    const roll = enrichment.dice.roll;
    const outcome = roll ? String(roll.outcome).replace(/-/g, " ") : "";
    const result = enrichment.dice.visibility === "secret"
      ? "Hidden check"
      : roll && enrichment.dice.plan
        ? `Roll ${formatRollForDisplay(enrichment.dice.plan, roll)} · ${outcome}`
        : "Check";
    summaryPills.push({ key: "dice", icon: <Dices size={12} aria-hidden="true" />, content: result });
  }
  if (enrichment?.inventoryLines.length) {
    const added = message?.inventoryDelta?.filter((line) => line.kind === "added").length ?? 0;
    const allAdded = added === message?.inventoryDelta?.length;
    summaryPills.push({
      key: "items", icon: <Package size={12} aria-hidden="true" />,
      content: allAdded && added > 0 ? `+${added} ${added === 1 ? "item" : "items"}` : "Items moved",
    });
  }

  const detailsContent = () => <div className="grid gap-2.5 text-sm leading-relaxed text-stone-300 sm:grid-cols-2">
    {thoughtCount > 0 && <section className={card + " sm:col-span-2"}>
      <h3 className={heading}>Thoughts this turn</h3>
      <div className="space-y-2">
        {inlineThoughts.map((thought: InlineThought) => {
          const name = session?.characterFacts.find(({ id }) => id === thought.characterId)?.name ?? "NPC";
          return <div key={thought.id} className="min-w-0">
            <InlineThoughtMarker thought={thought} characterName={name} gmMode={Boolean(showRaw)} initiallyOpen={Boolean(showRaw || thought.shown)}
              onDeepen={onDeepenThought ? () => onDeepenThought(message?.id ?? "", thought.id) : undefined}
              onReveal={onRevealThought ? () => onRevealThought(message?.id ?? "", thought.id) : undefined} />
          </div>;
        })}
        {legacyThoughts.map((thought, index) => {
          const name = session?.characterFacts.find(({ id }) => id === thought.characterId)?.name ?? "NPC";
          return <div key={`legacy-${index}`} className="rounded-r-lg border-l-2 border-amber-300/70 bg-amber-950/30 px-3 py-2">
            <span className="mb-1 block text-[0.7rem] font-semibold uppercase tracking-wider text-amber-200/80">{name} thinks</span>
            <span className="block whitespace-pre-wrap text-sm italic text-amber-100">{thought.text}</span>
          </div>;
        })}
      </div>
    </section>}
    {enrichment?.dice && <section className={card}>
      <h3 className={heading}>Dice — {enrichment.dice.visibility === "secret" ? "secret check" : "public check"}</h3>
      <p className="mb-1.5 text-stone-100">{enrichment.dice.actionSummary}</p>
      <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr] sm:items-baseline">
        {enrichment.dice.roll && <>
          <dt className="text-xs font-medium text-amber-200">Outcome</dt>
          <dd className="capitalize">{String(enrichment.dice.roll.outcome).replace(/-/g, " ")}</dd>
          <dt className="text-xs font-medium text-stone-400">Roll</dt>
          <dd>{enrichment.dice.plan ? formatRollForDisplay(enrichment.dice.plan, enrichment.dice.roll) : ""}</dd>
        </>}
      </dl>
    </section>}
    {enrichment && enrichment.entries.length > 0 && <section className={card + " sm:col-span-2"}>
      <h3 className={heading}>Journal — what this turn committed to memory</h3>
      <ul className="space-y-1.5">
        {enrichment.entries.map((entry: JournalEntry) => (
          <li key={entry.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${kindColors[entry.kind] ?? "border-stone-700 bg-stone-800 text-stone-300"}`}>{entry.kind}</span>
            <span className={entry.status === "superseded" ? "line-through opacity-60" : ""}>{entry.text}</span>
            <span className="text-[10px] uppercase tracking-wide text-stone-500">{entry.provenance}</span>
          </li>
        ))}
      </ul>
    </section>}
    {enrichment && enrichment.impacts.length > 0 && <section className={card}>
      <h3 className={heading}>Relationship shifts</h3>
      <ul className="space-y-1">
        {enrichment.impacts.map((impact, index) => {
          const parts = relationshipChanges(impact);
          return <li key={`${impact.entryId}-${index}`}>
            <span className="font-medium text-stone-100">{impact.name}</span>
            <span className="ml-1 inline-flex flex-wrap gap-x-2">{parts.map(({ label, value }) => <DeltaArrows key={label} label={label} value={value} />)}</span>
            {parts.length === 0 && <span className="ml-1">moved</span>}
          </li>;
        })}
      </ul>
    </section>}
    {message?.memoryRejections?.length ? <section className={card + " sm:col-span-2"}>
      <h3 className={heading}>Not remembered</h3>
      <p className="mb-1.5">The story is saved as written. These notes about it did not fit the game&apos;s records, so the GM may not recall them later.</p>
      <Lines lines={message.memoryRejections} />
    </section> : null}
    {enrichment && enrichment.inventoryLines.length > 0 && <section className={card}>
      <h3 className={heading}>Inventory changes</h3>
      <Lines lines={enrichment.inventoryLines} />
    </section>}
    {showRaw && outcomes.length > 0 && <section className={card}>
      <h3 className={heading}>Outcome &amp; Pacing</h3>
      <ul className="flex flex-wrap gap-1.5">{outcomes.map((item, index) => (
        <li key={index} className="rounded-lg border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-amber-200">{item}</li>
      ))}</ul>
    </section>}
    {showRaw && clocks.length > 0 && <section className={card}>
      <h3 className={heading}>World Facts &amp; Clocks</h3>
      <Lines lines={clocks} />
    </section>}
    {showRaw && (knowledge.length > 0 || knowledgeNotes.length > 0) && <section className={card + " sm:col-span-2"}>
      <h3 className={heading}>NPC Knowledge Gate</h3>
      <div className="grid gap-2 lg:grid-cols-2 xl:grid-cols-3">
        {knowledge.map(({ name, knows, ignorant }, index) => (
          <div key={index} className="rounded-lg bg-stone-950/50 px-3 py-2">
            <h4 className="mb-1 font-medium text-stone-100">{name}</h4>
            <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr] sm:items-baseline">
              {knows && <><dt className="text-xs font-medium text-amber-200">Knows / Believes</dt><dd>{knows}</dd></>}
              {ignorant && <><dt className="text-xs font-medium text-stone-400">Ignorant of</dt><dd>{ignorant}</dd></>}
            </dl>
          </div>
        ))}
      </div>
      {knowledgeNotes.length > 0 && <Lines lines={knowledgeNotes} />}
    </section>}
    {showRaw && cutOff.length > 0 && <section className={card + " border-l-amber-400/50 sm:col-span-2"}>
      <h3 className={heading}>Scene Cut-Off Point</h3>
      <Lines lines={cutOff} />
    </section>}
    {showRaw && notes.length > 0 && <section className={card + " sm:col-span-2"}>
      <h3 className={heading}>Other turn notes</h3>
      <Lines lines={notes} />
    </section>}
    {showRaw && message?.rawText && <section className={card + " sm:col-span-2"}>
      <h3 className={heading}>Raw turn — exactly as generated, gm_tick and tags included</h3>
      <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-stone-950/70 p-3 font-mono text-xs leading-relaxed text-stone-400">{message.rawText}</pre>
    </section>}
  </div>;

  function openDetails(event: MouseEvent<HTMLElement>) {
    if (isPhone) {
      event.preventDefault();
      dialogRef.current?.showModal();
    }
  }

  return <>
    <details ref={detailsRef} className="disclosure" data-turn-details>
      <summary onClick={openDetails} className="flex flex-wrap items-center gap-1.5 rounded-md px-2 py-1.5 hover:bg-stone-800/70">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {summaryPills.length
            ? <>{summaryPills.slice(0, 4).map((pill) => <SummaryPill key={pill.key} icon={pill.icon}>{pill.content}</SummaryPill>)}
              {summaryPills.length > 4 && <SummaryPill icon={<span aria-hidden="true">+</span>}>{summaryPills.length - 4}</SummaryPill>}</>
            : "Details"}
        </span>
        <ChevronDown size={13} aria-hidden="true" className="ml-auto shrink-0" />
      </summary>
      {!isPhone && <div className="mt-2">{detailsContent()}</div>}
    </details>
    {isPhone && <dialog ref={dialogRef} className="modal fixed inset-x-0 bottom-0 m-0 !max-h-[80dvh] w-full max-w-none overflow-y-auto rounded-b-none rounded-t-2xl border-stone-700 bg-stone-950 p-0 text-stone-200 shadow-2xl backdrop:bg-stone-950/70"
      aria-label="Turn details" onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close();
      }}>
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-800 bg-stone-950/95 px-4 py-3">
        <h2 className="text-sm font-semibold text-stone-100">Turn details</h2>
        <button type="button" aria-label="Close turn details" className="icon-button" onClick={() => dialogRef.current?.close()}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <div className="p-3">{detailsContent()}</div>
    </dialog>}
  </>;
}
