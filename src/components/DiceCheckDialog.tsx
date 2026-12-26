"use client";

import { Dices, EyeOff, Flame, Loader2, MessageCircle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  ABILITY_LABELS, DICE_OUTCOME_TIERS, abilityScoreModifier, calculateDiceOdds, findSkill, formatOdds, formatRollForDisplay, playerMechanics, totalCheckModifier,
  type DiceOutcomeBrief, type DiceOutcomeTier, type PendingDiceCheck,
} from "@/lib/dice";
import type { GameSession, UiConfig } from "@/lib/types";
import { InfoTip } from "./InfoTip";

const TIER_LABELS: Record<DiceOutcomeTier, string> = {
  criticalSuccess: "Critical success",
  success: "Success",
  mixed: "Mixed",
  failure: "Failure",
  criticalFailure: "Critical failure",
};

const TIER_COLORS: Record<DiceOutcomeTier, string> = {
  criticalSuccess: "bg-emerald-300",
  success: "bg-emerald-500",
  mixed: "bg-amber-400",
  failure: "bg-orange-500",
  criticalFailure: "bg-red-500",
};

function ModifierBreakdown({ session, pending }: { session: GameSession; pending: PendingDiceCheck }) {
  const mechanics = playerMechanics(session);
  const { plan } = pending;
  return (
    <div className="space-y-1.5">
      {plan.components.map((component, index) => {
        const ability = abilityScoreModifier(mechanics, component.ability);
        const proficiency = findSkill(mechanics, component.skill) ? mechanics.proficiencyBonus : 0;
        const parts = [
          { label: ABILITY_LABELS[component.ability], value: ability },
          ...(proficiency ? [{ label: component.skill ?? "proficiency", value: proficiency }] : []),
          ...(component.situationalModifier ? [{ label: "circumstance", value: component.situationalModifier }] : []),
        ];
        return (
          <div key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-300">
            {plan.components.length > 1 ? <span className="w-full text-xs font-medium uppercase tracking-wide text-stone-500">{component.label}{component.advantage !== "normal" ? ` · ${component.advantage}` : ""}</span> : null}
            {parts.map((part) => (
              <span key={part.label}>{part.label} <strong className={part.value >= 0 ? "text-emerald-300/90" : "text-red-300/90"}>{part.value >= 0 ? "+" : ""}{part.value}</strong></span>
            ))}
            <span className="text-stone-500">= total {totalCheckModifier(mechanics, component) >= 0 ? "+" : ""}{totalCheckModifier(mechanics, component)} vs DC {component.difficultyClass}</span>
          </div>
        );
      })}
      {plan.components.length === 1 && plan.components[0].advantage !== "normal" ? <p className="text-xs text-amber-200/90">Rolled with {plan.components[0].advantage}.</p> : null}
    </div>
  );
}

const RISKS = {
  danger: { icon: Flame, label: "May lead to danger", tone: "text-red-300" },
  talk: { icon: MessageCircle, label: "May lead to a conversation", tone: "text-emerald-300" },
};

function OutcomeRisk({ kind, why }: NonNullable<DiceOutcomeBrief["mayLeadTo"]>) {
  const { icon: Icon, label, tone } = RISKS[kind];
  return <InfoTip label={label} text={`${label}: ${why}`} align="start" icon={<Icon size={14} className={tone} aria-hidden="true" />} />;
}

