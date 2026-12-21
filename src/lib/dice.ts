export const GAME_DIFFICULTIES = ["sandbox", "easy", "normal", "hard"] as const;
export type GameDifficulty = typeof GAME_DIFFICULTIES[number];

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type AbilityId = typeof ABILITIES[number];

export const ABILITY_LABELS: Record<AbilityId, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function normalizeSkillLabel(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 48);
  return cleaned || undefined;
}

export function normalizeTrait(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.replace(/\s+/g, " ").trim().slice(0, 120);
  return cleaned || undefined;
}

export interface SkillProficiency {
  label: string;
  ability: AbilityId;
}

export interface GrowthEntry {
  id: string;
  turnNumber: number;
  chapterIndex: number | null;
  kind: "ability" | "skill" | "trait" | "proficiency-bonus";
  target: string;
  before: string;
  after: string;
  rationale: string;
  createdAt: string;
}

export interface ProgressAccumulator {
  kind: "ability" | "skill" | "trait" | "proficiency-bonus";
  target: string;
  amount: number;
  updatedAt: string;
}

export interface PlayerMechanics {
  abilityScores: Record<AbilityId, number>;
  proficiencyBonus: number;
  skills: SkillProficiency[];
  traits: string[];
  growthLog: GrowthEntry[];
  progress: ProgressAccumulator[];
  powerSummary: string;
}

export interface StartingItem {
  name: string;
  quantity: number;
  description: string;
}

export interface CharacterSheetProposal {
  mechanics: PlayerMechanics;
  startingInventory: StartingItem[];
  explanation: string;
}

export type DiceOutcomeTier = "criticalSuccess" | "success" | "mixed" | "failure" | "criticalFailure";
export const DICE_OUTCOME_TIERS: DiceOutcomeTier[] = ["criticalSuccess", "success", "mixed", "failure", "criticalFailure"];
export type DiceAdvantage = "normal" | "advantage" | "disadvantage";
export type DiceVisibility = "public" | "secret";
export type DiceCheckType = "skill" | "saving-throw";

export interface DiceOutcomeBrief {
  publicSummary: string;
  narrationDetails: string;
}

export interface DiceCheckPlan {
  id: string;
  /** Campaign scope for the deterministic seed; stored in the plan because rolling does not receive the session. */
  campaignId: string;
  turnNumber: number;
  playerInput: string;
  actionSummary: string;
  canonicalIntent: string;
  fingerprint: string;
  /** Stable machine identity of the action target, preferably an established character/item/location id. */
  targetKey: string;
  checkType: DiceCheckType;
  ability: AbilityId;
  skill?: string;
  difficultyClass: number;
  situationalModifier: number;
  advantage: DiceAdvantage;
  visibility: DiceVisibility;
  /** True only when the action has genuinely separable components that can partially succeed; otherwise the check is binary. */
  mixedPossible: boolean;
  reason: string;
  outcomes: Record<DiceOutcomeTier, DiceOutcomeBrief>;
  createdAt: string;
}

export interface DiceRollResult {
  naturalRolls: number[];
  keptRoll: number;
  total: number;
  outcome: DiceOutcomeTier;
  seed: number;
  committedAt: string;
}

export interface PendingDiceCheck {
  plan: DiceCheckPlan;
  status: "awaiting-confirmation" | "awaiting-narration";
  roll?: DiceRollResult;
}

export function emptyPlayerMechanics(): PlayerMechanics {
  return {
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    proficiencyBonus: 2,
    skills: [],
    traits: [],
    growthLog: [],
    progress: [],
    powerSummary: "No exceptional training is established.",
  };
}

export function playerMechanics(session: { playerMechanics?: PlayerMechanics }): PlayerMechanics {
  return session.playerMechanics ?? emptyPlayerMechanics();
}

export function abilityScoreModifier(mechanics: PlayerMechanics, ability: AbilityId): number {
  return abilityModifier(mechanics.abilityScores[ability] ?? 10);
}

export function findSkill(mechanics: PlayerMechanics, label: string | undefined): SkillProficiency | undefined {
  if (!label) return undefined;
  const normalized = normalizeSkillLabel(label);
  return mechanics.skills.find((skill) => normalizeSkillLabel(skill.label) === normalized);
}

export function baseCheckModifier(mechanics: PlayerMechanics, plan: Pick<DiceCheckPlan, "ability" | "skill">): number {
  const proficient = findSkill(mechanics, plan.skill) ? mechanics.proficiencyBonus : 0;
  return abilityScoreModifier(mechanics, plan.ability) + proficient;
}

