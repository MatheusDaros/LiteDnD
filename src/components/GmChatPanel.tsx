"use client";

import { ArrowUp, Coins, Info, Loader2, MessageSquare, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatGenerationCost, formatTokenCount, generationCostTokenCount, generationCostTotal, generationCostUnknownCount, generationCostLogLimit } from "@/lib/generationCosts";
import type { GameSession, GenerationCostKind } from "@/lib/types";
import { GAME_DIFFICULTIES, type GameDifficulty } from "@/lib/dice";
import { SheetDisplay } from "./SheetStep";
import { useCoarsePointer } from "./useCoarsePointer";
import { useActiveNarrator } from "./usePlayerProfile";
import { resolveRecommendationInProfile, type NarratorRecommendation } from "@/lib/narrator";
import { loadPlayerProfile, savePlayerProfile } from "@/lib/storage";


const costKindLabels: Record<GenerationCostKind, string> = {
  narration: "Narration",
  "memory-gate": "Memory gate",
  "memory-rank": "Memory recall",
  "turn-decisions": "Turn decisions",
  "dice-check-assessment": "Dice assessment",
  "dice-check-plan": "Dice planning",
  "ledger-extraction": "Memory extraction",
  "starting-relationships": "Starting relationships",
  "chapter-compression": "Chapter summaries",
  "identity-card": "Identity card",
  "npc-thought": "Character thought",
  "gm-chat": "GM chat",
  "speech-script": "Speech script",
  "speech-audio": "Speech audio",
  "image-direction": "Image direction",
  "scene-image": "Scene image",
  "portrait-image": "Portrait image",
  "music-theme": "Music theme",
  transcription: "Transcription",
  "campaign-title": "Campaign title",
  "conversation-summary": "Conversation summary",
  "danger-reading": "Danger tracking",
  other: "Other generation",
};

const costBasisLabels = {
  "token-usage": "token usage",
  "fixed-rate": "fixed rate",
  unpriced: "unpriced",
  unmetered: "usage unavailable",
} as const;

function timeLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown time";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function GenerationCostLog({ session }: { session: GameSession }) {
  const entries = session.generationCosts ?? [];
  const total = generationCostTotal(entries);
  const unknownCosts = generationCostUnknownCount(entries);
  const hasPricedEntries = entries.some((entry) => entry.costUsd !== undefined);
  const tokens = entries.reduce((sum, entry) => sum + generationCostTokenCount(entry), 0);
  const latest = entries.slice().reverse();
  return <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5" aria-label="Generation cost log">
    <div className="grid grid-cols-3 gap-2">
      <div className="rounded-xl border border-stone-800 bg-stone-950/35 p-3">
        <p className="eyebrow">Logged estimate</p>
        <p className="mt-1 font-serif text-xl text-amber-100">{hasPricedEntries || !entries.length ? formatGenerationCost(total) : "Unknown"}</p>
        {unknownCosts > 0 && <p className="mt-0.5 text-[10px] leading-tight text-stone-500">+{unknownCosts} unknown</p>}
      </div>
      <div className="rounded-xl border border-stone-800 bg-stone-950/35 p-3">
        <p className="eyebrow">Entries</p>
        <p className="mt-1 font-serif text-xl text-stone-100">{entries.length}</p>
      </div>
      <div className="rounded-xl border border-stone-800 bg-stone-950/35 p-3">
        <p className="eyebrow">Tokens</p>
        <p className="mt-1 font-serif text-xl text-stone-100">{formatTokenCount(tokens)}</p>
      </div>
    </div>
    <p className="mt-3 text-xs leading-relaxed text-stone-500">
      Local estimates from API-reported usage or published fixed rates, not an invoice. Retries are separate billable entries; the newest {generationCostLogLimit} entries are kept in this browser.
    </p>
    {!entries.length ? <div className="journal-card mt-4 text-sm leading-relaxed text-stone-400">
      No generation costs are recorded for this campaign yet. Costs appear after narration, memory extraction, speech, images, music, or GM chat generation completes.
    </div> : <ol className="mt-4 space-y-2">
      {latest.map((entry) => <li key={entry.id} className="rounded-xl border border-stone-800 bg-stone-950/28 px-3 py-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-stone-100">
              {costKindLabels[entry.kind]}{entry.turnNumber !== undefined ? <span className="text-stone-500"> · turn {entry.turnNumber}</span> : null}
            </p>
            <p className="mt-0.5 truncate text-xs text-stone-500">{entry.model}{entry.detail ? ` · ${entry.detail}` : ""}</p>
          </div>
          <p className={`shrink-0 text-sm font-semibold ${entry.costUsd === undefined ? "text-stone-500" : "text-amber-100"}`}>{formatGenerationCost(entry.costUsd)}</p>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-stone-500">
          <span>{timeLabel(entry.createdAt)}</span>
          {entry.inputTokens + entry.outputTokens + entry.thinkingTokens > 0 ? <>
            <span>{formatTokenCount(entry.inputTokens)} in</span>
            <span>{formatTokenCount(entry.outputTokens + entry.thinkingTokens)} out</span>
          </> : entry.totalTokens > 0 ? <span>{formatTokenCount(entry.totalTokens)} total</span> : null}
          <span>{costBasisLabels[entry.costBasis]}</span>
        </div>
      </li>)}
    </ol>}
  </div>;
}


