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

export function normalizeFeat(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = value.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 120);
  return cleaned || undefined;
}

export function normalizeGrowthTarget(kind: ProgressAccumulator["kind"], target: string): string {
  if (kind === "ability") return target.toLowerCase().trim();
  if (kind === "skill") return normalizeSkillLabel(target) ?? "";
  if (kind === "feat") return normalizeFeat(target) ?? "";
  return target.trim().slice(0, 120);
}

export interface SkillProficiency {
  label: string;
  ability: AbilityId;
}

export interface GrowthRejection {
  kind: "ability" | "skill" | "feat" | "proficiency-bonus";
  target: string;
  reason: string;
  turnNumber: number;
  chapterIndex: number | null;
  createdAt: string;
}

export interface GrowthEntry {
  id: string;
  turnNumber: number;
  chapterIndex: number | null;
  kind: "ability" | "skill" | "feat" | "proficiency-bonus";
  target: string;
  before: string;
  after: string;
  rationale: string;
  createdAt: string;
}

export interface ProgressAccumulator {
  kind: "ability" | "skill" | "feat" | "proficiency-bonus";
  target: string;
  amount: number;
  updatedAt: string;
  // the adjudicator's reason for the latest contribution — fractional progress
  // otherwise carries no evidence of what earned it
  rationale?: string;
}