export function DiceCheckDialog({ session, streaming, ui, busy, compact = false, failure, onConfirm, onCancel }: {
  session: GameSession;
  streaming: boolean;
  ui: Pick<UiConfig, "diceConfirmMode" | "diceConfirmSeconds">;
  busy: boolean;
  compact?: boolean;
  /** Why the narration stopped, when this session saw it fail. */
  failure?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const pending = session.pendingDiceCheck;
  const [countdown, setCountdown] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  const autoFired = useRef<string | undefined>(undefined);
  const overlay = useRef<HTMLDivElement>(null);
  const plan = pending?.plan;

  useEffect(() => {
    if (!pending || pending.status !== "awaiting-confirmation" || busy) return;
    if (ui.diceConfirmMode === "auto") {
      if (autoFired.current === pending.plan.id) return;
      autoFired.current = pending.plan.id;
      onConfirm();
      return;
    }
    if (ui.diceConfirmMode !== "countdown") return;
    if (autoFired.current === pending.plan.id) return;
    setCountdown(ui.diceConfirmSeconds);
    setPaused(false);
    let remainingMs = ui.diceConfirmSeconds * 1000;
    let sliceStarted = Date.now();
    const timer = window.setInterval(() => {
      if (pausedRef.current) {
        sliceStarted = Date.now();
        return;
      }
      remainingMs -= Date.now() - sliceStarted;
      sliceStarted = Date.now();
      if (remainingMs <= 0) {
        window.clearInterval(timer);
        autoFired.current = pending.plan.id;
        onConfirm();
      } else {
        setCountdown(remainingMs / 1000);
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      setCountdown(null);
    };
  }, [pending, busy, ui.diceConfirmMode, ui.diceConfirmSeconds, onConfirm]);

  useEffect(() => {
    if (!compact && pending?.status === "awaiting-confirmation") overlay.current?.focus({ preventScroll: true });
  }, [compact, pending?.status, pending?.plan.id]);

  if (!pending || !plan) return null;
  // While the turn stream is active, progress and then the transcript carry the story — the modal must not cover them.
  // If streaming fails the pending check survives and the dialog returns in the interrupted state.
  if (pending.status === "awaiting-narration" && streaming) return null;
  const mechanics = playerMechanics(session);
  const odds = calculateDiceOdds(plan, mechanics);
  const visibleTiers = DICE_OUTCOME_TIERS.filter((tier) => tier !== "mixed" || plan.components.length > 1);
  const awaitingConfirmation = pending.status === "awaiting-confirmation";
  const rolling = pending.status === "awaiting-narration" && !streaming;
  const interrupted = pending.status === "awaiting-narration" && !busy && !streaming;
  const secret = plan.visibility === "secret";

  return (
    <div className={compact
      ? "mx-auto w-full max-w-xl"
      : "dice-prompt fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-3 outline-none backdrop-blur-sm sm:items-center sm:p-6"}
      role="dialog" aria-modal={compact ? undefined : true} aria-label="Dice check" ref={overlay} tabIndex={compact ? undefined : -1}
      onKeyDown={(event) => {
        if (!compact && event.key === "Escape" && awaitingConfirmation) {
          event.preventDefault();
          onCancel();
        }
      }}>
      <div className="journal-card flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden border-stone-600 p-0! shadow-2xl">
        {awaitingConfirmation ? <>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-[0.9rem]" tabIndex={0} aria-label="Check details">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow mb-1"><Dices size={14} aria-hidden="true" /> {plan.checkType === "saving-throw" ? "Saving throw" : "Skill check"}{secret ? " · secret" : ""}</p>
              <h2 className="font-serif text-2xl tracking-tight">{plan.actionSummary}</h2>
            </div>
            <button type="button" className="button px-2 py-1.5" onClick={onCancel} aria-label="Cancel action"><X size={16} /></button>
          </div>

          {secret ? <p className="flex items-center gap-2 rounded-lg border border-stone-700 bg-stone-900/60 px-3 py-2 text-xs text-stone-300">
            <EyeOff size={14} aria-hidden="true" /> The result stays hidden — your character may not know how this went.
          </p> : null}

          <ModifierBreakdown session={session} pending={pending} />

          {/* one card per outcome: the probability and the consequence belong together —
              the player weighs "what happens" and "how likely" as one decision */}
          <div className="space-y-2 border-t border-stone-800 pt-3" aria-label="What could happen">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">What could happen</h3>
            {plan.components.length > 1 && <p className="text-xs leading-snug text-stone-400">This takes {plan.components.length} rolls. Success needs all of them; mixed means only some work.</p>}
            <ul className="space-y-2">
              {visibleTiers.map((tier) => (
                <li key={tier} className="rounded-lg border border-stone-800 bg-stone-900/50 px-3 py-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${TIER_COLORS[tier]}`} aria-hidden="true" />
                    <span className="shrink-0 font-medium text-stone-300">{TIER_LABELS[tier]}</span>
                    {!secret && plan.outcomes[tier].mayLeadTo && <OutcomeRisk {...plan.outcomes[tier].mayLeadTo} />}
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-stone-800">
                      <div className={`odds-bar h-full rounded-full ${TIER_COLORS[tier]}`} style={{ width: `${Math.max(odds[tier], odds[tier] > 0 ? 2 : 0)}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-right tabular-nums text-stone-300">{formatOdds(odds[tier])}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-snug text-stone-300">{plan.outcomes[tier].publicSummary}</p>
                </li>
              ))}
            </ul>
          </div>

        </div>
        {/* outside the scrolling area, so the roll button always stays on screen */}
        <div className="shrink-0 space-y-2 border-t border-stone-800 p-[0.9rem]">
          <div className="flex items-center justify-between gap-3">
            <button type="button" className="button" disabled={busy} onClick={onCancel}>Cancel</button>
            {countdown !== null ? <button type="button" className="button px-3" onClick={() => setPaused((current) => !current)}>
              {paused ? "Resume" : "Pause"}
            </button> : null}
            <button type="button" className="button button-primary" disabled={busy} onClick={onConfirm}>
              <Dices size={16} aria-hidden="true" /> Roll the dice{countdown !== null ? ` (${Math.ceil(countdown)})` : ""}
            </button>
          </div>
          {countdown !== null ? <p className="text-center text-xs text-stone-500">{paused ? "Countdown paused — resume when ready." : `Rolling automatically in ${Math.ceil(countdown)}… cancel to reconsider.`}</p> : null}
        </div>
        </> : null}

        {!awaitingConfirmation ? <div className="space-y-4 overflow-y-auto px-[0.9rem] py-8 text-center">
          {rolling && busy ? <>
            <Dices size={40} aria-hidden="true" className="mx-auto animate-spin text-amber-300" style={{ animationDuration: "1.1s" }} />
            <p className="font-serif text-xl">{secret ? "Fate is being decided…" : "The dice are cast…"}</p>
            {!secret && pending.roll ? <p className="text-sm text-stone-400">
              {formatRollForDisplay(plan, pending.roll)}
            </p> : null}
          </> : null}
          {interrupted ? <>
            <p className="font-serif text-xl">The narration was interrupted.</p>
            <p className="text-sm leading-relaxed text-stone-400">{failure || "Your roll is saved and will not change. Continue the story with the same result."}</p>
            {!secret && pending.roll ? <p className="text-sm text-stone-300">
              {formatRollForDisplay(plan, pending.roll)} — {TIER_LABELS[pending.roll.outcome]}
            </p> : null}
            <div className="flex justify-center gap-3 pt-2">
              <button type="button" className="button button-primary" disabled={busy} onClick={onConfirm}>
                {busy ? <Loader2 className="animate-spin" size={16} aria-hidden="true" /> : null} Continue the story
              </button>
            </div>
          </> : null}
        </div> : null}
      </div>
    </div>
  );
}