function CharacterPanel({ session, busy, tweakBusy, onChangeDifficulty, onTweakSheet }: {
  session: GameSession;
  busy: boolean;
  tweakBusy: boolean;
  onChangeDifficulty: (difficulty: GameDifficulty) => void;
  onTweakSheet: (instruction: string) => Promise<void>;
}) {
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState("");
  const difficultyButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const mechanics = session.playerMechanics;
  const playerFacts = session.characterFacts?.find((character) => character.isPlayer);
  const playerHealth = playerFacts?.healthState;
  const playerConditions = playerFacts?.conditions ?? [];
  const carriedInventory = session.ledger.inventory
    .filter((item) => item.holder.type === "player")
    .map((item) => ({ name: item.name, quantity: item.quantity, description: item.state ?? "" }));

  function moveDifficulty(index: number, delta: number) {
    const nextIndex = (index + delta + GAME_DIFFICULTIES.length) % GAME_DIFFICULTIES.length;
    onChangeDifficulty(GAME_DIFFICULTIES[nextIndex]);
    window.requestAnimationFrame(() => difficultyButtons.current[nextIndex]?.focus());
  }

  async function submitTweak() {
    const text = instruction.trim();
    if (!text || tweakBusy) return;
    setError("");
    try {
      await onTweakSheet(text);
      setInstruction("");
    } catch {
      setError("The sheet could not be revised. Try again.");
    }
  }

  return <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5" aria-label="Character sheet">
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-stone-100">Difficulty</h3>
      <p className="text-xs leading-relaxed text-stone-500">Applies to future turns. The existing sheet is never rewritten retroactively.</p>
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Game difficulty">
        {GAME_DIFFICULTIES.map((difficulty, index) => {
          const active = session.difficulty === difficulty;
          return <button key={difficulty} type="button" role="radio" aria-checked={active} tabIndex={active ? 0 : -1} disabled={busy}
            ref={(element) => { difficultyButtons.current[index] = element; }}
            onClick={() => onChangeDifficulty(difficulty)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                moveDifficulty(index, 1);
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                moveDifficulty(index, -1);
              }
            }}
            className={`rounded-lg border px-2 py-2 text-sm capitalize transition disabled:opacity-50 ${active ? "border-amber-400/60 bg-amber-400/10 font-medium text-amber-100" : "border-stone-700 text-stone-400 hover:border-stone-500 hover:text-stone-200"}`}>
            {difficulty}
          </button>;
        })}
      </div>
    </section>

    {(playerHealth || playerConditions.length) ? <section className="space-y-2 border-t border-stone-800 pt-4">
      <h3 className="text-sm font-semibold text-stone-100">Condition</h3>
      {playerHealth ? <p className="text-xs"><span className="text-stone-500">Health: </span><span className={`font-medium ${/critically|incapacitat/i.test(playerHealth) ? "text-red-300" : "text-amber-200"}`}>{playerHealth}</span></p> : null}
      {playerConditions.length ? <ul className="flex flex-wrap gap-1.5">
        {playerConditions.map((condition) => <li key={condition} className="rounded-full border border-red-900/60 bg-red-950/30 px-2.5 py-1 text-xs text-red-200">{condition}</li>)}
      </ul> : null}
    </section> : null}

    {mechanics ? <>
      <section className="space-y-3 border-t border-stone-800 pt-4">
        <h3 className="text-sm font-semibold text-stone-100">Sheet</h3>
        <SheetDisplay proposal={{ mechanics, startingInventory: carriedInventory }} compact inventoryTitle="Carried inventory" emptyInventoryLabel="No tracked items carried right now." />
      </section>

      {mechanics.progress.length ? <section className="space-y-2 border-t border-stone-800 pt-4">
        <h3 className="text-sm font-semibold text-stone-100">Progress in motion</h3>
        <ul className="space-y-2">
          {mechanics.progress.map((entry) => <li key={`${entry.kind}:${entry.target}`} className="text-xs">
            <div className="mb-1 flex justify-between gap-2 text-stone-300">
              <span className="capitalize">{entry.target} <span className="text-stone-500">({entry.kind})</span></span>
              <span className="tabular-nums text-stone-500">{Math.round(entry.amount * 100)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-stone-800">
              <div className="h-full rounded-full bg-amber-400/80" style={{ width: `${entry.amount * 100}%` }} />
            </div>
          </li>)}
        </ul>
      </section> : null}

      {mechanics.growthLog.length ? <section className="space-y-2 border-t border-stone-800 pt-4">
        <h3 className="text-sm font-semibold text-stone-100">Growth log</h3>
        <ol className="space-y-2">
          {[...mechanics.growthLog].reverse().map((entry) => <li key={entry.id} className="rounded-lg border border-stone-800 bg-stone-950/30 px-3 py-2 text-xs leading-relaxed">
            <p className="text-stone-200"><span className="capitalize text-amber-100">{entry.target}</span> · {entry.before} → <strong className="text-emerald-300">{entry.after}</strong></p>
            <p className="mt-0.5 text-stone-500">{entry.rationale}</p>
          </li>)}
        </ol>
      </section> : null}

      {session.difficulty !== "sandbox" ? <section className="space-y-2 border-t border-stone-800 pt-4">
        <h3 className="text-sm font-semibold text-stone-100">Revise the sheet</h3>
        <p className="text-xs leading-relaxed text-stone-500">Describe changes in words. The adjudicator applies what the difficulty and the world’s fiction allow — nothing more.</p>
        <div className="flex items-end gap-2">
          <textarea rows={2} value={instruction} disabled={tweakBusy} aria-label="Sheet revision request"
            placeholder="“I've been training with the militia”…"
            className="field block min-w-0 flex-1 resize-none px-2.5! py-2! text-sm disabled:opacity-60"
            onChange={(event) => setInstruction(event.target.value)} />
          <button type="button" className="button button-primary px-3 py-2" disabled={tweakBusy || !instruction.trim()} onClick={() => void submitTweak()} aria-label="Apply sheet revision">
            {tweakBusy ? <Loader2 className="animate-spin" size={15} aria-hidden="true" /> : <ArrowUp size={15} aria-hidden="true" />}
          </button>
        </div>
        {error ? <p role="alert" className="text-xs text-red-300">{error}</p> : null}
      </section> : null}
    </> : <p className="journal-card text-sm text-stone-400">This campaign has no mechanical sheet — it was created before sheets existed or in a freeform style.</p>}
  </div>;
}