export interface PlayerMechanics {
  abilityScores: Record<AbilityId, number>;
  proficiencyBonus: number;
  skills: SkillProficiency[];
  feats: string[];
  growthLog: GrowthEntry[];
  growthRejections?: GrowthRejection[];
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

/** One independently-uncertain element of a check. A simple action is a single
 * component; a combined action ("sneak past the guard AND pick the lock") is one
 * component per element, each rolled separately — odds multiply honestly instead of
 * blending into one approximation. */
export interface DiceCheckComponent {
  /** 2-5 words naming the element, for display and narration binding ("pick the lock"). */
  label: string;
  ability: AbilityId;
  skill?: string;
  difficultyClass: number;
  situationalModifier: number;
  advantage: DiceAdvantage;
}

export const MAX_CHECK_COMPONENTS = 4;

export interface DiceCheckPlan {
  id: string;
  /** Campaign scope for the deterministic seed; stored in the plan because rolling does not receive the session. */
  campaignId: string;
  turnNumber: number;
  playerInput: string;
  actionSummary: string;
  canonicalIntent: string;
  /** Stable machine identity of the action target, preferably an established character/item/location id. */
  checkType: DiceCheckType;
  components: DiceCheckComponent[];
  visibility: DiceVisibility;
  reason: string;
  outcomes: Record<DiceOutcomeTier, DiceOutcomeBrief>;
  createdAt: string;
}

export interface ComponentRoll {
  naturalRolls: number[];
  keptRoll: number;
  total: number;
  success: boolean;
  /** kept natural 20 — always a success. */
  critical: boolean;
  /** kept natural 1 — always a failure. */
  fumbled: boolean;
}

export interface DiceRollResult {
  componentRolls: ComponentRoll[];
  outcome: DiceOutcomeTier;
  seed: number;
  committedAt: string;
}

export interface PendingDiceCheck {
  plan: DiceCheckPlan;
  status: "awaiting-confirmation" | "awaiting-narration";
  roll?: DiceRollResult;
  /** What the player originally typed, preserved across the confirmation pause so the stored turn keeps it. */
  typedInput?: string;
}

export function emptyPlayerMechanics(): PlayerMechanics {
  return {
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    proficiencyBonus: 2,
    skills: [],
    feats: [],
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

export function baseCheckModifier(mechanics: PlayerMechanics, component: Pick<DiceCheckComponent, "ability" | "skill">): number {
  const proficient = findSkill(mechanics, component.skill) ? mechanics.proficiencyBonus : 0;
  return abilityScoreModifier(mechanics, component.ability) + proficient;
}

export function totalCheckModifier(mechanics: PlayerMechanics, component: Pick<DiceCheckComponent, "ability" | "skill" | "situationalModifier">): number {
  return baseCheckModifier(mechanics, component) + component.situationalModifier;
}

/** Aggregate tier from per-component results, by counting alone:
 * all criticals -> criticalSuccess, all fumbles -> criticalFailure,
 * no failures -> success, some of each -> mixed, none succeeding -> failure.
 * A single-component check can therefore never be mixed — partial success only
 * exists when the action genuinely has separable elements. */
export function aggregateOutcome(rolls: Pick<ComponentRoll, "success" | "critical" | "fumbled">[]): DiceOutcomeTier {
  if (rolls.length > 0 && rolls.every((roll) => roll.critical)) return "criticalSuccess";
  if (rolls.length > 0 && rolls.every((roll) => roll.fumbled)) return "criticalFailure";
  const failures = rolls.filter((roll) => !roll.success).length;
  if (failures === 0) return "success";
  if (failures < rolls.length) return "mixed";
  return "failure";
}

function rollComponent(component: DiceCheckComponent, mechanics: PlayerMechanics, generator: () => number): ComponentRoll {
  const first = d20(generator);
  const second = component.advantage === "normal" ? undefined : d20(generator);
  const naturalRolls = second === undefined ? [first] : [first, second];
  const keptRoll = second === undefined
    ? first
    : component.advantage === "advantage" ? Math.max(first, second) : Math.min(first, second);
  const total = keptRoll + totalCheckModifier(mechanics, component);
  const critical = keptRoll === 20;
  const fumbled = keptRoll === 1;
  return {
    naturalRolls,
    keptRoll,
    total,
    success: critical || (!fumbled && total >= component.difficultyClass),
    critical,
    fumbled,
  };
}

function seedScopeText(value: string | undefined): string {
  return value?.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 160) ?? "";
}

// the seed is just campaign + turn nonce + the check's mechanical frame. a turn carries at
// most one check, so nothing else is needed: replay within a turn reproduces the committed
// roll, a later turn rolls fresh, and the action's wording or target deliberately play no
// part — hashing input text only ever invented seed-shopping surface without buying anything.
export function checkSeed(plan: Pick<DiceCheckPlan, "campaignId" | "components" | "turnNumber">): number {
  return hashFingerprint(JSON.stringify([
    seedScopeText(plan.campaignId),
    plan.components.map((component) => `${component.ability}:${component.skill ?? ""}`).join("|"),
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
  const componentRolls = plan.components.map((component) => rollComponent(component, mechanics, generator));
  return {
    componentRolls,
    outcome: aggregateOutcome(componentRolls),
    seed,
    committedAt,
  };
}

/** Per-component probability masses over the four roll categories that matter
 * for aggregation. Exact: enumerates the 400 ordered d20 pairs (advantage picks
 * one of them; for a normal roll the pair is the same die twice, which cancels). */
function componentDistribution(component: Pick<DiceCheckComponent, "difficultyClass" | "advantage" | "ability" | "skill" | "situationalModifier">, mechanics: PlayerMechanics): { critical: number; fumbled: number; plainSuccess: number; plainFailure: number } {
  const modifier = totalCheckModifier(mechanics, component);
  const counts = { critical: 0, fumbled: 0, plainSuccess: 0, plainFailure: 0 };
  for (let first = 1; first <= 20; first += 1) {
    for (let second = 1; second <= 20; second += 1) {
      const kept = component.advantage === "normal" ? first : component.advantage === "advantage" ? Math.max(first, second) : Math.min(first, second);
      if (component.advantage === "normal" && second !== first) continue;
      if (kept === 20) counts.critical += 1;
      else if (kept === 1) counts.fumbled += 1;
      else if (kept + modifier >= component.difficultyClass) counts.plainSuccess += 1;
      else counts.plainFailure += 1;
    }
  }
  const divisor = component.advantage === "normal" ? 20 : 400;
  return { critical: counts.critical / divisor, fumbled: counts.fumbled / divisor, plainSuccess: counts.plainSuccess / divisor, plainFailure: counts.plainFailure / divisor };
}

/** Exact aggregate odds: enumerates the 4^N combinations of independent
 * per-component categories. N is capped small enough that this stays trivial. */
export function calculateDiceOdds(plan: Pick<DiceCheckPlan, "components">, mechanics: PlayerMechanics): Record<DiceOutcomeTier, number> {
  const distributions = plan.components.map((component) => componentDistribution(component, mechanics));
  const totals = Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, 0])) as Record<DiceOutcomeTier, number>;
  const walk = (index: number, probability: number, acc: { critical: number; fumbled: number; success: number; failure: number }): void => {
    if (index >= distributions.length) {
      const tier: DiceOutcomeTier = acc.critical === distributions.length ? "criticalSuccess"
        : acc.fumbled === distributions.length ? "criticalFailure"
        : acc.failure === 0 ? "success"
        : acc.success > 0 ? "mixed"
        : "failure";
      totals[tier] += probability;
      return;
    }
    const dist = distributions[index];
    walk(index + 1, probability * dist.critical, { ...acc, critical: acc.critical + 1, success: acc.success + 1 });
    walk(index + 1, probability * dist.fumbled, { ...acc, fumbled: acc.fumbled + 1, failure: acc.failure + 1 });
    walk(index + 1, probability * dist.plainSuccess, { ...acc, success: acc.success + 1 });
    walk(index + 1, probability * dist.plainFailure, { ...acc, failure: acc.failure + 1 });
  };
  walk(0, 1, { critical: 0, fumbled: 0, success: 0, failure: 0 });
  return Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, totals[tier] * 100])) as Record<DiceOutcomeTier, number>;
}

