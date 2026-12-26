import { describe, expect, it } from "vitest";
import {
  checkSeed,
  abilityModifier,
  aggregateOutcome,
  applyChapterGrowth,
  calculateDiceOdds,
  formatOdds,
  hashFingerprint,
  normalizeGrowthTarget,
  normalizePlayerMechanics,
  rollDiceCheck,
  totalCheckModifier,
  validPendingDiceCheck,
  type DiceCheckComponent,
  type DiceCheckPlan,
  type PlayerMechanics,
} from "./dice";

function outcomes() {
  return {
    criticalSuccess: { publicSummary: "triumph", narrationDetails: "triumph" },
    success: { publicSummary: "success", narrationDetails: "success" },
    mixed: { publicSummary: "partial", narrationDetails: "partial" },
    failure: { publicSummary: "failure", narrationDetails: "failure" },
    criticalFailure: { publicSummary: "disaster", narrationDetails: "disaster" },
  };
}

function plan(partial: Partial<DiceCheckPlan> = {}): DiceCheckPlan {
  return {
    id: "check", campaignId: "campaign-a", turnNumber: 3, playerInput: "I pick the lock", actionSummary: "pick the lock",
    canonicalIntent: "pick the lock with hidden picks",
    checkType: "skill", components: [{ label: "pick the lock", ability: "dex", skill: "lockpicking", difficultyClass: 14, situationalModifier: 0, advantage: "normal" }],
    visibility: "public", reason: "risky", outcomes: outcomes(), createdAt: new Date().toISOString(),
    ...partial,
  };
}

function mechanics(): PlayerMechanics {
  return {
    abilityScores: { str: 12, dex: 15, con: 11, int: 10, wis: 13, cha: 8 },
    proficiencyBonus: 2,
    skills: [{ label: "lockpicking", ability: "dex" }],
    feats: [],
    growthLog: [],
    progress: [],
    powerSummary: "nimble",
  };
}

