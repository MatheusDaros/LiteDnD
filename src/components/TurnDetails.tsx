import { ChevronDown } from "lucide-react";
import { parseGmTick } from "@/lib/parser";
import type { ChatMessage, GameSession, InventoryItem, JournalEntry } from "@/lib/types";

const card = "min-w-0 rounded-xl border border-stone-800 bg-stone-900/80 p-3 [overflow-wrap:anywhere]";
const heading = "mb-2 text-xs font-semibold tracking-wide text-stone-200";

function Lines({ lines }: { lines: string[] }) {
  return <ul className="list-disc space-y-1 pl-4">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>;
}

function holderLabel(item: { holder: InventoryItem["holder"] }, names: Map<string, string>): string {
  if (item.holder.type === "player") return "you";
  if (item.holder.type === "character") return names.get(item.holder.characterId) ?? "an NPC";
  return "a place";
}

// the per-turn record of what extraction actually committed — this pane is deliberately
// spoiler-permissive: the player owns their browser state and asked to see the machinery
export function TurnDetails({ tick, session, message, showRaw }: { tick?: string; session?: GameSession; message?: ChatMessage; showRaw?: boolean }) {
  const { outcomes, knowledge, knowledgeNotes, clocks, cutOff, notes } = parseGmTick(tick ?? "");

  const enrichment = (() => {
    if (!session || !message || message.role !== "gm") return null;
    const names = new Map<string, string>();
    for (const character of [...session.characterFacts, ...(message.memoryBefore?.characterFacts ?? [])]) {
      if (character.name) names.set(character.id, character.name);
    }
    const entries = session.ledger.journal.filter((entry) => entry.turnNumber === message.turnNumber);
    const impacts = entries.flatMap((entry) => (entry.socialImpact?.targets ?? []).map((target) => ({
      entry: entry.text,
      name: names.get(target.id) ?? target.id,
      trust: target.trust, warmth: target.warmth, respectFear: target.respectFear,
    })));
    // inventory lines come from the delta captured when this turn's extraction committed,
    // never re-diffed at render — later dialogue batches would otherwise be misattributed here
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

  const hasContent = Boolean(
    enrichment?.dice || enrichment?.entries.length || enrichment?.impacts.length || enrichment?.inventoryLines.length
    || outcomes.length || clocks.length || knowledge.length || knowledgeNotes.length || cutOff.length || notes.length || message?.memoryRejections?.length || (showRaw && message?.rawText)
  );
  if (!hasContent) return null;

  return (
    <details className="disclosure" data-turn-details>
      <summary className="rounded-md px-2 py-1.5 hover:bg-stone-800/70">View details <ChevronDown size={13} aria-hidden="true" /></summary>
      <div className="mt-2 grid gap-2.5 text-sm leading-relaxed text-stone-300 sm:grid-cols-2">
        {enrichment?.dice && <section className={card}>
          <h3 className={heading}>Dice — {enrichment.dice.visibility === "secret" ? "secret check" : "public check"}</h3>
          <p className="mb-1.5 text-stone-100">{enrichment.dice.actionSummary}</p>
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[auto_1fr] sm:items-baseline">
            {enrichment.dice.roll && <>
              <dt className="text-xs font-medium text-amber-200">Outcome</dt>
              <dd className="capitalize">{String(enrichment.dice.roll.outcome).replace(/-/g, " ")}</dd>
              <dt className="text-xs font-medium text-stone-400">Roll</dt>
              <dd>{enrichment.dice.roll.total}{enrichment.dice.plan?.difficultyClass !== undefined ? ` vs DC ${enrichment.dice.plan.difficultyClass}` : ""}{enrichment.dice.roll.naturalRolls?.length ? ` (d20: ${enrichment.dice.roll.naturalRolls.join(", ")})` : ""}</dd>
            </>}
            {!enrichment.dice.roll && enrichment.dice.total !== undefined && <>
              <dt className="text-xs font-medium text-amber-200">Outcome</dt>
              <dd className="capitalize">{String(enrichment.dice.outcome ?? "").replace(/-/g, " ")}</dd>
              <dt className="text-xs font-medium text-stone-400">Roll</dt>
              <dd>{enrichment.dice.total}{enrichment.dice.difficultyClass !== undefined ? ` vs DC ${enrichment.dice.difficultyClass}` : ""}</dd>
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
              const parts = [
                impact.trust ? `trust ${impact.trust > 0 ? "+" : ""}${impact.trust}` : "",
                impact.warmth ? `warmth ${impact.warmth > 0 ? "+" : ""}${impact.warmth}` : "",
                impact.respectFear ? `respect/fear ${impact.respectFear > 0 ? "+" : ""}${impact.respectFear}` : "",
              ].filter(Boolean);
              return <li key={index}><span className="font-medium text-stone-100">{impact.name}</span>: {parts.join(", ") || "moved"}</li>;
            })}
          </ul>
        </section>}
        {message?.memoryRejections?.length ? <section className={card + " sm:col-span-2 border-amber-700/60"}>
          <h3 className={heading + " text-amber-200"}>Memory validation — rejected operations this turn</h3>
          <Lines lines={message.memoryRejections} />
        </section> : null}
        {enrichment && enrichment.inventoryLines.length > 0 && <section className={card}>
          <h3 className={heading}>Inventory changes</h3>
          <Lines lines={enrichment.inventoryLines} />
        </section>}
        {outcomes.length > 0 && <section className={card}>
          <h3 className={heading}>Outcome &amp; Pacing</h3>
          <ul className="flex flex-wrap gap-1.5">{outcomes.map((item, index) => (
            <li key={index} className="rounded-lg border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-amber-200">{item}</li>
          ))}</ul>
        </section>}
        {clocks.length > 0 && <section className={card}>
          <h3 className={heading}>World Facts &amp; Clocks</h3>
          <Lines lines={clocks} />
        </section>}
        {(knowledge.length > 0 || knowledgeNotes.length > 0) && <section className={card + " sm:col-span-2"}>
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
        {cutOff.length > 0 && <section className={card + " border-l-amber-400/50 sm:col-span-2"}>
          <h3 className={heading}>Scene Cut-Off Point</h3>
          <Lines lines={cutOff} />
        </section>}
        {notes.length > 0 && <section className={card + " sm:col-span-2"}>
          <h3 className={heading}>Other turn notes</h3>
          <Lines lines={notes} />
        </section>}
        {showRaw && message?.rawText && <section className={card + " sm:col-span-2"}>
          <h3 className={heading}>Raw turn — exactly as generated, gm_tick and tags included</h3>
          <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-stone-950/70 p-3 font-mono text-xs leading-relaxed text-stone-400">{message.rawText}</pre>
        </section>}
      </div>
    </details>
  );
}