export function totalCheckModifier(mechanics: PlayerMechanics, plan: Pick<DiceCheckPlan, "ability" | "skill" | "situationalModifier">): number {
  return baseCheckModifier(mechanics, plan) + plan.situationalModifier;
}

const MIXED_MARGIN = 2;

export function outcomeForRoll(natural: number, total: number, difficultyClass: number, mixedPossible = true): DiceOutcomeTier {
  if (natural === 20) return "criticalSuccess";
  if (natural === 1) return "criticalFailure";
  if (!mixedPossible) return total >= difficultyClass ? "success" : "failure";
  if (total >= difficultyClass + MIXED_MARGIN + 1) return "success";
  if (total <= difficultyClass - MIXED_MARGIN - 1) return "failure";
  return "mixed";
}

export function canonicalizeFingerprint(value: string): string {
  return value.toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|a|an)\s+/, "")
    .replace(/\s+(the|a|an)\s+/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 160);
}

function seedScopeText(value: string | undefined): string {
  return value?.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 160) ?? "";
}

export function fingerprintTarget(fingerprint: string): string {
  const parts = fingerprint.split("|").map((part) => part.trim()).filter(Boolean);
  return parts.length > 2 ? parts.slice(2).join(" ") : "";
}

// turnNumber belongs in the seed: crash/reload replay within a turn must reproduce the
// committed roll, but re-attempting the same action on a later turn is a genuinely new
// attempt and must roll fresh — otherwise a failure becomes permanent for exact wordings
// and rewording becomes seed-shopping for a better outcome.
export function checkSeed(plan: Pick<DiceCheckPlan, "campaignId" | "targetKey" | "fingerprint" | "ability" | "skill" | "turnNumber">): number {
  return hashFingerprint(JSON.stringify([
    seedScopeText(plan.campaignId),
    seedScopeText(plan.targetKey) || seedScopeText(fingerprintTarget(plan.fingerprint)),
    canonicalizeFingerprint(plan.fingerprint),
    plan.ability,
    plan.skill ?? "",
    Number.isSafeInteger(plan.turnNumber) ? plan.turnNumber : 0,
  ]));
}

export function hashFingerprint(fingerprint: string): number {
  let hash = 2166136261;
  for (let index = 0; index < fingerprint.length; index += 1) {
    hash ^= fingerprint.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function d20(random: () => number): number {
  return Math.floor(random() * 20) + 1;
}

export function rollDiceCheck(plan: DiceCheckPlan, mechanics: PlayerMechanics, random?: () => number, committedAt = new Date().toISOString()): DiceRollResult {
  const seed = checkSeed(plan);
  const generator = random ?? mulberry32(seed);
  const first = d20(generator);
  const second = plan.advantage === "normal" ? undefined : d20(generator);
  const naturalRolls = second === undefined ? [first] : [first, second];
  const keptRoll = second === undefined
    ? first
    : plan.advantage === "advantage" ? Math.max(first, second) : Math.min(first, second);
  const total = keptRoll + totalCheckModifier(mechanics, plan);
  return {
    naturalRolls,
    keptRoll,
    total,
    outcome: outcomeForRoll(keptRoll, total, plan.difficultyClass, plan.mixedPossible),
    seed,
    committedAt,
  };
}

export function calculateDiceOdds(plan: Pick<DiceCheckPlan, "difficultyClass" | "advantage" | "ability" | "skill" | "situationalModifier" | "mixedPossible">, mechanics: PlayerMechanics): Record<DiceOutcomeTier, number> {
  const counts = Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, 0])) as Record<DiceOutcomeTier, number>;
  const modifier = totalCheckModifier(mechanics, plan);
  for (const first of Array.from({ length: 20 }, (_, index) => index + 1)) {
    for (const second of Array.from({ length: 20 }, (_, index) => index + 1)) {
      const possibilities = plan.advantage === "normal" ? [first] : [plan.advantage === "advantage" ? Math.max(first, second) : Math.min(first, second)];
      for (const kept of possibilities) counts[outcomeForRoll(kept, kept + modifier, plan.difficultyClass, plan.mixedPossible)] += 1;
    }
  }
  const divisor = 400;
  return Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, counts[tier] / divisor * 100])) as Record<DiceOutcomeTier, number>;
}

export interface PowerBudget {
  startMaxScore: number;
  startModTotalCap: number;
  startSkills: number;
  startTraits: number;
  startInventoryItems: number;
  maxScore: number;
  maxProficiencyBonus: number;
  maxSkills: number;
  maxTraits: number;
}

