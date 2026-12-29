"use client";

import { useState } from "react";
import { InfoTip } from "./InfoTip";
import { deriveRelationship, tierLabel, type AxisTier, type RelationshipAxis, type RelationshipMoment, type RelationshipReport } from "@/lib/relationships";
import type { GameSession } from "@/lib/types";

const MIN_RECENT_MOMENT_DELTA = 0.05;

const AXIS_META = [
  { key: "trust" as const, label: "Trust" },
  { key: "warmth" as const, label: "Warmth" },
  { key: "respectFear" as const, label: "Respect" },
];

const MAX_TIER = 5;

function changeStrength(value: number): { arrows: number; word: string } {
  const absolute = Math.abs(value);
  if (absolute > 0.5) return { arrows: 3, word: "sharply" };
  if (absolute >= 0.1) return { arrows: 2, word: "clearly" };
  return { arrows: 1, word: "slightly" };
}

function formatTierPoints(axis: AxisTier): string {
  const points = Math.round(axis.points);
  if (axis.tier === 0 && points > 0) return `+${points}`;
  return String(points).replace("-", "−");
}

function nextStepCaption(key: RelationshipAxis, axis: AxisTier): string {
  if (axis.tier >= MAX_TIER) return "Highest tier";
  if (axis.tier === 0 && axis.points < 0) {
    return axis.points > -50
      ? `${tierLabel(key, 0, -50)} at −50`
      : `${tierLabel(key, 0, 0)} at 0`;
  }
  return `next: ${tierLabel(key, axis.tier + 1, 0)}`;
}

function TierRows({ report }: { report: RelationshipReport }) {
  return <div className="divide-y divide-stone-800/80">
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
      const badgeTone = isNegative
        ? "border-rose-400/60 bg-rose-950/50 text-rose-100"
        : axis.tier > 0
          ? "border-amber-500/60 bg-amber-950/40 text-amber-100"
          : "border-stone-600 bg-stone-900 text-stone-300";
      return <div key={key} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3 py-2.5 first:pt-0 last:pb-0">
        <span aria-hidden="true" className={`grid size-10 place-items-center rounded-full border-[1.5px] font-serif text-lg font-bold ${badgeTone}`}>{axis.tier}</span>
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] uppercase tracking-wider text-stone-400">{label}</span>
            <span aria-hidden="true" className="flex gap-[3px]">
              {Array.from({ length: MAX_TIER }, (_, index) => <span key={index}
                className={`size-[7px] rounded-[2px] ${index < axis.tier ? "bg-[#d6a45a]" : "bg-stone-700/70"}`} />)}
            </span>
          </div>
          <p className={`font-serif text-[17px] leading-tight ${isNegative ? "text-rose-100" : "text-stone-100"}`}>
            <span className="sr-only">Tier {axis.tier} · </span>{axis.label}
          </p>
          <div className="relative mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-800" role="img"
            aria-label={`${label}: tier ${axis.tier} ${axis.label}, ${pointsText} of 100`}>
            <div className={`absolute inset-y-0 rounded-full ${isNegative
              ? "bg-gradient-to-l from-[#7f2f3a] to-[#f08a99]"
              : "bg-gradient-to-r from-[#8a6a35] to-[#e7bd78]"}`}
              style={{ left: `${left}%`, width: `${width}%` }} />
            {isTierZero && <div aria-hidden="true" className="absolute inset-y-0 z-10 w-px bg-stone-500"
              style={{ left: "50%" }} />}
          </div>
          <div className="mt-1 flex justify-between gap-2 text-xs text-stone-500">
            <span className={`tabular-nums ${isNegative ? "text-rose-300" : ""}`}>{pointsText} / 100</span>
            <span className="truncate">{nextStepCaption(key, axis)}</span>
          </div>
        </div>
      </div>;
    })}
  </div>;
}

function MomentChange({ label, value }: { label: string; value: number }) {
  const { arrows, word } = changeStrength(value);
  const rising = value > 0;
  return <span className={rising ? "text-emerald-300" : "text-rose-300"}>
    <span aria-hidden="true">{label} {(rising ? "▲" : "▼").repeat(arrows)}</span>
    <span className="sr-only">{label} {rising ? "rose" : "fell"} {word}</span>
  </span>;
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
      : <ul className="ml-1 space-y-3 border-l border-stone-700/80 pl-3.5">
        {visibleMoments.map((moment) => <li key={moment.entryId} className="relative min-w-0">
          <span aria-hidden="true" className="absolute top-1.5 -left-[18px] size-[7px] rounded-full bg-stone-500" />
          <p className="line-clamp-2 break-words text-sm leading-snug text-stone-200">{moment.text}</p>
          <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-stone-500">
            <span>Turn {moment.turnNumber}</span>
            {AXIS_META.map(({ key, label }) => {
              const value = moment.deltas[key];
              if (value === undefined || value === 0) return null;
              return <span key={key} className="flex gap-1.5"><span aria-hidden="true">·</span><MomentChange label={label} value={value} /></span>;
            })}
          </p>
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
  const player = session.characterFacts.find((character) => character.isPlayer);
  const playerId = player?.id;
  const playerName = player?.name ?? "you";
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
        <h4 className="eyebrow">{npcName} toward {playerName}</h4>
        <InfoTip text="Earned through play — new gestures advance it, repetition doesn't." />
      </div>
      <TierRows report={report} />
      <RecentMoments moments={visibleMoments} />
    </section>
  );
}