export function GmChatPanel({ session, hasKey, onClose, onAsk, onRemoveTweaks, onChangeDifficulty, onTweakSheet, initialView = "chat" }: {
  session: GameSession;
  hasKey: boolean;
  onClose: () => void;
  onAsk: (question: string, createdAt: number) => Promise<void>;
  onRemoveTweaks: (values: string[]) => void;
  onChangeDifficulty: (difficulty: GameDifficulty) => void;
  onTweakSheet: (instruction: string) => Promise<void>;
  initialView?: "chat" | "character" | "costs";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<"chat" | "character" | "costs">(initialView);
  const [tweakBusy, setTweakBusy] = useState(false);
  const coarsePointer = useCoarsePointer();
  const { persona, profile } = useActiveNarrator();
  const pendingRecommendations = profile.recommendations.filter(
    (recommendation) => recommendation.narratorId === persona.id && recommendation.status === "pending",
  );

  function resolveRecommendation(recommendation: NarratorRecommendation, verdict: "accepted" | "dismissed") {
    savePlayerProfile(resolveRecommendationInProfile(loadPlayerProfile(), recommendation.id, verdict));
  }

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    const element = feed.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [pending, session.gmChat, pendingRecommendations.length]);

  function removeTweaks(values: string[]) {
    setError("");
    try {
      onRemoveTweaks(values);
    } catch {
      setError("The game tweaks could not be updated.");
    }
  }

  async function ask(createdAt: number) {
    if (!hasKey || pending || !question.trim()) return;
    setPending(true);
    setError("");
    try {
      await onAsk(question.trim(), createdAt);
      setQuestion("");
    } catch {
      setError("The GM could not reply or save the chat. Check Settings and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="gm-chat-title" className="modal drawer overflow-hidden">
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-800 p-4 sm:p-5">
          <div>
            <p className="eyebrow"><Info size={14} aria-hidden="true" /> Out of character</p>
            <h2 id="gm-chat-title" className="mt-1 font-serif text-2xl">GM Tools · {persona.name}</h2>
            <p className="mt-1 text-sm text-stone-400">Ask out-of-character questions, tune narration, or inspect costs. Chat won’t advance the game, but answers can spoil hidden truths.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Close GM Tools" onClick={onClose}><X size={17} /></button>
        </header>
        <nav aria-label="GM tools" className="grid shrink-0 grid-cols-3 gap-1 border-b border-stone-800 bg-stone-950/30 p-2">
          <button type="button" aria-pressed={view === "chat"} onClick={() => setView("chat")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm transition ${view === "chat" ? "bg-amber-400/15 font-medium text-amber-100" : "text-stone-400 hover:bg-stone-800 hover:text-stone-200"}`}>
            <MessageSquare size={14} aria-hidden="true" /> GM Chat
          </button>
          <button type="button" aria-pressed={view === "character"} onClick={() => setView("character")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm transition ${view === "character" ? "bg-amber-400/15 font-medium text-amber-100" : "text-stone-400 hover:bg-stone-800 hover:text-stone-200"}`}>
            <UserRound size={14} aria-hidden="true" /> Character
          </button>
          <button type="button" aria-pressed={view === "costs"} onClick={() => setView("costs")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm transition ${view === "costs" ? "bg-amber-400/15 font-medium text-amber-100" : "text-stone-400 hover:bg-stone-800 hover:text-stone-200"}`}>
            <Coins size={14} aria-hidden="true" /> Costs
          </button>
        </nav>
        {view === "costs" ? <GenerationCostLog session={session} /> : view === "character" ? <CharacterPanel session={session} busy={false} tweakBusy={tweakBusy}
          onChangeDifficulty={onChangeDifficulty}
          onTweakSheet={async (instruction) => {
            setTweakBusy(true);
            try { await onTweakSheet(instruction); } finally { setTweakBusy(false); }
          }} /> : <>
        {session.narrationTweaks.length > 0 && <section aria-label="Active Game Tweaks" className="shrink-0 space-y-2 border-b border-stone-800 bg-stone-950/20 p-4 sm:px-5">
          <h3 className="text-sm font-semibold text-stone-100">Active Game Tweaks</h3>
          <ul className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {session.narrationTweaks.map((rule) => <li key={rule} className="flex max-w-full items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 py-1 pl-2.5 pr-1.5 text-xs text-amber-100">
              <span className="[overflow-wrap:anywhere]">{rule}</span>
              <button type="button" className="shrink-0 rounded-full p-1 hover:bg-amber-400/20" onClick={() => removeTweaks([rule])} aria-label={`Remove tweak: ${rule}`}><X size={12} /></button>
            </li>)}
          </ul>
        </section>}
        <div ref={feed} aria-label="GM Chat messages" role="log" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {!session.gmChat.length && !pending && <div className="journal-card space-y-2 text-sm text-stone-400">
            <p>Try asking “What do we know about the harbor?” or “From now on, write in shorter paragraphs.”</p>
            <p className="text-xs text-amber-200/80">Out-of-character answers may reveal hidden motives, secrets, or off-screen events.</p>
          </div>}
          {session.gmChat.map((message) => {
            const applied = (message.appliedTweaks ?? (message.appliedTweak ? [message.appliedTweak] : []))
              .filter((rule) => session.narrationTweaks.includes(rule));
            return <article key={message.id} className={`max-w-[92%] rounded-xl border px-3 py-2.5 text-sm leading-relaxed ${message.role === "user" ? "ml-auto border-amber-400/20 bg-amber-400/10" : "border-stone-800 bg-stone-900"}`}>
              <p className="eyebrow mb-1">{message.role === "user" ? "You" : "GM"}</p>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
              {applied.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-200">
                <span className="rounded-full bg-amber-400/10 px-2 py-1">Added {applied.length} {applied.length === 1 ? "game tweak" : "game tweaks"}</span>
                <button type="button" className="underline underline-offset-2" onClick={() => removeTweaks(applied)}>Undo</button>
              </div>}
            </article>;
          })}
          {pendingRecommendations.map((recommendation) => <aside key={recommendation.id} className="rounded-xl border border-amber-300/35 bg-amber-400/8 px-3.5 py-3">
            <p className="eyebrow mb-1.5">{persona.name} noticed something about you</p>
            <p className="text-sm leading-relaxed text-stone-200">{recommendation.proposal}</p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-amber-100 [overflow-wrap:anywhere]">“{recommendation.note}”</p>
            <div className="mt-2.5 flex items-center gap-2">
              <button type="button" onClick={() => resolveRecommendation(recommendation, "accepted")}
                className="rounded-lg bg-amber-400 px-2.5 py-1 text-xs font-semibold text-stone-950 transition hover:bg-amber-300">
                Yes, remember this
              </button>
              <button type="button" onClick={() => resolveRecommendation(recommendation, "dismissed")}
                className="btn-ghost rounded-lg px-2.5 py-1 text-xs">
                Dismiss
              </button>
            </div>
          </aside>)}
          {pending && <p role="status" className="text-sm text-stone-400">The GM is replying…</p>}
        </div>
        <form className="shrink-0 space-y-2 border-t border-stone-800 p-4 sm:px-5" onSubmit={(event) => { event.preventDefault(); void ask(Date.now()); }}>
          {!hasKey && <p className="text-xs text-stone-400">Add a Google AI Studio key in Settings to chat with the GM.</p>}
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/90 transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
            <textarea className="block w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-sm leading-relaxed placeholder:text-stone-400 focus-visible:outline-none! disabled:opacity-60" rows={2} aria-label="Ask the GM" placeholder="Ask the GM a question…" disabled={pending}
              value={question} onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
              }} />
            <div className="flex items-center justify-between gap-3 pb-2 pl-3.5 pr-2">
              <p className="text-xs leading-snug text-stone-500"> Enter adds a new line · Ask GM submits </p>
              <button type="submit" className="button button-primary shrink-0 rounded-xl!" disabled={!hasKey || pending || !question.trim()}>
                <ArrowUp size={16} aria-hidden="true" /> Ask GM
              </button>
            </div>
          </div>
        </form>
        </>}
      </div>
    </dialog>
  );
}