export function powerBudget(difficulty: GameDifficulty): PowerBudget {
  if (difficulty === "sandbox") return { startMaxScore: 20, startModTotalCap: 99, startSkills: 20, startTraits: 10, startInventoryItems: 20, maxScore: 20, maxProficiencyBonus: 6, maxSkills: 20, maxTraits: 10 };
  if (difficulty === "easy") return { startMaxScore: 18, startModTotalCap: 11, startSkills: 5, startTraits: 3, startInventoryItems: 8, maxScore: 20, maxProficiencyBonus: 5, maxSkills: 7, maxTraits: 5 };
  if (difficulty === "hard") return { startMaxScore: 13, startModTotalCap: 1, startSkills: 2, startTraits: 0, startInventoryItems: 3, maxScore: 16, maxProficiencyBonus: 3, maxSkills: 4, maxTraits: 2 };
  return { startMaxScore: 15, startModTotalCap: 6, startSkills: 3, startTraits: 1, startInventoryItems: 5, maxScore: 18, maxProficiencyBonus: 4, maxSkills: 5, maxTraits: 3 };
}

export function totalPositiveModifiers(scores: Record<AbilityId, number>): number {
  return ABILITIES.reduce((sum, ability) => sum + Math.max(0, abilityModifier(scores[ability])), 0);
}

export function normalizePlayerMechanics(value: unknown, difficulty: GameDifficulty, progression = "starting" as "starting" | "progressed"): { mechanics: PlayerMechanics; adjustments: string[] } {
  const input = value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const budget = powerBudget(difficulty);
  const adjustments: string[] = [];
  const rawScores = input.abilityScores !== null && typeof input.abilityScores === "object" && !Array.isArray(input.abilityScores)
    ? input.abilityScores as Record<string, unknown>
    : {};
  const abilityScores = Object.fromEntries(ABILITIES.map((ability) => {
    const raw = rawScores[ability];
    const parsed = typeof raw === "number" && Number.isFinite(raw) ? Math.trunc(raw) : 10;
    const scoreCap = progression === "starting" ? budget.startMaxScore : budget.maxScore;
    const clamped = Math.max(3, Math.min(scoreCap, parsed));
    if (clamped !== parsed) adjustments.push(`${ABILITY_LABELS[ability]} capped at ${clamped}`);
    return [ability, clamped];
  })) as Record<AbilityId, number>;

  let positiveTotal = totalPositiveModifiers(abilityScores);
  if (progression === "starting" && positiveTotal > budget.startModTotalCap) {
    const ordered = [...ABILITIES].sort((a, b) => abilityScores[b] - abilityScores[a]);
    for (const ability of ordered) {
      while (positiveTotal > budget.startModTotalCap && abilityModifier(abilityScores[ability]) > 0 && abilityScores[ability] > 10) {
        abilityScores[ability] -= 1;
        positiveTotal = totalPositiveModifiers(abilityScores);
      }
    }
    if (positiveTotal > budget.startModTotalCap) {
      for (const ability of ordered) {
        while (positiveTotal > budget.startModTotalCap && abilityScores[ability] > 10) {
          abilityScores[ability] -= 1;
          positiveTotal = totalPositiveModifiers(abilityScores);
        }
      }
    }
    adjustments.push(`ability scores reduced to fit the difficulty power budget`);
  }

  const rawSkills = Array.isArray(input.skills) ? input.skills : [];
  const seenSkills = new Set<string>();
  const skills: SkillProficiency[] = [];
  for (const entry of rawSkills) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const label = normalizeSkillLabel((entry as Record<string, unknown>).label);
    const ability = (entry as Record<string, unknown>).ability;
    if (!label || typeof ability !== "string" || !ABILITIES.includes(ability as AbilityId) || seenSkills.has(label)) continue;
    seenSkills.add(label);
    skills.push({ label, ability: ability as AbilityId });
  }
  const skillCap = progression === "starting" ? budget.startSkills : budget.maxSkills;
  if (skills.length > skillCap) {
    skills.length = skillCap;
    adjustments.push(`proficient skills capped at ${skillCap}`);
  }

  const rawTraits = Array.isArray(input.traits) ? input.traits : [];
  const traits = [...new Set(rawTraits.map(normalizeTrait).filter((trait): trait is string => Boolean(trait)))];
  const traitCap = progression === "starting" ? budget.startTraits : budget.maxTraits;
  if (traits.length > traitCap) {
    traits.length = traitCap;
    adjustments.push(`traits capped at ${traitCap}`);
  }

  const proficiencyBonus = typeof input.proficiencyBonus === "number" && Number.isSafeInteger(input.proficiencyBonus)
    ? Math.max(2, Math.min(budget.maxProficiencyBonus, input.proficiencyBonus))
    : 2;

  const growthLog = Array.isArray(input.growthLog)
    ? input.growthLog.filter((entry): entry is GrowthEntry => entry !== null && typeof entry === "object" && !Array.isArray(entry)
      && typeof (entry as Record<string, unknown>).id === "string"
      && typeof (entry as Record<string, unknown>).after === "string")
    : [];

  const progress = Array.isArray(input.progress)
    ? input.progress.flatMap((entry): ProgressAccumulator[] => {
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return [];
        const record = entry as Record<string, unknown>;
        if (!["ability", "skill", "trait", "proficiency-bonus"].includes(String(record.kind)) || typeof record.target !== "string") return [];
        if (typeof record.amount !== "number" || !Number.isFinite(record.amount) || record.amount <= 0) return [];
        return [{ kind: record.kind as ProgressAccumulator["kind"], target: record.target, amount: Math.min(0.99, record.amount), updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "" }];
      })
    : [];

  const powerSummary = typeof input.powerSummary === "string" && input.powerSummary.trim()
    ? input.powerSummary.replace(/\s+/g, " ").trim().slice(0, 240)
    : emptyPlayerMechanics().powerSummary;
  return { mechanics: { abilityScores, proficiencyBonus, skills, traits, growthLog, progress, powerSummary }, adjustments };
}

