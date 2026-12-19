import { ChevronDown } from "lucide-react";
import { parseGmTick } from "@/lib/parser";

const card = "min-w-0 rounded-xl border border-stone-800 bg-stone-900/80 p-3 [overflow-wrap:anywhere]";
const heading = "mb-2 text-xs font-semibold tracking-wide text-stone-200";

function Lines({ lines }: { lines: string[] }) {
  return <ul className="list-disc space-y-1 pl-4">{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>;
}

export function TurnDetails({ tick }: { tick: string }) {
  const { outcomes, knowledge, knowledgeNotes, clocks, cutOff, notes } = parseGmTick(tick);
  return (
    <details className="disclosure" data-turn-details>
      <summary className="rounded-md px-2 py-1.5 hover:bg-stone-800/70">View details <ChevronDown size={13} aria-hidden="true" /></summary>
      <div className="mt-2 grid gap-2.5 text-sm leading-relaxed text-stone-300 sm:grid-cols-2">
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
      </div>
    </details>
  );
}
