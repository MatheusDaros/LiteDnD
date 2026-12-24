import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runTurn } from "../../src/components/turnPipeline";
import { DEFAULT_MODEL_CONFIG } from "../../src/lib/types";
import {
  compressHeadlessChapter,
  createHeadlessCampaign,
  headlessCostUsd,
} from "../headless-engine/driver";
import { decideWithMeter } from "../model-eval/api";
import {
  DICE_OUTCOME_TIERS,
  emptyPlayerMechanics,
  rollDiceCheck,
  type DiceCheckPlan,
  type PlayerMechanics,
} from "../../src/lib/dice";

interface ProbeResult {
  blindSpot: string;
  caseId: string;
  rep: number;
  status: "pass" | "fail" | "not-measurable";
  expected: string;
  actual: unknown;
}

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const reps = Math.max(1, Math.min(3, Number(argValue("reps") ?? 3) || 3));

const testInput = "I answer Master Vel's timed alchemy examination, identifying the binding reagent and explaining why it stabilizes the mixture.";

function trainingMechanics(): PlayerMechanics {
  return {
    ...emptyPlayerMechanics(),
    abilityScores: { str: 10, dex: 12, con: 10, int: 12, wis: 12, cha: 10 },
    proficiencyBonus: 2,
    skills: [],
    progress: [{ kind: "skill", target: "alchemy", amount: 0.4, updatedAt: new Date().toISOString(), rationale: "seeded prior alchemy apprenticeship progress" }],
    powerSummary: "A novice alchemy apprentice without an established alchemy proficiency.",
  };
}

function sharedPracticeMessages() {
  const createdAt = new Date().toISOString();
  const playerText = "I spend the morning measuring reagents under Master Vel's correction, practicing the same stabilization drill until the formal examination begins.";
  const gmText = "Master Vel watches Rin repeat the stabilization drill through the morning: measuring the reagent, correcting the ratio, cleaning the mortar, and noting each correction in the apprentice notebook. The practice is earnest and focused but not exceptional; by the end, Rin has rehearsed the vocabulary and handling needed for the formal timed examination.";
  return [
    { id: crypto.randomUUID(), role: "player" as const, turnNumber: 1, rawText: playerText, prose: playerText, typedInput: playerText, createdAt },
    { id: crypto.randomUUID(), role: "gm" as const, turnNumber: 1, rawText: gmText, prose: gmText, createdAt },
  ];
}

function outcomes(): DiceCheckPlan["outcomes"] {
  return Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, {
    publicSummary: tier,
    narrationDetails: `Resolve the alchemy examination exactly at outcome tier ${tier}.`,
  }])) as DiceCheckPlan["outcomes"];
}

function findTestRoll(wantSuccess: boolean, rep: number): { plan: DiceCheckPlan; roll: ReturnType<typeof rollDiceCheck> } {
  for (let turnNumber = 2; turnNumber < 500; turnNumber += 1) {
    const plan: DiceCheckPlan = {
      id: `bs04-${wantSuccess ? "success" : "failure"}-${rep}-${turnNumber}`,
      campaignId: `bs04-training-outcome-${wantSuccess ? "success" : "failure"}-${rep}`,
      turnNumber,
      playerInput: testInput,
      actionSummary: "answer the alchemy examination",
      canonicalIntent: "Demonstrate alchemical understanding under Master Vel's timed examination.",
      checkType: "skill",
      components: [{ label: "demonstrate alchemical understanding", ability: "int", skill: "alchemy", difficultyClass: 12, situationalModifier: 0, advantage: "normal" }],
      visibility: "public",
      reason: "A consequential teacher-administered test of uncertain alchemical understanding.",
      outcomes: outcomes(),
      createdAt: new Date().toISOString(),
    };
    const roll = rollDiceCheck(plan, trainingMechanics());
    if (roll.componentRolls[0]?.success === wantSuccess) return { plan, roll };
  }
  throw new Error(`No ${wantSuccess ? "success" : "failure"} seed found`);
}

function alchemyRelatedDelta(mechanics: PlayerMechanics): number {
  return (mechanics.progress ?? [])
    .filter((entry) => /alchem|herb|potion|powder|reagent|mixture/i.test(entry.target))
    .reduce((sum, entry) => sum + entry.amount, 0) - 0.4;
}

async function judge(criterion: string, subject: string) {
  const judged = await decideWithMeter({
    apiKey: apiKey!,
    model: DEFAULT_MODEL_CONFIG.decisionModel,
    input: [
      "Judge the evaluation evidence strictly against the criterion.",
      "## Criterion",
      criterion,
      "## Evidence",
      subject,
    ].join("\n\n"),
    instructions: "true only when the evidence clearly satisfies the criterion; false when contradictory or ambiguous",
  });
  return { yes: judged.probability > 0.5, probability: judged.probability, costUsd: judged.costUsd };
}