export function progressionRate(difficulty: GameDifficulty): number {
  if (difficulty === "easy") return 1.5;
  if (difficulty === "hard") return 0.5;
  return 1;
}

export interface GrowthApplication {
  mechanics: PlayerMechanics;
  completed: GrowthEntry[];
  rejected: string[];
}

export function applyChapterGrowth(
  mechanics: PlayerMechanics,
  awards: { kind: ProgressAccumulator["kind"]; target: string; rationale: string; amount: number; ability?: AbilityId }[],
  difficulty: GameDifficulty,
  turnNumber: number,
  chapterIndex: number | null,
  now = new Date().toISOString(),
): GrowthApplication {
  const budget = powerBudget(difficulty);
  const rate = progressionRate(difficulty);
  const next: PlayerMechanics = {
    ...mechanics,
    abilityScores: { ...mechanics.abilityScores },
    skills: [...mechanics.skills],
    traits: [...mechanics.traits],
    growthLog: [...mechanics.growthLog],
    progress: mechanics.progress.map((entry) => ({ ...entry })),
  };
  const completed: GrowthEntry[] = [];
  const rejected: string[] = [];

  for (const award of awards.slice(0, 2)) {
    const scaled = Math.round(award.amount * rate * 100) / 100;
    if (scaled <= 0) continue;
    const target = award.kind === "ability" ? award.target.toLowerCase().trim() : award.kind === "skill" ? normalizeSkillLabel(award.target) ?? "" : award.target.trim().slice(0, 120);
    if (!target) continue;
    if (award.kind === "ability" && !ABILITIES.includes(target as AbilityId)) {
      rejected.push(`${award.target} is not an ability`);
      continue;
    }
    const key = `${award.kind}:${target}`;
    const existing = next.progress.find((entry) => `${entry.kind}:${entry.target}` === key);
    const amount = (existing?.amount ?? 0) + scaled;
    if (amount < 1) {
      if (existing) {
        existing.amount = Math.min(0.99, amount);
        existing.updatedAt = now;
      } else {
        next.progress.push({ kind: award.kind, target, amount: Math.min(0.99, amount), updatedAt: now });
      }
      continue;
    }
    next.progress = next.progress.filter((entry) => `${entry.kind}:${entry.target}` !== key);

    if (award.kind === "ability") {
      const ability = target as AbilityId;
      if (next.abilityScores[ability] >= budget.maxScore) {
        rejected.push(`${ABILITY_LABELS[ability]} is already at the ceiling for this difficulty`);
        continue;
      }
      const before = String(next.abilityScores[ability]);
      next.abilityScores[ability] += 1;
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "ability", target, before, after: String(next.abilityScores[ability]), rationale: award.rationale, createdAt: now });
    } else if (award.kind === "skill") {
      if (next.skills.some((skill) => normalizeSkillLabel(skill.label) === target)) continue;
      if (next.skills.length >= budget.maxSkills) {
        rejected.push("skill ceiling reached for this difficulty");
        continue;
      }
      next.skills.push({ label: target, ability: award.ability ?? "wis" });
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "skill", target, before: "untrained", after: "proficient", rationale: award.rationale, createdAt: now });
    } else if (award.kind === "trait") {
      if (next.traits.includes(target)) continue;
      if (next.traits.length >= budget.maxTraits) {
        rejected.push("trait ceiling reached for this difficulty");
        continue;
      }
      next.traits.push(target);
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "trait", target, before: "—", after: target, rationale: award.rationale, createdAt: now });
    } else {
      if (next.proficiencyBonus >= budget.maxProficiencyBonus) {
        rejected.push("proficiency bonus ceiling reached for this difficulty");
        continue;
      }
      const before = `+${next.proficiencyBonus}`;
      next.proficiencyBonus += 1;
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "proficiency-bonus", target, before, after: `+${next.proficiencyBonus}`, rationale: award.rationale, createdAt: now });
    }
  }
  next.growthLog.push(...completed);
  return { mechanics: next, completed, rejected };
}

