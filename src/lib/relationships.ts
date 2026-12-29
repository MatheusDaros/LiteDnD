// Deterministic relationship derivation: the three axes (trust, warmth, respect-fear) are
// computed purely from journal entries — never stored, never incremented by the LLM.
// the same ledger always produces the same scores, so relationships survive compression
// and cannot drift. magnitude judgment is extraction's job, not this reducer's: the model
// weighs each impact against the target's full context (history, frequency, elapsed time,
// personality, agenda, manner) when it records it — fixed replay rules here would only
// second-guess that judgment with none of the context.
import type { GameSession, JournalEntry } from "./types";

export type RelationshipAxes = { trust: number; warmth: number; respectFear: number };

export type AxisTier = {
  tier: number;
  points: number;
  key: string;
  label: string;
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

export type RelationshipAxis = "trust" | "warmth" | "respectFear";

export function relationshipMomentVisibleToPlayer(entry: JournalEntry, playerId?: string): boolean {
  return Boolean(playerId && (
    entry.actorIds.includes(playerId) || entry.witnessIds.includes(playerId) || entry.informedIds.includes(playerId)
  ));
}

const POINTS_PER_UNIT = 25;
const MAX_TIER = 5;

type TierTag = Pick<AxisTier, "key" | "label">;

const TIER_TAGS: Record<RelationshipAxis, readonly TierTag[]> = {
  trust: [
    { key: "stranger", label: "Stranger" },
    { key: "familiar", label: "Familiar" },
    { key: "trusted", label: "Trusted" },
    { key: "confidant", label: "Confidant" },
    { key: "steadfast", label: "Steadfast" },
    { key: "unbreakable", label: "Unbreakable" },
  ],
  warmth: [
    { key: "neutral", label: "Neutral" },
    { key: "friendly", label: "Friendly" },
    { key: "close", label: "Close" },
    { key: "devoted", label: "Devoted" },
    { key: "beloved", label: "Beloved" },
    { key: "soulbound", label: "Soulbound" },
  ],
  respectFear: [
    { key: "neutral", label: "Neutral" },
    { key: "respectful", label: "Respectful" },
    { key: "admiring", label: "Admiring" },
    { key: "deferential", label: "Deferential" },
    { key: "reverent", label: "Reverent" },
    { key: "awed", label: "Awed" },
  ],
};

const NEGATIVE_TIER_ZERO_TAGS: Record<RelationshipAxis, { hostile: TierTag; wary: TierTag }> = {
  trust: {
    hostile: { key: "hostile", label: "Hostile" },
    wary: { key: "wary", label: "Wary" },
  },
  warmth: {
    hostile: { key: "hateful", label: "Hateful" },
    wary: { key: "cold", label: "Cold" },
  },
  respectFear: {
    hostile: { key: "contemptuous", label: "Contemptuous" },
    wary: { key: "dismissive", label: "Dismissive" },
  },
};

function tierTag(axis: RelationshipAxis, tier: number, points: number): TierTag {
  if (tier > 0) return TIER_TAGS[axis][tier];
  if (points <= -50) return NEGATIVE_TIER_ZERO_TAGS[axis].hostile;
  if (points < 0) return NEGATIVE_TIER_ZERO_TAGS[axis].wary;
  return TIER_TAGS[axis][0];
}

/** The tag an axis carries at a given tier and point value — used to name the next or the hostile threshold. */
export function tierLabel(axis: RelationshipAxis, tier: number, points: number): string {
  return tierTag(axis, Math.max(0, Math.min(MAX_TIER, tier)), points).label;
}

function deriveAxisTier(axis: RelationshipAxis, entries: readonly { target: Partial<RelationshipAxes> }[]): AxisTier {
  let tier = 0;
  let points = 0;

  for (const { target } of entries) {
    const delta = target[axis];
    if (typeof delta !== "number" || delta === 0) continue;

    if (delta > 0) {
      points += delta * POINTS_PER_UNIT / 2 ** tier;
      points = Math.round(points * 1e6) / 1e6;
      while (tier < MAX_TIER && points >= 100) {
        tier += 1;
        points = Math.round(((points - 100) / 2) * 1e6) / 1e6;
      }
      if (tier === MAX_TIER) points = Math.min(100, points);
      continue;
    }

    points += delta * POINTS_PER_UNIT;
    points = Math.round(points * 1e6) / 1e6;
    while (tier > 0 && points < 0) {
      tier -= 1;
      points += 100;
    }
    if (tier === 0) points = Math.max(-100, points);
    points = Math.round(points * 1e6) / 1e6;
  }

  return { tier, points, ...tierTag(axis, tier, points) };
}

/**
 * Derives the player's relationship with one NPC from extraction-classified social impacts.
 * Direct targets feel the interaction fully; witnesses of how the player treats others at
 * quarter weight, secondhand at a tenth. Repeated similar gestures decay geometrically.
 */
export function deriveRelationship(session: Pick<GameSession, "ledger">, npcId: string): RelationshipReport {
  // only explicit targets accumulate: when extraction judges that witnessing or hearing
  // about an act moves a bystander, it includes that character in targetIds with the
  // magnitude it judges right for them — the reducer applies no access attenuation of its own
  const journal = session.ledger?.journal ?? [];
  const moments = journal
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

  const relevant = journal
    .flatMap((entry, journalIndex) => {
      if (entry.status !== "active" || !entry.socialImpact) return [];
      const target = (entry.socialImpact.targets ?? []).find((candidate) => candidate.id === npcId);
      return target ? [{ entry, target, journalIndex }] : [];
    })
    .sort((a, b) => a.entry.turnNumber - b.entry.turnNumber || a.journalIndex - b.journalIndex);

  const axes: RelationshipAxes = { trust: 0, warmth: 0, respectFear: 0 };
  const driverScores: Record<RelationshipAxis, Array<{ text: string; weight: number }>> = { trust: [], warmth: [], respectFear: [] };

  for (const { entry, target } of relevant) {
    for (const axis of ["trust", "warmth", "respectFear"] as const) {
      const value = target[axis];
      if (typeof value !== "number" || value === 0) continue;
      axes[axis] += value;
      driverScores[axis].push({ text: entry.text, weight: value });
    }
  }

  const drivers = (axis: RelationshipAxis) => driverScores[axis]
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
    .slice(0, 3)
    .map(({ text }) => text);

  return {
    axes,
    tiers: {
      trust: deriveAxisTier("trust", relevant),
      warmth: deriveAxisTier("warmth", relevant),
      respectFear: deriveAxisTier("respectFear", relevant),
    },
    drivers: { trust: drivers("trust"), warmth: drivers("warmth"), respectFear: drivers("respectFear") },
    moments,
  };
}

/** One compact line of stance guidance for planner/narration contexts. */
export function relationshipStanceLine(session: Pick<GameSession, "ledger">, npcId: string, npcName: string): string {
  const report = deriveRelationship(session, npcId);
  const stance = (axis: AxisTier) => `${axis.tier} ${axis.label} (${Math.round(axis.points)}/100)`;
  return `${npcName}'s stance toward the player: trust tier ${stance(report.tiers.trust)}, warmth tier ${stance(report.tiers.warmth)}, respect tier ${stance(report.tiers.respectFear)}`;
}
