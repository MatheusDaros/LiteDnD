"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DiceCheckPlan, DiceOutcomeTier, DiceRollResult } from "@/lib/dice";
import { D20 } from "./D20";

export interface DiceReveal {
  sessionId: string;
  plan: DiceCheckPlan;
  roll: DiceRollResult;
}

const ROLL_MS = 1500;
const READ_MS = 2100;
const READ_MS_PER_EXTRA_COMPONENT = 500;
const SECRET_READ_MS = 1300;
const LEAVE_MS = 260;

const OUTCOMES: Record<DiceOutcomeTier, { label: string; color: string }> = {
  criticalSuccess: { label: "Critical success", color: "#7ff0c0" },
  success: { label: "Success", color: "#5fd6a0" },
  mixed: { label: "Mixed success", color: "#f3c463" },
  failure: { label: "Failure", color: "#fb9a5b" },
  criticalFailure: { label: "Critical failure", color: "#ff7272" },
};

/** Index of the die that counted; the other one was dropped by advantage or disadvantage. */
function keptIndex(naturalRolls: number[], keptRoll: number): number {
  return Math.max(0, naturalRolls.indexOf(keptRoll));
}

/** Plays a committed roll over the scene while the turn is already being written behind it. */
export function DiceRollReveal({ reveal, onDone }: { reveal: DiceReveal; onDone: () => void }) {
  const { plan, roll } = reveal;
  const [stage, setStage] = useState<"rolling" | "landed" | "leaving">(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "landed" : "rolling");
  const dialog = useRef<HTMLDialogElement>(null);
  const onDoneRef = useRef(onDone);
  const secret = plan.visibility === "secret";
  const componentCount = roll.componentRolls.length;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const readMs = secret ? SECRET_READ_MS : READ_MS + (componentCount - 1) * READ_MS_PER_EXTRA_COMPONENT;
    const timer = window.setTimeout(() => {
      if (stage === "rolling") setStage("landed");
      else if (stage === "landed") setStage("leaving");
      else onDoneRef.current();
    }, stage === "rolling" ? ROLL_MS : stage === "landed" ? readMs : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [stage, secret, componentCount]);

  useEffect(() => {
    if (stage !== "landed" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A hidden roll always buzzes the same way, so it gives nothing away.
    const pattern = secret ? 20 : roll.outcome === "criticalSuccess" ? [30, 50, 30, 50, 90] : roll.outcome === "criticalFailure" ? [180] : 30;
    navigator.vibrate?.(pattern);
  }, [stage, secret, roll.outcome]);

  const settled = stage !== "rolling";
  const outcome = OUTCOMES[roll.outcome];
  const diceCount = roll.componentRolls.reduce((sum, { naturalRolls }) => sum + naturalRolls.length, 0);
  const size = diceCount === 1 ? 184 : diceCount <= 2 ? 136 : diceCount <= 4 ? 92 : 66;
  const effect = secret || !settled ? undefined : roll.outcome;

  return <dialog ref={dialog} className="dice-reveal" aria-label="Dice roll" data-stage={stage} data-effect={effect}
    style={{ "--outcome": secret ? "#cbbfae" : outcome.color } as CSSProperties}
    onCancel={(event) => {
      event.preventDefault();
      setStage("leaving");
    }}>
    <button type="button" autoFocus className="dice-reveal-surface"
      aria-label={settled ? "Dismiss dice result" : "Skip dice animation"}
      onClick={() => setStage(settled ? "leaving" : "landed")}>
      <span className="dice-reveal-content">
        <span className="font-serif text-xl text-stone-100 sm:text-2xl">{plan.actionSummary}</span>
        <span className="dice-reveal-dice" data-paired={componentCount > 2 || undefined}>
          {settled && <span className="dice-reveal-glow" aria-hidden="true" />}
          {effect === "criticalSuccess" && <span className="dice-reveal-sparks" aria-hidden="true">
            {Array.from({ length: 18 }, (_, index) => <i key={index} style={{ "--angle": `${index * 20}deg`, "--reach": `${7 + (index % 3) * 2.2}rem` } as CSSProperties} />)}
          </span>}
          {roll.componentRolls.map((component, index) => {
            const kept = keptIndex(component.naturalRolls, component.keptRoll);
            const modifier = component.total - component.keptRoll;
            return <span key={index} className="flex flex-col items-center gap-2">
              <span className="flex justify-center">
                {component.naturalRolls.map((natural, die) => <span key={die}
                  className={`transition duration-300 ${settled && !secret && die !== kept ? "scale-90 opacity-35 grayscale" : ""}`}>
                  <D20 result={secret ? null : natural} size={size} duration={ROLL_MS - 120 * die} settled={settled} />
                </span>)}
              </span>
              {!secret && <span className={`dice-reveal-detail ${settled ? "" : "invisible"}`}>
                {componentCount > 1 && <span className="block font-medium text-stone-200">{plan.components[index]?.label}</span>}
                {component.keptRoll} {modifier < 0 ? "−" : "+"} {Math.abs(modifier)} = <strong className="text-base text-stone-50">{component.total}</strong>
                <span className="text-stone-400"> vs DC {plan.components[index]?.difficultyClass ?? "?"}</span>
              </span>}
            </span>;
          })}
        </span>
        <span className={`dice-reveal-outcome ${settled ? "" : "invisible"}`}>{secret ? "The result stays hidden" : outcome.label}</span>
      </span>
    </button>
    <p role="status" className="sr-only">
        {!settled ? "Rolling the dice" : secret ? "Rolled. The result stays hidden." : `${outcome.label}. ${roll.componentRolls.map((component, index) => `Rolled ${component.keptRoll}, total ${component.total} against difficulty ${plan.components[index]?.difficultyClass}`).join(". ")}`}
    </p>
  </dialog>;
}