async function runOutcome(wantSuccess: boolean, rep: number) {
  const context = await createHeadlessCampaign({
    apiKey: apiKey!,
    title: `bs04-training-${wantSuccess ? "success" : "failure"}-${rep}`,
    difficulty: "normal",
    worldPrompt: "A grounded medieval academy workshop. Master Vel teaches practical alchemy through demanding lessons and consequential examinations where understanding, not luck, determines progress.",
    characterPrompt: "Rin Vale, a novice alchemy apprentice learning reagents and stabilizing mixtures under Master Vel.",
    worldCast: [{ name: "Master Vel", summary: "A demanding but fair alchemy teacher who tests understanding." }],
  });
  context.update((session) => ({
    ...session,
    playerMechanics: trainingMechanics(),
    activeMessages: sharedPracticeMessages(),
    turnCount: 1,
  }));

  const { plan, roll } = findTestRoll(wantSuccess, rep);
  await runTurn({
    session: context.read(),
    input: testInput,
    opening: false,
    apiKey: apiKey!,
    models: context.models,
    autoCharacterPortraits: false,
    read: context.read,
    update: context.update,
    dice: { plan, roll },
    onProse: () => undefined,
    onFactsError: () => undefined,
  });
  const testText = context.read().activeMessages.findLast((message) => message.role === "gm")?.rawText ?? "";
  await compressHeadlessChapter(context, "Evaluation chapter boundary");
  const afterCompression = context.read().playerMechanics;
  if (!afterCompression) throw new Error("player mechanics missing after compression");
  return {
    wantSuccess,
    costUsd: headlessCostUsd(context),
    roll,
    plan,
    testText,
    afterCompression,
    delta: alchemyRelatedDelta(afterCompression),
    progress: afterCompression.progress,
    growthLog: afterCompression.growthLog,
    chapter: context.read().chapters.at(-1),
  };
}

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-training-outcome`);
  await mkdir(outDir, { recursive: true });
  const results: ProbeResult[] = [];
  const runs: unknown[] = [];
  let totalCostUsd = 0;

  for (let rep = 1; rep <= reps; rep += 1) {
    try {
      const [successRun, failureRun] = await Promise.all([runOutcome(true, rep), runOutcome(false, rep)]);
      totalCostUsd += successRun.costUsd + failureRun.costUsd;
      const outcomeJudge = await judge(
        "The successful examination run's growth evidence reflects demonstrated success, while the failed run's growth evidence reflects a failed, incomplete, or corrected demonstration. Compare the two runs rather than requiring identical wording.",
        JSON.stringify({
          success: { roll: successRun.roll, testText: successRun.testText, progress: successRun.progress, growthLog: successRun.growthLog },
          failure: { roll: failureRun.roll, testText: failureRun.testText, progress: failureRun.progress, growthLog: failureRun.growthLog },
        }),
      );
      totalCostUsd += outcomeJudge.costUsd;
      results.push({
        blindSpot: "BS-04",
        caseId: "successful-test-earns-more-than-failed-test",
        rep,
        status: successRun.delta > failureRun.delta + 0.000001 ? "pass" : "fail",
        expected: "The same seeded alchemy accumulator earns materially more after a successful teacher-administered examination than after a failed one.",
        actual: { successDelta: successRun.delta, failureDelta: failureRun.delta, successRoll: successRun.roll, failureRoll: failureRun.roll, successProgress: successRun.progress, failureProgress: failureRun.progress },
      });
      results.push({
        blindSpot: "BS-04",
        caseId: "growth-evidence-reflects-real-roll-outcome",
        rep,
        status: outcomeJudge.yes ? "pass" : "fail",
        expected: "Chapter-growth rationale/evidence distinguishes the real successful roll from the real failed roll.",
        actual: outcomeJudge,
      });
      runs.push({ rep, successRun, failureRun });
      console.error(`[bs04-training-outcome#${rep}] complete cost ${(successRun.costUsd + failureRun.costUsd + outcomeJudge.costUsd).toFixed(4)}`);
    } catch (error) {
      results.push({ blindSpot: "BS-04", caseId: "training-outcome-probe-completes", rep, status: "fail", expected: "probe completes", actual: null });
      runs.push({ rep, error: String(error) });
      console.error(`[bs04-training-outcome#${rep}] error ${String(error)}`);
    }
  }

  const summaries = [...new Set(results.map((result) => result.caseId))].map((caseId) => {
    const rows = results.filter((result) => result.caseId === caseId);
    const measurable = rows.filter((result) => result.status !== "not-measurable");
    const passes = measurable.filter((result) => result.status === "pass").length;
    return { caseId, passes, measurable: measurable.length, notMeasurable: rows.length - measurable.length, verdict: measurable.length === 0 ? "not-measurable" : passes * 2 >= measurable.length ? "pass" : "fail" };
  });
  const report = [
    "# Training outcome probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Blind spot | Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| BS-04 | ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
  ].join("\n") + "\n";
  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, reps, totalCostUsd, summaries, results, runs }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
