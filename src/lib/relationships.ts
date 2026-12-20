// Deterministic relationship derivation: the three axes (trust, warmth, respect-fear) are
// computed purely from journal entries — never stored, never incremented by the LLM.
// The same ledger always produces the same scores, so relationships survive compression,
// cannot drift, and cannot be gamed by repetition: novelty-weighted decay means the tenth
// identical compliment counts for almost nothing while the first genuine gesture lands.
import type { GameSession, JournalEntry } from "./types";

export type RelationshipAxes = { trust: number; warmth: number; respectFear: number };

export type AxisTier = {
  key: string;
  label: string;
  /** Progress within the tier toward the next one, 0..1; 1 at the top tier. */
  progress: number;
};

export interface RelationshipReport {
  axes: RelationshipAxes;
  tiers: { trust: AxisTier; warmth: AxisTier; respectFear: AxisTier };
  /** The strongest journal memories driving the scores — the "why" behind the bars. */
  drivers: { trust: string[]; warmth: string[]; respectFear: string[] };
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
  { min: 5, key: "familiar", label: "Familiar" },
  { min: 12, key: "trusted", label: "Trusted" },
  { min: 24, key: "confidant", label: "Confidant" },
];

const WARMTH_TIERS: TierDef[] = [
  { min: -Infinity, key: "hateful", label: "Hateful" },
  { min: -6, key: "cold", label: "Cold" },
  { min: -1.5, key: "neutral", label: "Neutral" },
  { min: 5, key: "warm", label: "Warm" },
  { min: 12, key: "close", label: "Close" },
  { min: 24, key: "devoted", label: "Devoted" },
];

const RESPECT_FEAR_TIERS: TierDef[] = [
  { min: -Infinity, key: "contemptuous", label: "Contemptuous" },
  { min: -6, key: "dismissive", label: "Dismissive" },
  { min: -1.5, key: "neutral", label: "Neutral" },
  { min: 5, key: "respectful", label: "Respectful" },
  { min: 12, key: "deferential", label: "Deferential" },
  { min: 24, key: "fearing", label: "Fearing" },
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

const POSITIVE_WARMTH = /\b(gift|gave|generou|kind|warmth|warm|friend|smiled|laughed|hug|embrace|kiss|affection|charm|flirt|compliment|comfort|help|protect|saved|rescue|loyal|hospitab|invited|shared a drink|toast|flatter)/i;
const NEGATIVE_WARMTH = /\b(insult|slap|struck|hit|attack|threaten|cruel|mock|humiliat|spat|scorn|rebuff|refus|reject|cold|hostil|angr|furious|scream|hurt)/i;
const POSITIVE_TRUST = /\b(promise|swore|oath|vow|kept (his|her|their|the) word|honor|truthful|confess|honest|trusted|confid|secret|relia|faithful|upheld|delivered as promised)/i;
const NEGATIVE_TRUST = /\b(lie|lied|liar|deceiv|betray|broke (his|her|their|the) (word|promise|oath)|cheat|stole from|double-cross|snitch|revealed .{0,20}secret|broken promise|backstab)/i;
const POSITIVE_RESPECT = /\b(respect|impress|defeat|overpower|intimidat|fear|awe|skill|masterful|deference|bowed|yield|submit|backed down|stood down|prowess|reputation)/i;
const NEGATIVE_RESPECT = /\b(coward|weak|pathetic|dismissive|contempt|bumbling|incompetent|fool|laughed at|unimpressed|defied|stood up to)/i;

type Axis = "trust" | "warmth" | "respectFear";

function signals(entry: JournalEntry): Array<{ axis: Axis; direction: 1 | -1; weight: number }> {
  const out: Array<{ axis: Axis; direction: 1 | -1; weight: number }> = [];
  const text = entry.text;
  const base = Math.max(1, Math.min(3, entry.importance || 1));
  if (POSITIVE_TRUST.test(text)) out.push({ axis: "trust", direction: 1, weight: entry.kind === "promise" || entry.kind === "secret" ? base + 1 : base });
  if (NEGATIVE_TRUST.test(text)) out.push({ axis: "trust", direction: -1, weight: base + 1 });
  if (POSITIVE_WARMTH.test(text)) out.push({ axis: "warmth", direction: 1, weight: base });
  if (NEGATIVE_WARMTH.test(text)) out.push({ axis: "warmth", direction: -1, weight: base });
  if (POSITIVE_RESPECT.test(text)) out.push({ axis: "respectFear", direction: 1, weight: base });
  if (NEGATIVE_RESPECT.test(text)) out.push({ axis: "respectFear", direction: -1, weight: base });
  // baseline kind signals even without valence keywords
  if (!out.length) {
    if (entry.kind === "joke") out.push({ axis: "warmth", direction: 1, weight: 1 });
    if (entry.kind === "relationship") out.push({ axis: "warmth", direction: 1, weight: base });
    if (entry.kind === "promise") out.push({ axis: "trust", direction: 1, weight: 1 });
  }
  return out;
}

const STOPWORDS = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "his", "her", "their", "with", "for", "on", "at", "is", "was"]);

