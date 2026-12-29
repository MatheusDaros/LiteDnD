"use client";

import { useState } from "react";
import { InfoTip } from "./InfoTip";
import { deriveRelationship, type AxisTier, type RelationshipMoment, type RelationshipReport } from "@/lib/relationships";
import type { GameSession } from "@/lib/types";

const MIN_RECENT_MOMENT_DELTA = 0.05;

const AXIS_META = [
  { key: "trust" as const, label: "Trust" },
  { key: "warmth" as const, label: "Warmth" },
  { key: "respectFear" as const, label: "Respect" },
];

function formatSignedValue(value: number): string {
  if (value === 0) return "0";
  const absolute = Math.abs(value);
  const nearestHalf = Math.round(absolute * 2) / 2;
  const rounded = Number(absolute.toFixed(2));
  if (rounded === 0) return "0";
  const magnitude = Math.abs(absolute - nearestHalf) < 1e-9
    ? Number.isInteger(nearestHalf)
      ? String(nearestHalf)
      : `${Math.floor(nearestHalf) || ""}½`
    : rounded.toFixed(2).replace(/\.?0+$/, "");
  return `${value > 0 ? "+" : "−"}${magnitude}`;
}

function formatTierPoints(axis: AxisTier): string {
  const points = Math.round(axis.points);
  if (axis.tier === 0 && points > 0) return `+${points}`;
  return String(points).replace("-", "−");
}

function DivergingMeters({ report }: { report: RelationshipReport }) {
  return <div className="space-y-3">
    {AXIS_META.map(({ key, label }) => {
      const axis = report.tiers[key];
      const isTierZero = axis.tier === 0;
      const isNegative = isTierZero && axis.points < 0;
      const left = isTierZero
        ? isNegative
          ? 50 - Math.min(100, Math.abs(axis.points)) / 2
          : 50
        : 0;
      const width = isTierZero
        ? Math.min(100, Math.abs(axis.points)) / 2
        : Math.max(0, Math.min(100, axis.points));
      const pointsText = formatTierPoints(axis);
      return <div key={key}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium text-stone-200">{label}</span>
          <span className="flex items-baseline gap-2 text-right">
            <span className="text-xs text-stone-400">Tier {axis.tier} · {axis.label}</span>
            <span className={`tabular-nums ${isNegative ? "text-rose-200" : axis.points > 0 ? "text-emerald-200" : "text-stone-200"}`}>{pointsText}/100</span>
          </span>
        </div>
        <div className="relative mt-1.5 h-2 rounded-full bg-stone-800" role="img" aria-label={`${label}: tier ${axis.tier} ${axis.label}, ${pointsText} of 100`}>
          <div className={`absolute inset-y-0 rounded-full ${isNegative ? "bg-rose-400/80" : "bg-emerald-400/80"}`}
            style={{ left: `${left}%`, width: `${width}%` }} />
          {isTierZero && <div aria-hidden="true" className="absolute inset-y-0 z-10 w-px bg-stone-500"
            style={{ left: "50%" }} />}
        </div>
      </div>;
    })}
  </div>;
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
        onClick={() => setShowAll(!showAll)}>{showAll ? "Show less" : `Show ${remaining} more`}</button>}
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

export function RelationshipCard({ session, npcId, npcName, showHiddenTruth = false }: {
  session: GameSession;
  npcId: string;
  npcName: string;
  showHiddenTruth?: boolean;
}) {
  const report = deriveRelationship(session, npcId);
  const playerId = session.characterFacts.find((character) => character.isPlayer)?.id;
  const journalById = new Map(session.ledger.journal.map((entry) => [entry.id, entry]));
  const playerVisibleMoments = showHiddenTruth ? report.moments : report.moments.filter(({ entryId }) => {
    const entry = journalById.get(entryId);
    return Boolean(playerId && entry && (
      entry.actorIds.includes(playerId) || entry.witnessIds.includes(playerId) || entry.informedIds.includes(playerId)
    ));
  });
  const visibleMoments = playerVisibleMoments.filter(({ deltas }) =>
    Object.values(deltas).some((delta) => delta !== undefined && Math.abs(delta) >= MIN_RECENT_MOMENT_DELTA)
  );
  return (
    <section className="space-y-3" aria-label={`Relationship with ${npcName}`}>
      <div className="flex items-center gap-1.5">
        <h4 className="eyebrow">Relationship with {npcName}</h4>
        <InfoTip text="Earned through play — new gestures advance it, repetition doesn't." />
      </div>
      <DivergingMeters report={report} />
      <RecentMoments moments={visibleMoments} />
    </section>
  );
}
