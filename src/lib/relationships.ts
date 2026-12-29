// Deterministic relationship derivation: the three axes (trust, warmth, respect-fear) are
// computed purely from journal entries — never stored, never incremented by the LLM.
// the same ledger always produces the same scores, so relationships survive compression
// and cannot drift. magnitude judgment is extraction's job, not this reducer's: the model
// weighs each impact against the target's full context (history, frequency, elapsed time,
// personality, agenda, manner) when it records it — fixed replay rules here would only
// second-guess that judgment with none of the context.
import type { GameSession } from "./types";

export type RelationshipAxes = { trust: number; warmth: number; respectFear: number };

export type AxisTier = {
  key: string;
  label: string;
  /** Progress within the tier toward the next one, 0..1; 1 at the top tier. */
  progress: number;
};

export type RelationshipMoment = {
  entryId: string;
  turnNumber: number;
  text: string;
  deltas: Partial<RelationshipAxes>;
};

export interface RelationshipReport {
  axes: RelationshipAxes;
  tiers: { trust: AxisTier; warmth: AxisTier; respectFear: AxisTier };
  /** The strongest journal memories driving the scores — the "why" behind the bars. */
  drivers: { trust: string[]; warmth: string[]; respectFear: string[] };
  moments: RelationshipMoment[];
}

interface TierDef {
  min: number;
  key: string;
  label: string;
}

const TRUST_TIERS: TierDef[] = [
  { min: -Infinity, key: "hostile", label: "Hostile" },
  { min: -6, key: "wary", label: "Wary" },
  { min: -1.5, key: "neutral", label: "Neutral" },
  { min: 2, key: "familiar", label: "Familiar" },
  { min: 6, key: "trusted", label: "Trusted" },
  { min: 14, key: "confidant", label: "Confidant" },
];

const WARMTH_TIERS: TierDef[] = [
  { min: -Infinity, key: "hateful", label: "Hateful" },
  { min: -6, key: "cold", label: "Cold" },
  { min: -1.5, key: "neutral", label: "Neutral" },
  { min: 2, key: "warm", label: "Warm" },
  { min: 6, key: "close", label: "Close" },
  { min: 14, key: "devoted", label: "Devoted" },
];

const RESPECT_FEAR_TIERS: TierDef[] = [
  { min: -Infinity, key: "contemptuous", label: "Contemptuous" },
  { min: -6, key: "dismissive", label: "Dismissive" },
  { min: -1.5, key: "neutral", label: "Neutral" },
  { min: 2, key: "respectful", label: "Respectful" },
  { min: 6, key: "deferential", label: "Deferential" },
  { min: 14, key: "fearing", label: "Fearing" },
];

function tierFor(score: number, tiers: TierDef[]): AxisTier {
  let index = 0;
  for (let i = 0; i < tiers.length; i += 1) {
    if (score >= tiers[i].min) index = i;
  }
  const current = tiers[index];
  const next = tiers[index + 1];
  if (!next) return { key: current.key, label: current.label, progress: 1 };
  const floor = current.min === -Infinity ? Math.min(score, next.min - 1) : current.min;
  const span = next.min - floor;
  return { key: current.key, label: current.label, progress: Math.max(0, Math.min(1, (score - floor) / span)) };
}

type Axis = "trust" | "warmth" | "respectFear";


/**
 * Derives the player's relationship with one NPC from extraction-classified social impacts.
 * Direct targets feel the interaction fully; witnesses of how the player treats others at
 * quarter weight, secondhand at a tenth. Repeated similar gestures decay geometrically.
 */
export function deriveRelationship(session: Pick<GameSession, "ledger">, npcId: string): RelationshipReport {
  // only explicit targets accumulate: when extraction judges that witnessing or hearing
  // about an act moves a bystander, it includes that character in targetIds with the
  // magnitude it judges right for them — the reducer applies no access attenuation of its own
  const moments = (session.ledger?.journal ?? [])
    .flatMap((entry, journalIndex): Array<RelationshipMoment & { journalIndex: number }> => {
      if (entry.status !== "active") return [];
      const target = (entry.socialImpact?.targets ?? []).find((candidate) => candidate.id === npcId);
      if (!target) return [];
      const deltas: Partial<RelationshipAxes> = {};
      for (const axis of ["trust", "warmth", "respectFear"] as const) {
        const value = target[axis];
        if (typeof value === "number" && value !== 0) deltas[axis] = value;
      }
      if (!Object.keys(deltas).length) return [];
      return [{ entryId: entry.id, turnNumber: entry.turnNumber, text: entry.text, deltas, journalIndex }];
    })
    .sort((a, b) => b.turnNumber - a.turnNumber || b.journalIndex - a.journalIndex)
    .map(({ journalIndex: _journalIndex, ...moment }) => moment);

  const relevant = (session.ledger?.journal ?? []).filter((entry) => {
    if (entry.status !== "active" || !entry.socialImpact) return false;
    return (entry.socialImpact.targets ?? []).some((target) => target.id === npcId);
  }).sort((a, b) => a.turnNumber - b.turnNumber);

  const axes: RelationshipAxes = { trust: 0, warmth: 0, respectFear: 0 };
  const driverScores: Record<Axis, Array<{ text: string; weight: number }>> = { trust: [], warmth: [], respectFear: [] };

  for (const entry of relevant) {
    const target = (entry.socialImpact?.targets ?? []).find((candidate) => candidate.id === npcId);
    if (!target) continue;
    for (const axis of ["trust", "warmth", "respectFear"] as const) {
      const value = target[axis];
      if (typeof value !== "number" || value === 0) continue;
      axes[axis] += value;
      driverScores[axis].push({ text: entry.text, weight: value });
    }
  }

  const drivers = (axis: Axis) => driverScores[axis]
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
    .slice(0, 3)
    .map(({ text }) => text);

  return {
    axes,
    tiers: {
      trust: tierFor(axes.trust, TRUST_TIERS),
      warmth: tierFor(axes.warmth, WARMTH_TIERS),
      respectFear: tierFor(axes.respectFear, RESPECT_FEAR_TIERS),
    },
    drivers: { trust: drivers("trust"), warmth: drivers("warmth"), respectFear: drivers("respectFear") },
    moments,
  };
}

/** One compact line of stance guidance for planner/narration contexts. */
export function relationshipStanceLine(session: Pick<GameSession, "ledger">, npcId: string, npcName: string): string {
  const report = deriveRelationship(session, npcId);
  return `${npcName}'s stance toward the player: trust ${report.tiers.trust.label.toLowerCase()} (${report.axes.trust.toFixed(1)}), warmth ${report.tiers.warmth.label.toLowerCase()} (${report.axes.warmth.toFixed(1)}), respect ${report.tiers.respectFear.label.toLowerCase()} (${report.axes.respectFear.toFixed(1)})`;
}