describe("dice resolution", () => {
  it("derives ability modifiers from scores", () => {
    expect(abilityModifier(10)).toBe(0);
    expect(abilityModifier(15)).toBe(2);
    expect(abilityModifier(8)).toBe(-1);
    expect(abilityModifier(13)).toBe(1);
    expect(abilityModifier(20)).toBe(5);
  });

  it("combines ability, proficiency bonus, and situational modifiers", () => {
    // dex 15 -> +2, proficient -> +2, situational +0 = 4
    expect(totalCheckModifier(mechanics(), plan().components[0])).toBe(4);
    expect(totalCheckModifier(mechanics(), { ...plan().components[0], situationalModifier: -2 })).toBe(2);
    expect(totalCheckModifier(mechanics(), { ...plan().components[0], skill: undefined, ability: "str" })).toBe(1);
  });

  it("aggregates component results into the five tiers by counting", () => {
    const success = { success: true, critical: false, fumbled: false };
    const failure = { success: false, critical: false, fumbled: false };
    const critical = { success: true, critical: true, fumbled: false };
    const fumbled = { success: false, critical: false, fumbled: true };
    expect(aggregateOutcome([critical])).toBe("criticalSuccess");
    expect(aggregateOutcome([fumbled])).toBe("criticalFailure");
    expect(aggregateOutcome([success])).toBe("success");
    expect(aggregateOutcome([failure])).toBe("failure");
    // a single component can never be mixed — partial success needs separable elements
    expect(aggregateOutcome([success, failure])).toBe("mixed");
    expect(aggregateOutcome([failure, success, failure])).toBe("mixed");
    expect(aggregateOutcome([success, success])).toBe("success");
    expect(aggregateOutcome([failure, failure])).toBe("failure");
    expect(aggregateOutcome([critical, success])).toBe("success");
    expect(aggregateOutcome([critical, critical])).toBe("criticalSuccess");
    expect(aggregateOutcome([fumbled, fumbled])).toBe("criticalFailure");
    expect(aggregateOutcome([critical, failure])).toBe("mixed");
    expect(aggregateOutcome([fumbled, success])).toBe("mixed");
  });

  it("the same plan always produces the same roll", () => {
    const first = rollDiceCheck(plan(), mechanics());
    const second = rollDiceCheck(plan(), mechanics());
    expect(second.componentRolls[0].keptRoll).toBe(first.componentRolls[0].keptRoll);
    expect(second.outcome).toBe(first.outcome);
  });

  it("campaign identity scopes the deterministic seed, target and wording do not", () => {
    // the seed is campaign + turn nonce + mechanical frame only: rewording or retargeting
    // must never produce a different roll — that surface only ever enabled seed-shopping
    const base = rollDiceCheck(plan(), mechanics()).componentRolls[0].keptRoll;
    expect(rollDiceCheck(plan({ campaignId: "campaign-a" }), mechanics()).componentRolls[0].keptRoll).toBe(base);
    expect(rollDiceCheck(plan({ campaignId: "campaign-b" }), mechanics()).componentRolls[0].keptRoll).not.toBe(base);
  });

  it("repeating the same action on a later turn rolls fresh", () => {
    // crash-replay within a turn reproduces the committed roll, but a new attempt turns
    // later must be independent — otherwise failures are permanent for exact wordings
    expect(checkSeed(plan({ turnNumber: 3 }))).toBe(checkSeed(plan({ turnNumber: 3 })));
    expect(checkSeed(plan({ turnNumber: 4 }))).not.toBe(checkSeed(plan({ turnNumber: 3 })));
    expect(checkSeed(plan({ turnNumber: 12 }))).not.toBe(checkSeed(plan({ turnNumber: 3 })));
  });

  it("advantage keeps the higher roll and disadvantage the lower", () => {
    const sequence = [0.0, 0.95]; let index = 0;
    const random = () => sequence[index++ % sequence.length];
    const advantaged: DiceCheckPlan = { ...plan(), components: [{ ...plan().components[0], advantage: "advantage" }] };
    expect(rollDiceCheck(advantaged, mechanics(), random).componentRolls[0].keptRoll).toBe(20);
    index = 0;
    const disadvantaged: DiceCheckPlan = { ...plan(), components: [{ ...plan().components[0], advantage: "disadvantage" }] };
    expect(rollDiceCheck(disadvantaged, mechanics(), random).componentRolls[0].keptRoll).toBe(1);
  });

  it("multi-component checks roll one die chain per component in order", () => {
    // first component rolls high (success), second low (failure) -> mixed, honestly partial
    const sequence = [0.9, 0.05]; let index = 0;
    const random = () => sequence[index++ % sequence.length];
    const second: DiceCheckComponent = { label: "slip past", ability: "dex", difficultyClass: 15, situationalModifier: 0, advantage: "normal" };
    const combined: DiceCheckPlan = { ...plan(), components: [plan().components[0], second] };
    const roll = rollDiceCheck(combined, mechanics(), random);
    expect(roll.componentRolls.length).toBe(2);
    expect(roll.componentRolls[0].success).toBe(true);
    expect(roll.componentRolls[1].success).toBe(false);
    expect(roll.outcome).toBe("mixed");
  });

  it("odds for all five tiers sum to 100", () => {
    for (const advantage of ["normal", "advantage", "disadvantage"] as const) {
      const variant: DiceCheckPlan = { ...plan(), components: [{ ...plan().components[0], advantage }] };
      const odds = calculateDiceOdds(variant, mechanics());
      const total = odds.criticalSuccess + odds.success + odds.mixed + odds.failure + odds.criticalFailure;
      expect(total).toBeCloseTo(100, 5);
    }
  });

  it("exact odds for a single-component normal roll", () => {
    // modifier +4 vs DC 14: plain success on natural 10-19 (10/20), plain failure on 2-9 (8/20),
    // critical success on 20, critical failure on 1, and mixed is impossible with one component
    const odds = calculateDiceOdds(plan(), mechanics());
    expect(odds.criticalSuccess).toBeCloseTo(5);
    expect(odds.criticalFailure).toBeCloseTo(5);
    expect(odds.success).toBeCloseTo(50);
    expect(odds.mixed).toBeCloseTo(0);
    expect(odds.failure).toBeCloseTo(40);
  });

  it("multi-component odds multiply honestly instead of blending", () => {
    // two copies of the same 55%-success component: full success is 0.55^2 ~= 30%
    // (plus critical overlaps), and mixed — exactly one succeeds — is the largest tier.
    const combined: DiceCheckPlan = { ...plan(), components: [plan().components[0], { ...plan().components[0], label: "slip away" }] };
    const odds = calculateDiceOdds(combined, mechanics());
    const total = odds.criticalSuccess + odds.success + odds.mixed + odds.failure + odds.criticalFailure;
    expect(total).toBeCloseTo(100, 5);
    // per component: P(any success) = 0.55 -> both succeed = 0.3025; tier success excludes the
    // all-critical sliver (0.05^2 = 0.0025) -> 30%
    expect(odds.success).toBeCloseTo(30);
    expect(odds.criticalSuccess).toBeCloseTo(0.25);
    // mixed = exactly one success: 2 * 0.55 * 0.45 -> dominant tier, honest multiplication
    // instead of the single-roll blend this replaces
    expect(odds.mixed).toBeCloseTo(49.5);
    expect(odds.failure).toBeCloseTo(20);
    expect(odds.criticalFailure).toBeCloseTo(0.25);
  });
});

