"use client";

import { useState } from "react";
import { deriveRelationship, type RelationshipReport } from "@/lib/relationships";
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

export function RelationshipCard({ session, npcId }: { session: GameSession; npcId: string }) {
  if (!session.ledger.journal.length) return null;
  const report = deriveRelationship(session, npcId);
  return (
    <div className="space-y-2.5" aria-label="Relationship with the player">
      <p className="eyebrow">Relationship</p>
      {AXIS_META.map(({ key, label, color }) => <AxisBar key={key} report={report} axis={key} label={label} color={color} />)}
      <p className="text-[0.65rem] leading-snug text-stone-500">Earned through play — new gestures advance it, repetition doesn&apos;t.</p>
    </div>
  );
}
