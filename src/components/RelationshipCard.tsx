"use client";

import { useEffect, useState } from "react";
import { InfoTip } from "./InfoTip";
import { deriveRelationship, type RelationshipMoment, type RelationshipReport } from "@/lib/relationships";
import type { GameSession } from "@/lib/types";

const AXIS_META = [
  { key: "trust" as const, label: "Trust", color: "bg-sky-400/80" },
  { key: "warmth" as const, label: "Warmth", color: "bg-rose-400/80" },
  { key: "respectFear" as const, label: "Respect", color: "bg-amber-400/80" },
];

function AxisBar({ report, axis, label, color }: {
  report: RelationshipReport;
  axis: keyof RelationshipReport["axes"];
  label: string;
  color: string;
}) {
  const tier = report.tiers[axis];
  const score = report.axes[axis];
  const negative = score < -1.5;
  const drivers = report.drivers[axis];
  const [open, setOpen] = useState(false);
  return (
    <div className="group/axis relative">
      <button type="button" className="block w-full text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-stone-400">{label}</span>
          <span className={`font-medium ${negative ? "text-red-300/90" : "text-stone-200"}`}>{tier.label}</span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-800" role="img"
          aria-label={`${label}: ${tier.label}${tier.progress < 1 ? `, ${Math.round(tier.progress * 100)} percent toward next tier` : ""}`}>
          <div className={`h-full rounded-full transition-all ${negative ? "bg-red-500/70" : color}`}
            style={{ width: `${negative ? 15 : 8 + tier.progress * 92}%` }} />
        </div>
      </button>
      {drivers.length > 0 && <div className={`absolute left-0 right-0 top-full z-20 mt-1 rounded-lg border border-stone-700 bg-stone-900/95 p-2.5 shadow-xl ${open ? "block" : "hidden group-hover/axis:block"}`}>
        <p className="text-[0.65rem] font-medium uppercase tracking-wide text-stone-500">Why</p>
        <ul className="mt-1 space-y-1">
          {drivers.map((driver, index) => <li key={index} className="text-xs leading-snug text-stone-300">{driver}</li>)}
        </ul>
      </div>}
    </div>
  );
}

export type RelationshipCardPrototype = "1" | "2" | "3";

export function resolveRelationshipCardPrototype(search: string, isDevelopment: boolean): RelationshipCardPrototype {
  const requested = new URLSearchParams(search).get("relcard");
  return isDevelopment && (requested === "1" || requested === "2" || requested === "3") ? requested : "3";
}

function useRelationshipCardPrototype(): RelationshipCardPrototype {
  const [prototype, setPrototype] = useState<RelationshipCardPrototype>("3");
  useEffect(() => {
    setPrototype(resolveRelationshipCardPrototype(window.location.search, process.env.NODE_ENV === "development"));
  }, []);
  return prototype;
}

function formatSignedValue(value: number): string {
  if (value === 0) return "0";
  const absolute = Math.abs(value);
  const nearestHalf = Math.round(absolute * 2) / 2;
  const magnitude = Math.abs(absolute - nearestHalf) < 1e-9
    ? Number.isInteger(nearestHalf)
      ? String(nearestHalf)
      : `${Math.floor(nearestHalf) || ""}½`
    : absolute.toFixed(1);
  return `${value > 0 ? "+" : "−"}${magnitude}`;
}

function DivergingMeters({ report }: { report: RelationshipReport }) {
  return <div className="space-y-3">
    {AXIS_META.map(({ key, label }) => {
      const score = report.axes[key];
      const tier = report.tiers[key];
      const width = `${Math.min(Math.abs(score), 8) / 16 * 100}%`;
      return <div key={key}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium text-stone-200">{label}</span>
          <span className="flex items-baseline gap-2 text-right">
            <span className={`tabular-nums ${score > 0 ? "text-emerald-200" : score < 0 ? "text-rose-200" : "text-stone-200"}`}>{formatSignedValue(score)}</span>
            <span className="text-xs text-stone-400">{tier.label}</span>
          </span>
        </div>
        <div className="relative mt-1.5 h-2 rounded-full bg-stone-800" role="img" aria-label={`${label}: ${formatSignedValue(score)}, ${tier.label}`}>
          <div className={`absolute inset-y-0 rounded-full ${score >= 0 ? "bg-emerald-400/80" : "bg-rose-400/80"}`}
            style={score < 0 ? { right: "50%", width } : { left: "50%", width }} />
          <div className="absolute inset-y-0 left-1/2 z-10 w-px bg-stone-500" />
        </div>
      </div>;
    })}
  </div>;
}