export interface PowerBudget {
  startMaxScore: number;
  startModTotalCap: number;
  startSkills: number;
  startFeats: number;
  startInventoryItems: number;
  maxScore: number;
  maxProficiencyBonus: number;
  maxSkills: number;
  maxFeats: number;
}

export function powerBudget(difficulty: GameDifficulty): PowerBudget {
  if (difficulty === "sandbox") return { startMaxScore: 20, startModTotalCap: 99, startSkills: 20, startFeats: 10, startInventoryItems: 20, maxScore: 20, maxProficiencyBonus: 6, maxSkills: 20, maxFeats: 10 };
  if (difficulty === "easy") return { startMaxScore: 18, startModTotalCap: 11, startSkills: 5, startFeats: 3, startInventoryItems: 8, maxScore: 20, maxProficiencyBonus: 5, maxSkills: 7, maxFeats: 5 };
  if (difficulty === "hard") return { startMaxScore: 13, startModTotalCap: 1, startSkills: 2, startFeats: 0, startInventoryItems: 3, maxScore: 16, maxProficiencyBonus: 3, maxSkills: 4, maxFeats: 2 };
  return { startMaxScore: 15, startModTotalCap: 6, startSkills: 3, startFeats: 1, startInventoryItems: 5, maxScore: 18, maxProficiencyBonus: 4, maxSkills: 5, maxFeats: 3 };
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

  const rawFeats = Array.isArray(input.feats) ? input.feats : [];
  const feats = [...new Set(rawFeats.map(normalizeFeat).filter((feat): feat is string => Boolean(feat)))];
  const featCap = progression === "starting" ? budget.startFeats : budget.maxFeats;
  if (feats.length > featCap) {
    feats.length = featCap;
    adjustments.push(`feats capped at ${featCap}`);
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
        if (!["ability", "skill", "feat", "proficiency-bonus"].includes(String(record.kind)) || typeof record.target !== "string") return [];
        if (typeof record.amount !== "number" || !Number.isFinite(record.amount) || record.amount <= 0) return [];
        return [{ kind: record.kind as ProgressAccumulator["kind"], target: record.target, amount: Math.min(0.99, record.amount), updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "", ...(typeof record.rationale === "string" && record.rationale.trim() ? { rationale: record.rationale.slice(0, 300) } : {}) }];
      })
    : [];

  const powerSummary = typeof input.powerSummary === "string" && input.powerSummary.trim()
    ? input.powerSummary.replace(/\s+/g, " ").trim().slice(0, 240)
    : emptyPlayerMechanics().powerSummary;
  const growthRejections = Array.isArray(input.growthRejections)
    ? input.growthRejections.filter((entry): entry is GrowthRejection => entry !== null && typeof entry === "object" && !Array.isArray(entry)
        && typeof (entry as GrowthRejection).target === "string" && typeof (entry as GrowthRejection).reason === "string")
    : undefined;
  return { mechanics: { abilityScores, proficiencyBonus, skills, feats, growthLog, ...(growthRejections?.length ? { growthRejections } : {}), progress, powerSummary }, adjustments };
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
    feats: [...mechanics.feats],
    growthLog: [...mechanics.growthLog],
    progress: mechanics.progress.map((entry) => ({ ...entry })),
  };
  const completed: GrowthEntry[] = [];
  const rejected: string[] = [];

  const reject = (award: (typeof awards)[number], reason: string) => {
    rejected.push(reason);
    next.growthRejections = [...(next.growthRejections ?? []), { kind: award.kind, target: award.target, reason, turnNumber, chapterIndex, createdAt: now }];
  };

  for (const award of awards) {
    const scaled = Math.round(award.amount * rate * 100) / 100;
    if (scaled <= 0) continue;
    const target = normalizeGrowthTarget(award.kind, award.target);
    if (!target) continue;
    if (award.kind === "ability" && !ABILITIES.includes(target as AbilityId)) {
      reject(award, `${award.target} is not an ability`);
      continue;
    }
    const key = `${award.kind}:${target}`;
    const existing = next.progress.find((entry) => `${entry.kind}:${entry.target}` === key);
    const amount = (existing?.amount ?? 0) + scaled;
    if (amount < 1) {
      if (existing) {
        existing.amount = Math.min(0.99, amount);
        existing.updatedAt = now;
        existing.rationale = award.rationale.slice(0, 300);
      } else {
        next.progress.push({ kind: award.kind, target, amount: Math.min(0.99, amount), updatedAt: now, rationale: award.rationale.slice(0, 300) });
      }
      continue;
    }
    next.progress = next.progress.filter((entry) => `${entry.kind}:${entry.target}` !== key);

    if (award.kind === "ability") {
      const ability = target as AbilityId;
      if (next.abilityScores[ability] >= budget.maxScore) {
        reject(award, `${ABILITY_LABELS[ability]} is already at the ceiling for this difficulty`);
        continue;
      }
      const before = String(next.abilityScores[ability]);
      next.abilityScores[ability] += 1;
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "ability", target, before, after: String(next.abilityScores[ability]), rationale: award.rationale, createdAt: now });
    } else if (award.kind === "skill") {
      if (next.skills.some((skill) => normalizeSkillLabel(skill.label) === target)) continue;
      if (next.skills.length >= budget.maxSkills) {
        reject(award, "skill ceiling reached for this difficulty");
        continue;
      }
      next.skills.push({ label: target, ability: award.ability ?? "wis" });
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "skill", target, before: "untrained", after: "proficient", rationale: award.rationale, createdAt: now });
    } else if (award.kind === "feat") {
      if (next.feats.includes(target)) continue;
      if (next.feats.length >= budget.maxFeats) {
        reject(award, "feat ceiling reached for this difficulty");
        continue;
      }
      next.feats.push(target);
      completed.push({ id: crypto.randomUUID(), turnNumber, chapterIndex, kind: "feat", target, before: "—", after: target, rationale: award.rationale, createdAt: now });
    } else {
      if (next.proficiencyBonus >= budget.maxProficiencyBonus) {
        reject(award, "proficiency bonus ceiling reached for this difficulty");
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

function validComponent(value: unknown): value is DiceCheckComponent {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const component = value as Record<string, unknown>;
  return typeof component.label === "string" && component.label.trim().length > 0
    && typeof component.ability === "string" && ABILITIES.includes(component.ability as AbilityId)
    && (component.skill === undefined || normalizeSkillLabel(component.skill) === component.skill)
    && Number.isSafeInteger(component.difficultyClass)
    && Number.isSafeInteger(component.situationalModifier) && Math.abs(Number(component.situationalModifier)) <= 3
    && ["normal", "advantage", "disadvantage"].includes(String(component.advantage));
}

export function validDiceCheckPlan(value: unknown): value is DiceCheckPlan {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const plan = value as Record<string, unknown>;
  if (![plan.id, plan.campaignId, plan.playerInput, plan.actionSummary, plan.canonicalIntent, plan.reason, plan.createdAt].every((entry) => typeof entry === "string" && entry.trim())) return false;
  if (!Number.isSafeInteger(plan.turnNumber)) return false;
  if (plan.checkType !== "skill" && plan.checkType !== "saving-throw") return false;
  if (!Array.isArray(plan.components) || plan.components.length < 1 || plan.components.length > MAX_CHECK_COMPONENTS || !plan.components.every(validComponent)) return false;
  if (!["public", "secret"].includes(String(plan.visibility))) return false;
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
  if (!Array.isArray(roll.componentRolls) || roll.componentRolls.length < 1 || roll.componentRolls.length > MAX_CHECK_COMPONENTS) return false;
  if (!roll.componentRolls.every((entry: unknown) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return false;
    const component = entry as Record<string, unknown>;
    return Array.isArray(component.naturalRolls) && component.naturalRolls.length >= 1 && component.naturalRolls.length <= 2
      && component.naturalRolls.every((die: unknown) => Number.isSafeInteger(die) && Number(die) >= 1 && Number(die) <= 20)
      && Number.isSafeInteger(component.keptRoll) && Number(component.keptRoll) >= 1 && Number(component.keptRoll) <= 20
      && Number.isSafeInteger(component.total)
      && typeof component.success === "boolean" && typeof component.critical === "boolean" && typeof component.fumbled === "boolean";
  })) return false;
  return Number.isSafeInteger(roll.seed)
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

/** Compact display text for a committed roll. Single-component checks read as
 * before ("14 / 9 → 17 vs DC 15"); multi-component checks name each element so
 * the partial-success split is visible. */
export function formatRollForDisplay(plan: Pick<DiceCheckPlan, "components">, roll: DiceRollResult): string {
  const parts = roll.componentRolls.map((componentRoll, index) => {
    const component = plan.components[index];
    const base = `${componentRoll.naturalRolls.join(" / ")} → ${componentRoll.total} vs DC ${component?.difficultyClass ?? "?"}`;
    return plan.components.length > 1 && component ? `${component.label}: ${base}` : base;
  });
  return parts.join("  ·  ");
}
