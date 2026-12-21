import { describe, expect, it } from "vitest";
import {
  checkSeed,
  abilityModifier,
  applyChapterGrowth,
  calculateDiceOdds,
  hashFingerprint,
  normalizePlayerMechanics,
  outcomeForRoll,
  rollDiceCheck,
  totalCheckModifier,
  validPendingDiceCheck,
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
    canonicalIntent: "pick the lock with hidden picks", fingerprint: "pick the lock|hidden picks|cell door", targetKey: "target:cell door",
    checkType: "skill", ability: "dex", skill: "lockpicking", difficultyClass: 14, situationalModifier: 0,
    advantage: "normal", visibility: "public", mixedPossible: true, reason: "risky", outcomes: outcomes(), createdAt: new Date().toISOString(),
    ...partial,
  };
}

function mechanics(): PlayerMechanics {
  return {
    abilityScores: { str: 12, dex: 15, con: 11, int: 10, wis: 13, cha: 8 },
    proficiencyBonus: 2,
    skills: [{ label: "lockpicking", ability: "dex" }],
    traits: [],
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
    expect(totalCheckModifier(mechanics(), plan())).toBe(4);
    expect(totalCheckModifier(mechanics(), plan({ situationalModifier: -2 }))).toBe(2);
    expect(totalCheckModifier(mechanics(), plan({ skill: undefined, ability: "str" }))).toBe(1);
  });

  it("maps totals to five outcome tiers with mixed margin", () => {
    expect(outcomeForRoll(10, 18, 14)).toBe("success");
    expect(outcomeForRoll(10, 17, 14)).toBe("success");
    expect(outcomeForRoll(10, 16, 14)).toBe("mixed");
    expect(outcomeForRoll(10, 14, 14)).toBe("mixed");
    expect(outcomeForRoll(10, 12, 14)).toBe("mixed");
    expect(outcomeForRoll(10, 11, 14)).toBe("failure");
    expect(outcomeForRoll(20, 9, 30)).toBe("criticalSuccess");
    expect(outcomeForRoll(1, 30, 5)).toBe("criticalFailure");
  });

  it("same fingerprint always produces the same roll", () => {
    const first = rollDiceCheck(plan(), mechanics());
    const second = rollDiceCheck(plan(), mechanics());
    expect(second.keptRoll).toBe(first.keptRoll);
    expect(second.outcome).toBe(first.outcome);
  });

  it("campaign and target identity scope the deterministic seed", () => {
    const base = rollDiceCheck(plan(), mechanics()).keptRoll;
    const sameScope = rollDiceCheck(plan({ campaignId: "campaign-a", targetKey: "target:cell door" }), mechanics()).keptRoll;
    const otherCampaign = rollDiceCheck(plan({ campaignId: "campaign-b" }), mechanics()).keptRoll;
    const otherTarget = rollDiceCheck(plan({ targetKey: "target:inn cellar door" }), mechanics()).keptRoll;
    expect(sameScope).toBe(base);
    expect(otherCampaign).not.toBe(base);
    expect(otherTarget).not.toBe(base);
  });

  it("repeating the same action on a later turn rolls fresh", () => {
    // crash-replay within a turn reproduces the committed roll, but a new attempt turns
    // later must be independent — otherwise failures are permanent for exact wordings
    expect(checkSeed(plan({ turnNumber: 3 }))).toBe(checkSeed(plan({ turnNumber: 3 })));
    expect(checkSeed(plan({ turnNumber: 4 }))).not.toBe(checkSeed(plan({ turnNumber: 3 })));
    expect(checkSeed(plan({ turnNumber: 12 }))).not.toBe(checkSeed(plan({ turnNumber: 3 })));
  });

  it("different fingerprint produces independent rolls", () => {
    const base = rollDiceCheck(plan(), mechanics());
    const others = Array.from({ length: 12 }, (_, index) => rollDiceCheck(plan({ fingerprint: `other-${index}` }), mechanics()).keptRoll);
    expect(others.some((roll) => roll !== base.keptRoll)).toBe(true);
  });

  it("advantage keeps the higher roll and disadvantage the lower", () => {
    const sequence = [0.0, 0.95]; let index = 0;
    const random = () => sequence[index++ % sequence.length];
    expect(rollDiceCheck(plan({ advantage: "advantage" }), mechanics(), random).keptRoll).toBe(20);
    index = 0;
    expect(rollDiceCheck(plan({ advantage: "disadvantage" }), mechanics(), random).keptRoll).toBe(1);
  });

  it("odds for all five tiers sum to 100", () => {
    for (const advantage of ["normal", "advantage", "disadvantage"] as const) {
      const odds = calculateDiceOdds(plan({ advantage }), mechanics());
      const total = odds.criticalSuccess + odds.success + odds.mixed + odds.failure + odds.criticalFailure;
      expect(total).toBeCloseTo(100, 5);
    }
  });

  it("exact odds for a normal roll", () => {
    // modifier +4 vs DC 14: success needs natural 13+ (8/20), mixed on 8-12 (5/20), failure 2-7 (6/20), crits override
    const odds = calculateDiceOdds(plan(), mechanics());
    expect(odds.criticalSuccess).toBeCloseTo(5);
    expect(odds.criticalFailure).toBeCloseTo(5);
    expect(odds.success).toBeCloseTo(35);
    expect(odds.mixed).toBeCloseTo(25);
    expect(odds.failure).toBeCloseTo(30);
  });
});