export function difficultyUsesDice(difficulty: GameDifficulty): boolean {
  return difficulty !== "sandbox";
}

export function checkDifficultyRange(difficulty: GameDifficulty): [number, number] {
  if (difficulty === "easy") return [5, 12];
  if (difficulty === "hard") return [13, 22];
  return [10, 18];
}

export function clampDifficultyClass(value: number, difficulty: GameDifficulty): number {
  const [minimum, maximum] = checkDifficultyRange(difficulty);
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

export function validDiceCheckPlan(value: unknown): value is DiceCheckPlan {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const plan = value as Record<string, unknown>;
  if (![plan.id, plan.campaignId, plan.playerInput, plan.actionSummary, plan.canonicalIntent, plan.fingerprint, plan.targetKey, plan.reason, plan.createdAt].every((entry) => typeof entry === "string" && entry.trim())) return false;
  if (String(plan.targetKey).length > 160) return false;
  if (!Number.isSafeInteger(plan.turnNumber) || !Number.isSafeInteger(plan.difficultyClass)) return false;
  if (plan.checkType !== "skill" && plan.checkType !== "saving-throw") return false;
  if (typeof plan.ability !== "string" || !ABILITIES.includes(plan.ability as AbilityId)) return false;
  if (plan.skill !== undefined && normalizeSkillLabel(plan.skill) !== plan.skill) return false;
  if (!Number.isSafeInteger(plan.situationalModifier) || Math.abs(Number(plan.situationalModifier)) > 3) return false;
  if (!["normal", "advantage", "disadvantage"].includes(String(plan.advantage))) return false;
  if (!["public", "secret"].includes(String(plan.visibility))) return false;
  if (typeof plan.mixedPossible !== "boolean") return false;
  const outcomes = plan.outcomes;
  if (outcomes === null || typeof outcomes !== "object" || Array.isArray(outcomes)) return false;
  return DICE_OUTCOME_TIERS.every((tier) => {
    const outcome = (outcomes as Record<string, unknown>)[tier];
    return outcome !== null && typeof outcome === "object" && !Array.isArray(outcome)
      && typeof (outcome as Record<string, unknown>).publicSummary === "string"
      && typeof (outcome as Record<string, unknown>).narrationDetails === "string";
  });
}

export function validDiceRoll(value: unknown): value is DiceRollResult {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const roll = value as Record<string, unknown>;
  return Array.isArray(roll.naturalRolls) && roll.naturalRolls.length >= 1 && roll.naturalRolls.length <= 2
    && roll.naturalRolls.every((entry) => Number.isSafeInteger(entry) && Number(entry) >= 1 && Number(entry) <= 20)
    && Number.isSafeInteger(roll.keptRoll) && Number(roll.keptRoll) >= 1 && Number(roll.keptRoll) <= 20
    && Number.isSafeInteger(roll.total)
    && Number.isSafeInteger(roll.seed)
    && DICE_OUTCOME_TIERS.includes(roll.outcome as DiceOutcomeTier)
    && typeof roll.committedAt === "string";
}

export function validPendingDiceCheck(value: unknown): value is PendingDiceCheck {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const pending = value as Record<string, unknown>;
  return validDiceCheckPlan(pending.plan)
    && (pending.status === "awaiting-confirmation" || pending.status === "awaiting-narration")
    && (pending.roll === undefined || validDiceRoll(pending.roll))
    && (pending.status === "awaiting-confirmation" || pending.roll !== undefined);
}