export function buildRelationshipStanceLines(report: RelationshipReport, playerName: string): string[] {
  if (!report.moments.length && Object.values(report.tiers).every((tier) => tier.key === "neutral")) {
    return [`They don't know where they stand with ${playerName} yet.`];
  }

  const recent = report.moments.slice(0, 3);
  return AXIS_META.flatMap(({ key, label }) => {
    const tier = report.tiers[key];
    const score = report.axes[key];
    const recentSum = recent.reduce((sum, moment) => sum + (moment.deltas[key] ?? 0), 0);
    const moved = recent.some((moment) => (moment.deltas[key] ?? 0) !== 0);
    if (tier.key === "neutral" && !moved) return [];
    if (tier.key === "neutral" && recentSum === 0) return ["Neutral."];

    const negativeTier = score < -1.5;
    const positiveTier = score >= 2;
    const preposition = key === "trust" ? (negativeTier ? "of" : "with") : key === "warmth" ? "toward" : "of";
    const trend = recentSum > 0
      ? `${negativeTier ? ", but" : ", and"} ${label.toLowerCase()} is rising`
      : recentSum < 0
        ? `${positiveTier ? ", but" : ", and"} ${label.toLowerCase()} is falling`
        : "";
    return [`${tier.label} ${preposition} ${playerName}${trend}.`];
  });
}

function RecentMoments({ moments }: { moments: RelationshipMoment[] }) {
  const [showAll, setShowAll] = useState(false);
  const remaining = Math.max(0, moments.length - 3);
  const visibleMoments = moments.slice(0, showAll ? moments.length : 3);

  return <section aria-label="Recent moments" className="space-y-2">
    <div className="flex items-center justify-between gap-3">
      <h5 className="eyebrow">Recent moments</h5>
      {remaining > 0 && <button type="button" aria-expanded={showAll}
        className="shrink-0 text-xs font-medium text-amber-200/80 hover:text-amber-100"
        onClick={() => setShowAll(!showAll)}>{showAll ? "Show less" : `Show all (${remaining})`}</button>}
    </div>
    {moments.length === 0
      ? <p className="text-sm text-stone-400">Nothing between them has changed yet.</p>
      : <ul className="space-y-2">
        {visibleMoments.map((moment) => <li key={moment.entryId} className="min-w-0 rounded-lg border border-stone-800/80 bg-stone-950/25 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="text-xs font-medium text-stone-500">Turn {moment.turnNumber}</span>
            <div className="flex flex-wrap gap-1">
              {AXIS_META.map(({ key, label }) => {
                const value = moment.deltas[key];
                if (value === undefined || value === 0) return null;
                return <span key={key} className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium leading-none ${
                  value > 0
                    ? "border-emerald-700/50 bg-emerald-950/30 text-emerald-200"
                    : "border-rose-800/50 bg-rose-950/30 text-rose-200"
                }`}>{label} {formatSignedValue(value)}</span>;
              })}
            </div>
          </div>
          <p className="mt-1 line-clamp-2 break-words text-sm leading-snug text-stone-200">{moment.text}</p>
        </li>)}
      </ul>}
  </section>;
}

export function RelationshipCard({ session, npcId, npcName }: { session: GameSession; npcId: string; npcName: string }) {
  const prototype = useRelationshipCardPrototype();
  const report = deriveRelationship(session, npcId);
  const playerName = session.characterFacts.find((character) => character.isPlayer)?.name ?? "the player";
  return (
    <section className="space-y-3" aria-label={`Relationship with ${npcName}`} data-prototype={prototype}>
      <div className="flex items-center gap-1.5">
        <h4 className="eyebrow">Relationship with {npcName}</h4>
        <InfoTip text="Earned through play — new gestures advance it, repetition doesn't." />
      </div>
      {prototype === "1"
        ? <DivergingMeters report={report} />
        : prototype === "2"
          ? <div className="space-y-2 text-sm leading-relaxed">
            {buildRelationshipStanceLines(report, playerName).map((line, index) => <p key={`${line}-${index}`}>{line}</p>)}
          </div>
          : <div className="space-y-2.5">
            {AXIS_META.map(({ key, label, color }) => <AxisBar key={key} report={report} axis={key} label={label} color={color} />)}
          </div>}
      <RecentMoments moments={report.moments} />
    </section>
  );
}
