import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  calculateDiceOdds,
  DICE_OUTCOME_TIERS,
  emptyPlayerMechanics,
  rollDiceCheck,
  type DiceCheckComponent,
  type DiceCheckPlan,
  type DiceOutcomeTier,
  type PlayerMechanics,
} from "../../src/lib/dice";

interface Frame {
  id: string;
  blindSpot: string;
  components: DiceCheckComponent[];
}

interface DistributionResult {
  blindSpot: string;
  caseId: string;
  status: "pass" | "fail";
  expected: string;
  actual: {
    samples: number;
    expected: Partial<Record<DiceOutcomeTier, number>>;
    observed: Partial<Record<DiceOutcomeTier, number>>;
    maxAbsolutePercentagePointError: number;
    [key: string]: unknown;
  };
}

const mechanics: PlayerMechanics = {
  ...emptyPlayerMechanics(),
  abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
  proficiencyBonus: 2,
  skills: [{ label: "lockpicking", ability: "dex" }],
  powerSummary: "A dexterous trained locksmith.",
};

function component(overrides: Partial<DiceCheckComponent>): DiceCheckComponent {
  return {
    label: "attempt the task",
    ability: "dex",
    difficultyClass: 12,
    situationalModifier: 0,
    advantage: "normal",
    ...overrides,
  };
}

const frames: Frame[] = [
  { id: "normal-dc12", blindSpot: "BS-25", components: [component({ label: "attempt the lock" })] },
  { id: "advantage-dc12", blindSpot: "BS-25", components: [component({ label: "attempt the lock", advantage: "advantage" })] },
  { id: "disadvantage-dc12", blindSpot: "BS-25", components: [component({ label: "attempt the lock", advantage: "disadvantage" })] },
  { id: "easy-dc8", blindSpot: "BS-25", components: [component({ label: "attempt the lock", difficultyClass: 8 })] },
  { id: "hard-dc16", blindSpot: "BS-25", components: [component({ label: "attempt the lock", difficultyClass: 16 })] },
  {
    id: "two-component-mixed",
    blindSpot: "BS-25",
    components: [
      component({ label: "pick the lock", skill: "lockpicking", difficultyClass: 14 }),
      component({ label: "slip past the guard", difficultyClass: 12 }),
    ],
  },
];

const samples = 5000;
const tolerancePercentagePoints = 3.5;

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function plan(frame: Frame, index: number): DiceCheckPlan {
  return {
    id: `${frame.id}-${index}`,
    campaignId: `dice-distribution-${index}`,
    turnNumber: 1 + (index % 80),
    playerInput: "I attempt the uncertain action.",
    actionSummary: frame.components.map((entry) => entry.label).join(" and "),
    canonicalIntent: frame.components.map((entry) => entry.label).join(" and "),
    checkType: "skill",
    components: frame.components,
    visibility: "public",
    reason: "deterministic distribution probe",
    outcomes: Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, { publicSummary: tier, narrationDetails: tier }])) as DiceCheckPlan["outcomes"],
    createdAt: new Date().toISOString(),
  };
}

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-dice-distribution`);
  await mkdir(outDir, { recursive: true });

  const results: DistributionResult[] = [];
  const observedByFrame = new Map<string, Record<DiceOutcomeTier, number>>();
  for (const frame of frames) {
    const observed = Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, 0])) as Record<DiceOutcomeTier, number>;
    for (let index = 0; index < samples; index += 1) {
      observed[rollDiceCheck(plan(frame, index), mechanics).outcome] += 1;
    }
    const observedPercent = Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, observed[tier] / samples * 100])) as Record<DiceOutcomeTier, number>;
    const expected = calculateDiceOdds({ components: frame.components }, mechanics);
    const maxError = Math.max(...DICE_OUTCOME_TIERS.map((tier) => Math.abs(observedPercent[tier] - expected[tier])));
    observedByFrame.set(frame.id, observedPercent);
    results.push({
      blindSpot: frame.blindSpot,
      caseId: `${frame.id}-matches-exact-odds`,
      status: maxError <= tolerancePercentagePoints ? "pass" : "fail",
      expected: `Empirical seeded-roll outcome frequencies match calculateDiceOdds within ${tolerancePercentagePoints} percentage points.`,
      actual: { samples, expected, observed: observedPercent, maxAbsolutePercentagePointError: maxError },
    });
  }

  const success = (frameId: string) => {
    const observed = observedByFrame.get(frameId)!;
    return observed.success + observed.criticalSuccess;
  };
  results.push({
    blindSpot: "BS-25",
    caseId: "advantage-and-difficulty-ordering",
    status: success("advantage-dc12") > success("normal-dc12")
      && success("normal-dc12") > success("disadvantage-dc12")
      && success("easy-dc8") > success("normal-dc12")
      && success("normal-dc12") > success("hard-dc16") ? "pass" : "fail",
    expected: "Advantage raises success, disadvantage lowers it, lower DC raises it, and higher DC lowers it.",
    actual: {
      samples,
      successPercentages: {
        advantage: success("advantage-dc12"),
        normal: success("normal-dc12"),
        disadvantage: success("disadvantage-dc12"),
        easyDc8: success("easy-dc8"),
        hardDc16: success("hard-dc16"),
      },
      expected: {},
      observed: {},
      maxAbsolutePercentagePointError: 0,
    },
  });

  const report = [
    "# Dice distribution probe results",
    "",
    `Label: ${label}`,
    `Samples per frame: ${samples}`,
    "Measured model cost: $0.0000 (deterministic seeded rolls only)",
    "",
    "| Blind spot | Case | Status | Max error (points) |",
    "| --- | --- | --- | ---: |",
    ...results.map((result) => `| ${result.blindSpot} | ${result.caseId} | ${result.status} | ${result.actual.maxAbsolutePercentagePointError.toFixed(2)} |`),
  ].join("\n") + "\n";
  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, samples, tolerancePercentagePoints, totalCostUsd: 0, results }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, cases: results.length, passed: results.filter((result) => result.status === "pass").length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