describe("normalizePlayerMechanics", () => {
  it("starting sheets are not count-capped — strictness is adjudicator guidance, scale bounds still apply", () => {
    const { mechanics: normalized } = normalizePlayerMechanics({
      abilityScores: { str: 18, dex: 18, con: 16, int: 14, wis: 14, cha: 12 },
      skills: [
        { label: "Stealth", ability: "dex" },
        { label: "Archery", ability: "dex" },
        { label: "Lore", ability: "int" },
      ],
      feats: ["Godlike toughness"],
    });
    // creation-time power is the adjudicator LLM's judgment, never hardcoded count caps:
    // all skills and feats survive normalization even on hard mode
    expect(normalized.skills.length).toBe(3);
    expect(normalized.feats.length).toBe(1);
    expect(normalized.abilityScores.str).toBe(18);
    // the mechanical scale itself still bounds scores at creation
    const { mechanics: overScale } = normalizePlayerMechanics({
      abilityScores: { str: 24, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: [], feats: [],
    });
    expect(overScale.abilityScores.str).toBe(20);
    // normalization never cuts a legitimately-built sheet: progression ceilings
    // are enforced where increases happen (applyChapterGrowth), not retroactively —
    // a revision of a strong starting sheet must survive normalization intact
    const { mechanics: progressed } = normalizePlayerMechanics({
      abilityScores: { str: 19, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      skills: [], feats: [],
    });
    expect(progressed.abilityScores.str).toBe(19);
  });

  it("normal mode accepts a standard-array-like hero", () => {
    const { mechanics: normalized, adjustments } = normalizePlayerMechanics({
      abilityScores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      skills: [{ label: "athletics", ability: "str" }],
      feats: ["soldier training"],
    });
    expect(normalized.abilityScores.str).toBe(15);
    expect(adjustments).toEqual([]);
  });

  it("sandbox leaves powerful characters untouched", () => {
    const { mechanics: normalized } = normalizePlayerMechanics({
      abilityScores: { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 },
    });
    expect(normalized.abilityScores.str).toBe(20);
  });
});

describe("pending check validation", () => {
  it("accepts a complete pending check and rejects malformed ones", () => {
    const pending = { plan: plan(), status: "awaiting-confirmation" };
    expect(validPendingDiceCheck(pending)).toBe(true);
    expect(validPendingDiceCheck({ ...pending, status: "awaiting-narration" })).toBe(false);
    expect(validPendingDiceCheck({ plan: { ...plan(), components: [{ ...plan().components[0], skill: "Not Normalized!" }] }, status: "awaiting-confirmation" })).toBe(false);
    expect(validPendingDiceCheck({ plan: { ...plan(), components: [] }, status: "awaiting-confirmation" })).toBe(false);
    expect(validPendingDiceCheck({ plan: { ...plan(), campaignId: "" }, status: "awaiting-confirmation" })).toBe(false);
  });
});

describe("seed hashing", () => {
  it("is stable and distinct", () => {
    expect(hashFingerprint("abc")).toBe(hashFingerprint("abc"));
    expect(hashFingerprint("abc")).not.toBe(hashFingerprint("abd"));
  });
});

describe("chapter growth", () => {
  it("accumulates fractional progress and completes at 1.0", () => {
    const start = mechanics();
    const first = applyChapterGrowth(start, [{ kind: "ability", target: "str", rationale: "gym", amount: 0.4 }], "normal", 5, 1);
    expect(first.mechanics.abilityScores.str).toBe(12);
    expect(first.mechanics.progress).toMatchObject([{ kind: "ability", target: "str", amount: 0.4 }]);
    expect(first.completed).toHaveLength(0);

    const second = applyChapterGrowth(first.mechanics, [{ kind: "ability", target: "str", rationale: "more gym", amount: 0.4 }], "normal", 9, 2);
    expect(second.mechanics.progress).toMatchObject([{ amount: 0.8 }]);

    const third = applyChapterGrowth(second.mechanics, [{ kind: "ability", target: "str", rationale: "peak training", amount: 0.4 }], "normal", 12, 3);
    expect(third.mechanics.abilityScores.str).toBe(13);
    expect(third.mechanics.progress).toHaveLength(0);
    expect(third.completed).toMatchObject([{ kind: "ability", target: "str", before: "12", after: "13" }]);
    expect(third.mechanics.growthLog).toHaveLength(1);
  });

  it("scales progression rate by difficulty", () => {
    const easy = applyChapterGrowth(mechanics(), [{ kind: "ability", target: "str", rationale: "gym", amount: 0.4 }], "easy", 5, 1);
    expect(easy.mechanics.progress[0]?.amount).toBeCloseTo(0.6);
    const hard = applyChapterGrowth(mechanics(), [{ kind: "ability", target: "str", rationale: "gym", amount: 0.4 }], "hard", 5, 1);
    expect(hard.mechanics.progress[0]?.amount).toBeCloseTo(0.2);
  });

  it("enforces difficulty ceilings on completion", () => {
    const strong = {
      ...mechanics(), abilityScores: { ...mechanics().abilityScores, str: 16 },
      progress: [{ kind: "ability" as const, target: "str", amount: 0.9, updatedAt: "" }],
    };
    const result = applyChapterGrowth(strong, [{ kind: "ability", target: "str", rationale: "gym", amount: 0.4 }], "hard", 5, 1);
    expect(result.mechanics.abilityScores.str).toBe(16);
    expect(result.rejected.length).toBeGreaterThan(0);
  });

  it("skills complete with world-appropriate labels and abilities", () => {
    const result = applyChapterGrowth(mechanics(), [{ kind: "skill", target: "Driving", rationale: "lessons", amount: 1, ability: "dex" }], "normal", 5, 1);
    expect(result.mechanics.skills).toContainEqual({ label: "driving", ability: "dex" });
  });

  it("canonicalizes growth targets the same way accumulation does", () => {
    expect(normalizeGrowthTarget("skill", "Ember-Spark Spellcasting!")).toBe("ember spark spellcasting");
    expect(normalizeGrowthTarget("skill", "ember spark spellcasting")).toBe("ember spark spellcasting");
    expect(normalizeGrowthTarget("ability", " STR ")).toBe("str");
  });

  it("keeps punctuation variants of one skill in one accumulator", () => {
    const first = applyChapterGrowth(mechanics(), [{ kind: "skill", target: "Ember-Spark Spellcasting!", rationale: "lesson", amount: 0.4, ability: "int" }], "normal", 5, 1);
    const second = applyChapterGrowth(first.mechanics, [{ kind: "skill", target: "ember spark spellcasting", rationale: "practice", amount: 0.4, ability: "int" }], "normal", 6, 1);
    expect(second.mechanics.progress).toHaveLength(1);
    expect(second.mechanics.progress[0]).toMatchObject({ kind: "skill", target: "ember spark spellcasting" });
    expect(second.mechanics.progress[0]?.amount).toBeCloseTo(0.8);
  });
});

it("never shows a possible outcome as 0% or an uncertain one as 100%", () => {
  expect([0, 0.25, 1, 49.5, 99.75, 100].map(formatOdds)).toEqual(["0%", "<1%", "1%", "50%", ">99%", "100%"]);
});