describe("normalizePlayerMechanics", () => {
  it("clamps starting scores and totals for hard mode", () => {
    const { mechanics: normalized, adjustments } = normalizePlayerMechanics({
      abilityScores: { str: 18, dex: 18, con: 16, int: 14, wis: 14, cha: 12 },
      skills: [
        { label: "Stealth", ability: "dex" },
        { label: "Archery", ability: "dex" },
        { label: "Lore", ability: "int" },
      ],
      traits: ["Godlike toughness"],
    }, "hard");
    for (const score of Object.values(normalized.abilityScores)) expect(score).toBeLessThanOrEqual(13);
    expect(normalized.skills.length).toBeLessThanOrEqual(2);
    expect(normalized.traits.length).toBe(0);
    expect(adjustments.length).toBeGreaterThan(0);
  });

  it("normal mode accepts a standard-array-like hero", () => {
    const { mechanics: normalized, adjustments } = normalizePlayerMechanics({
      abilityScores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
      skills: [{ label: "athletics", ability: "str" }],
      traits: ["soldier training"],
    }, "normal");
    expect(normalized.abilityScores.str).toBe(15);
    expect(adjustments).toEqual([]);
  });

  it("sandbox leaves powerful characters untouched", () => {
    const { mechanics: normalized } = normalizePlayerMechanics({
      abilityScores: { str: 20, dex: 20, con: 20, int: 20, wis: 20, cha: 20 },
    }, "sandbox");
    expect(normalized.abilityScores.str).toBe(20);
  });
});

describe("pending check validation", () => {
  it("accepts a complete pending check and rejects malformed ones", () => {
    const pending = { plan: plan(), status: "awaiting-confirmation" };
    expect(validPendingDiceCheck(pending)).toBe(true);
    expect(validPendingDiceCheck({ ...pending, status: "awaiting-narration" })).toBe(false);
    expect(validPendingDiceCheck({ plan: { ...plan(), skill: "Not Normalized!" }, status: "awaiting-confirmation" })).toBe(false);
    expect(validPendingDiceCheck({ plan: { ...plan(), campaignId: "" }, status: "awaiting-confirmation" })).toBe(false);
    expect(validPendingDiceCheck({ plan: { ...plan(), targetKey: "" }, status: "awaiting-confirmation" })).toBe(false);
  });
});

describe("fingerprint hashing", () => {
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
});
