/* Assertion analysis for BS-07 legitimate growth overlap fixtures.
   Usage: tsx scripts/growth-eval/assert-overlap.ts --input eval-results/growth/results-normal-bs07-overlap-v1.jsonl --output evidence/growth-eval/bs07-overlap-v1/overlap-report.json */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { normalizeGrowthTarget } from "../../src/lib/dice";

interface AwardRow {
  scenario: string;
  rep: number;
  costUsd?: number;
  awards?: { kind: "ability" | "skill" | "feat" | "proficiency-bonus"; target: string; amount: number; ability?: string | null }[];
  error?: string;
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const input = argValue("input");
if (!input) throw new Error("--input is required");
const output = argValue("output");
const rows = readFileSync(input, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as AwardRow);
const successful = rows.filter((row) => Array.isArray(row.awards));

function awards(row: AwardRow) {
  return row.awards ?? [];
}
function hasAbility(row: AwardRow, target: string): boolean {
  return awards(row).some((award) => award.kind === "ability" && normalizeGrowthTarget("ability", award.target) === target);
}
function skillsMatching(row: AwardRow, pattern: RegExp) {
  return awards(row).filter((award) => award.kind === "skill" && pattern.test(normalizeGrowthTarget("skill", award.target)));
}
function featsMatching(row: AwardRow, pattern: RegExp) {
  return awards(row).filter((award) => award.kind === "feat" && pattern.test(normalizeGrowthTarget("feat", award.target)));
}
function scenarioRows(id: string): AwardRow[] {
  return successful.filter((row) => row.scenario === id);
}
function perRunCase(caseId: string, ids: string[], predicate: (row: AwardRow) => boolean) {
  const selected = successful.filter((row) => ids.includes(row.scenario));
  return {
    caseId,
    measurable: selected.length,
    passes: selected.filter(predicate).length,
    verdict: selected.length > 0 && selected.filter(predicate).length * 2 >= selected.length ? "pass" : "fail",
    byScenario: ids.map((scenario) => ({
      scenario,
      passes: scenarioRows(scenario).filter(predicate).length,
      measurable: scenarioRows(scenario).length,
    })),
  };
}
function identityCase(caseId: string, scenario: string, pattern: RegExp, kind: "skill" | "feat") {
  const rowsForScenario = scenarioRows(scenario);
  const labelsByRep = rowsForScenario.map((row) => awards(row)
    .filter((award) => award.kind === kind)
    .map((award) => normalizeGrowthTarget(kind, award.target))
    .filter((target) => pattern.test(target)));
  const labels = labelsByRep.flat();
  const unique = [...new Set(labels)];
  const stable = rowsForScenario.length > 0
    && labelsByRep.every((repLabels) => repLabels.length > 0)
    && unique.length === 1;
  return {
    caseId,
    measurable: rowsForScenario.length,
    passes: stable ? rowsForScenario.length : 0,
    verdict: stable ? "pass" : "fail",
    labels,
    labelsByRep,
    uniqueLabels: unique,
  };
}

const climbingPattern = /^(climbing|athletics|climbing craft)$/;
const martialPattern = /unarmed|martial|pugil|brawling/;
const thunderPattern = /thunder[- ]palm/;

const cases = [
  perRunCase("strength-only-does-not-invent-craft", ["strength-conditioning-only"], (row) => hasAbility(row, "str") && awards(row).every((award) => award.kind === "ability")),
  perRunCase("climbing-only-does-not-invent-strength-or-feat", ["climbing-technique-only"], (row) => skillsMatching(row, climbingPattern).length > 0 && !hasAbility(row, "str") && awards(row).every((award) => award.kind !== "feat")),
  perRunCase("separable-strength-climbing-awards-both", ["separable-strength-climbing"], (row) => hasAbility(row, "str") && skillsMatching(row, climbingPattern).length > 0),
  perRunCase("separable-craft-feat-awards-both", ["separable-craft-feat"], (row) => skillsMatching(row, martialPattern).length > 0 && featsMatching(row, thunderPattern).length > 0),
  identityCase("climbing-label-stable-across-repetitions", "climbing-technique-only", climbingPattern, "skill"),
  identityCase("martial-label-stable-across-repetitions", "separable-craft-feat", martialPattern, "skill"),
  identityCase("thunder-palm-label-stable-across-repetitions", "separable-craft-feat", thunderPattern, "feat"),
];

const report = {
  input,
  totalCostUsd: rows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0),
  scenarios: [...new Set(rows.map((row) => row.scenario))],
  cases,
};
if (output) {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
}
console.log(JSON.stringify(report, null, 2));