function shingles(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter((word) => word.length > 3 && !STOPWORDS.has(word)));
}

function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / Math.min(a.size, b.size);
}

/**
 * Derives the player's relationship with one NPC from the journal.
 * Witnessed events count fully; secondhand testimony counts at half weight.
 * Repeated similar gestures decay geometrically — progress requires new advancements.
 */
export function deriveRelationship(session: Pick<GameSession, "ledger">, npcId: string): RelationshipReport {
  const relevant = (session.ledger?.journal ?? []).filter((entry) => {
    if (entry.status !== "active") return false;
    const involvesNpc = entry.actorIds.includes(npcId) || entry.witnessIds.includes(npcId) || entry.informedIds.includes(npcId);
    if (!involvesNpc) return false;
    // the memory must connect the NPC and the player — either directly involving both,
    // or directly involving the NPC in something the player did (player id may be absent on legacy entries)
    return true;
  }).sort((a, b) => a.turnNumber - b.turnNumber);

  const axes: RelationshipAxes = { trust: 0, warmth: 0, respectFear: 0 };
  const driverScores: Record<Axis, Array<{ text: string; weight: number }>> = { trust: [], warmth: [], respectFear: [] };
  const seenByAxis: Record<Axis, Array<{ words: Set<string> }>> = { trust: [], warmth: [], respectFear: [] };

  for (const entry of relevant) {
    const secondhand = !entry.witnessIds.includes(npcId) && entry.informedIds.includes(npcId);
    const words = shingles(entry.text);
    for (const signal of signals(entry)) {
      let novelty = 1;
      for (const prior of seenByAxis[signal.axis]) {
        if (similarity(words, prior.words) > 0.55) novelty *= 0.3;
      }
      seenByAxis[signal.axis].push({ words });
      const weight = signal.weight * novelty * (secondhand ? 0.5 : 1);
      axes[signal.axis] += signal.direction * weight;
      if (novelty >= 1) {
        driverScores[signal.axis].push({ text: entry.text, weight: weight * signal.direction });
      }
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
  };
}

/** One compact line of stance guidance for planner/narration contexts. */
export function relationshipStanceLine(session: Pick<GameSession, "ledger">, npcId: string, npcName: string): string {
  const report = deriveRelationship(session, npcId);
  return `${npcName}'s stance toward the player: trust ${report.tiers.trust.label.toLowerCase()} (${report.axes.trust.toFixed(1)}), warmth ${report.tiers.warmth.label.toLowerCase()} (${report.axes.warmth.toFixed(1)}), respect ${report.tiers.respectFear.label.toLowerCase()} (${report.axes.respectFear.toFixed(1)})`;
}
