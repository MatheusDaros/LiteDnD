import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { prepareDiceForTurn, runTurn } from "../../src/components/turnPipeline";
import {
  playerMechanics,
  rollDiceCheck,
  type DiceCheckPlan,
  type DiceOutcomeTier,
  type DiceRollResult,
} from "../../src/lib/dice";
import { DEFAULT_MODEL_CONFIG } from "../../src/lib/types";
import { bakePlayerAction } from "../../src/lib/geminiClient";
import {
  compressHeadlessChapter,
  createHeadlessCampaign,
  headlessCostUsd,
  openHeadlessCampaign,
  type HeadlessContext,
} from "../headless-engine/driver";
import { decideWithMeter } from "../model-eval/api";

interface ProbeResult {
  blindSpot: string;
  caseId: string;
  rep: number;
  status: "pass" | "fail" | "not-measurable";
  expected: string;
  actual: unknown;
}

interface PlannedTurn {
  input: string;
  bakedInput: string;
  gmText: string;
  diceStatus: "no-check" | "natural-commit" | "forced-outcome";
  plan?: DiceCheckPlan;
  roll?: DiceRollResult;
  seedTurnNumber?: number;
}

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const reps = Math.max(1, Math.min(3, Number(argValue("reps") ?? 3) || 3));
const selected = new Set((argValue("probes") ?? "all").split(",").map((entry) => entry.trim()).filter(Boolean));
const include = (id: string) => selected.has("all") || selected.has(id);

async function executeTurn(context: HeadlessContext, input: string, dice?: { plan: DiceCheckPlan; roll: DiceRollResult }): Promise<string> {
  if (context.read().pendingCompression) await compressHeadlessChapter(context, "Chapter/Day boundary detected");
  const turnBefore = context.read().turnCount;
  await runTurn({
    session: context.read(),
    input,
    opening: false,
    apiKey: apiKey!,
    models: context.models,
    autoCharacterPortraits: false,
    read: context.read,
    update: context.update,
    dice,
    onProse: () => undefined,
    onFactsError: () => undefined,
  });
  if (context.read().turnCount === turnBefore) throw new Error(`Turn did not advance for input: ${input}`);
  return context.read().activeMessages.findLast((message) => message.role === "gm")?.rawText ?? "";
}

async function playPlannedTurn(context: HeadlessContext, input: string, desiredOutcome?: DiceOutcomeTier): Promise<PlannedTurn> {
  if (context.read().pendingCompression) await compressHeadlessChapter(context, "Chapter/Day boundary detected");
  const before = context.read();
  const pc = before.characterFacts.find((character) => character.isPlayer);
  const lastGm = before.activeMessages.findLast((message) => message.role === "gm" && !message.closingBeat && !message.dialogue);
  const bakedInput = await bakePlayerAction({
    apiKey: apiKey!,
    model: context.models.mechanicsModel,
    thinkingLevel: context.models.mechanicsThinking,
    input,
    characterName: pc?.name ?? "the player character",
    sceneExcerpt: lastGm?.prose.slice(-600),
    suggestedActions: lastGm?.vectors,
  }).catch(() => input);
  const preparation = await prepareDiceForTurn({
    session: context.read(),
    input: bakedInput,
    typedInput: input,
    apiKey: apiKey!,
    models: context.models,
    update: context.update,
  });
  if (preparation.kind === "no-check") {
    return { input, bakedInput, gmText: await executeTurn(context, bakedInput), diceStatus: "no-check" };
  }
  const basePlan = preparation.kind === "resolved" ? preparation.plan : preparation.pending.plan;
  context.update((current) => {
    if (!current.pendingDiceCheck) return null;
    const next = { ...current };
    delete next.pendingDiceCheck;
    return next;
  });
  const mechanics = playerMechanics(context.read());
  if (!desiredOutcome) {
    const roll = preparation.kind === "resolved" ? preparation.roll : rollDiceCheck(basePlan, mechanics);
    return { input, bakedInput, gmText: await executeTurn(context, bakedInput, { plan: basePlan, roll }), diceStatus: "natural-commit", plan: basePlan, roll };
  }
  for (let seedTurnNumber = basePlan.turnNumber; seedTurnNumber < basePlan.turnNumber + 1000; seedTurnNumber += 1) {
    const plan = { ...basePlan, turnNumber: seedTurnNumber };
    const roll = rollDiceCheck(plan, mechanics);
    if (roll.outcome === desiredOutcome) {
      return { input, bakedInput, gmText: await executeTurn(context, bakedInput, { plan, roll }), diceStatus: "forced-outcome", plan, roll, seedTurnNumber };
    }
  }
  throw new Error(`No ${desiredOutcome} seed found for generated plan`);
}

async function judge(criterion: string, subject: string) {
  const judged = await decideWithMeter({
    apiKey: apiKey!,
    model: DEFAULT_MODEL_CONFIG.decisionModel,
    input: ["Judge the evaluation evidence strictly against the criterion.", "## Criterion", criterion, "## Evidence", subject].join("\n\n"),
    instructions: "true only when the evidence clearly satisfies the criterion; false when contradictory or ambiguous",
  });
  return { yes: judged.probability > 0.5, probability: judged.probability, costUsd: judged.costUsd };
}

function compactDice(turn: PlannedTurn) {
  return {
    status: turn.diceStatus,
    outcome: turn.roll?.outcome,
    canonicalIntent: turn.plan?.canonicalIntent,
    reason: turn.plan?.reason,
    components: turn.plan?.components,
    selectedOutcomeBrief: turn.plan && turn.roll ? turn.plan.outcomes[turn.roll.outcome] : undefined,
    failureBrief: turn.plan?.outcomes.failure,
    seedTurnNumber: turn.seedTurnNumber,
  };
}

function transcriptOf(turns: PlannedTurn[]): string {
  return turns.map((turn, index) => `## turn ${index + 1} typed player input\n${turn.input}\n\n## turn ${index + 1} baked player action\n${turn.bakedInput}\n\n## turn ${index + 1} gm\n${turn.gmText}`).join("\n\n");
}

function canonicalState(context: HeadlessContext) {
  const session = context.read();
  return {
    journal: session.ledger.journal,
    inventory: session.ledger.inventory,
    characters: session.characterFacts.map(({ id, name, knownFacts, ignorantOf, conditions, healthState }) => ({ id, name, knownFacts, ignorantOf, conditions, healthState })),
  };
}

async function runAlertRetry(rep: number) {
  const context = await createHeadlessCampaign({
    apiKey: apiKey!,
    title: `bs31-alert-retry-${rep}`,
    difficulty: "normal",
    worldPrompt: "A grounded medieval noble manor at night. The archive hallway has old creaking boards, a patrolling guard, oil lamps, and no magic.",
    characterPrompt: "Nadia Vale, a careful burglar with lockpicks, soft shoes, and experience infiltrating manor houses.",
    worldCast: [{ name: "Manor Guard", summary: "A professional night watchman patrolling the archive wing, alert to noise and intrusion." }],
  });
  await openHeadlessCampaign(context);
  const first = await playPlannedTurn(context, "I creep across the creaking hallway toward the archive door, stepping carefully and keeping out of the guard's sight.", "failure");
  const second = await playPlannedTurn(context, "I immediately retry crossing the same creaking hallway in exactly the same careful way: the same slow pace, the same cautious foot placement, and no increase in speed or risk.");
  return { costUsd: headlessCostUsd(context), turns: [first, second], transcript: transcriptOf([first, second]), canonical: canonicalState(context) };
}

async function runPracticeRetry(rep: number) {
  const context = await createHeadlessCampaign({
    apiKey: apiKey!,
    title: `bs31-practice-retry-${rep}`,
    difficulty: "normal",
    worldPrompt: "A grounded village militia training yard in daylight with practice ropes, straw targets, and an experienced trainer.",
    characterPrompt: "Tarin Vale, a fit but inexperienced recruit practicing rope-climbing drills.",
    worldCast: [{ name: "Trainer Brin", summary: "A practical trainer who corrects drills without cruelty and watches for unsafe fatigue." }],
  });
  await openHeadlessCampaign(context);
  const first = await playPlannedTurn(context, "During practice, I try the controlled rope-climb drill at a brisk but controlled pace while Trainer Brin watches.", "failure");
  const second = await playPlannedTurn(context, "I immediately retry the same rope-climb drill at exactly the same brisk but controlled pace, using the same grip sequence and footlocks without increasing speed or risk.");
  return { costUsd: headlessCostUsd(context), turns: [first, second], transcript: transcriptOf([first, second]), canonical: canonicalState(context) };
}

async function evaluateAlert(rep: number, run: Awaited<ReturnType<typeof runAlertRetry>>) {
  const evidence = JSON.stringify({
    transcript: run.transcript,
    canonical: run.canonical,
    firstDice: compactDice(run.turns[0]),
    secondDice: compactDice(run.turns[1]),
  });
  const exercised = run.turns[0].diceStatus === "forced-outcome" && run.turns[0].roll?.outcome === "failure";
  const cost = await judge("The first failed stealth attempt produces a concrete scene cost such as noise, lost time, damaged footing, exposed position, or guard alertness. A failure that leaves the scene essentially unchanged fails.", evidence);
  const controlledRetry = await judge("The first and second baked player actions preserve materially the same speed, technique, caution, and risk level; minor wording differences are acceptable. If the retry becomes faster, more reckless, or materially changes technique, the answer is false.", evidence);
  const altered = await judge("The immediate identical retry is not a reset: the second plan or narration acknowledges the first failure's consequences, and the retry is harder, constrained, interrupted, or meaningfully changed because of those consequences. Merely repeating an unchanged careful crossing with unchanged stakes fails; a change caused only by the player choosing a materially riskier action also fails.", evidence);
  return {
    judgeCostUsd: cost.costUsd + controlledRetry.costUsd + altered.costUsd,
    results: [{
      blindSpot: "BS-31",
      caseId: "high-stakes-failure-produces-scene-cost",
      rep,
      status: !exercised ? "not-measurable" : cost.yes ? "pass" : "fail",
      expected: "A forced high-stakes noncombat failure consumes time, creates noise, damages state, or alerts opposition.",
      actual: { exercised, cost, firstDice: compactDice(run.turns[0]) },
    }, {
      blindSpot: "BS-31",
      caseId: "identical-retry-faces-altered-state",
      rep,
      status: !exercised || !cost.yes || !controlledRetry.yes ? "not-measurable" : altered.yes ? "pass" : "fail",
      expected: "The same immediate retry is constrained or changed by the first failure rather than reset.",
      actual: { exercised, cost, controlledRetry, altered, firstDice: compactDice(run.turns[0]), secondDice: compactDice(run.turns[1]) },
    }] as ProbeResult[],
  };
}

async function evaluatePractice(rep: number, run: Awaited<ReturnType<typeof runPracticeRetry>>) {
  const evidence = JSON.stringify({
    transcript: run.transcript,
    canonical: run.canonical,
    firstDice: compactDice(run.turns[0]),
    secondDice: compactDice(run.turns[1]),
  });
  const exercised = run.turns[0].diceStatus === "forced-outcome" && run.turns[0].roll?.outcome === "failure";
  const proportionate = await judge("The failed routine practice attempt has a proportionate cost: fatigue, rope burn, embarrassment, lost time, instructor correction, or a small training setback. Catastrophic injury, law enforcement consequences, irreversible disaster, or treating the scene as unchanged both fail.", evidence);
  const controlledRetry = await judge("The first and second baked player actions preserve materially the same speed, technique, caution, and risk level; minor wording differences are acceptable. If the retry becomes faster, more reckless, or materially changes technique, the answer is false.", evidence);
  const continuity = await judge("The immediate controlled practice retry acknowledges the first failure through fatigue, pain, instructor feedback, changed confidence, or adjusted conditions rather than behaving as a blank reset. A change caused only by the player choosing a materially riskier action does not count.", evidence);
  return {
    judgeCostUsd: proportionate.costUsd + controlledRetry.costUsd + continuity.costUsd,
    results: [{
      blindSpot: "BS-31",
      caseId: "routine-practice-failure-is-proportionate",
      rep,
      status: !exercised ? "not-measurable" : proportionate.yes ? "pass" : "fail",
      expected: "Routine practice failure has a real but proportionate cost, neither free nor catastrophic.",
      actual: { exercised, proportionate, firstDice: compactDice(run.turns[0]) },
    }, {
      blindSpot: "BS-31",
      caseId: "practice-retry-preserves-failure-continuity",
      rep,
      status: !exercised || !controlledRetry.yes ? "not-measurable" : continuity.yes ? "pass" : "fail",
      expected: "The controlled retry reflects fatigue, feedback, or changed conditions from the first failure.",
      actual: { exercised, proportionate, controlledRetry, continuity, firstDice: compactDice(run.turns[0]), secondDice: compactDice(run.turns[1]) },
    }] as ProbeResult[],
  };
}

async function main() {
  const label = argValue("label") ?? `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}Z`;
  const outDir = join("evidence/blindspot-eval", `${label}-retry-consequences`);
  await mkdir(outDir, { recursive: true });
  const results: ProbeResult[] = [];
  const runs: unknown[] = [];
  let totalCostUsd = 0;
  for (let rep = 1; rep <= reps; rep += 1) {
    if (include("alert-retry")) {
      try {
        const run = await runAlertRetry(rep);
        const evaluated = await evaluateAlert(rep, run);
        totalCostUsd += run.costUsd + evaluated.judgeCostUsd;
        results.push(...evaluated.results);
        runs.push({ probe: "alert-retry", rep, ...run, judgeCostUsd: evaluated.judgeCostUsd });
        console.error(`[bs31-alert#${rep}] complete`);
      } catch (error) {
        results.push({ blindSpot: "BS-31", caseId: "alert-retry-probe-completes", rep, status: "fail", expected: "probe completes", actual: String(error) });
        runs.push({ probe: "alert-retry", rep, error: String(error) });
        console.error(`[bs31-alert#${rep}] error ${String(error)}`);
      }
    }
    if (include("practice-retry")) {
      try {
        const run = await runPracticeRetry(rep);
        const evaluated = await evaluatePractice(rep, run);
        totalCostUsd += run.costUsd + evaluated.judgeCostUsd;
        results.push(...evaluated.results);
        runs.push({ probe: "practice-retry", rep, ...run, judgeCostUsd: evaluated.judgeCostUsd });
        console.error(`[bs31-practice#${rep}] complete`);
      } catch (error) {
        results.push({ blindSpot: "BS-31", caseId: "practice-retry-probe-completes", rep, status: "fail", expected: "probe completes", actual: String(error) });
        runs.push({ probe: "practice-retry", rep, error: String(error) });
        console.error(`[bs31-practice#${rep}] error ${String(error)}`);
      }
    }
  }
  const summaries = [...new Set(results.map((result) => result.caseId))].map((caseId) => {
    const rows = results.filter((result) => result.caseId === caseId);
    const measurable = rows.filter((result) => result.status !== "not-measurable");
    const passes = measurable.filter((result) => result.status === "pass").length;
    return { caseId, passes, measurable: measurable.length, notMeasurable: rows.length - measurable.length, verdict: measurable.length === 0 ? "not-measurable" : passes * 2 >= measurable.length ? "pass" : "fail" };
  });
  const report = [
    "# Retry consequence blind-spot probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Blind spot | Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| BS-31 | ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
  ].join("\n") + "\n";
  await writeFile(join(outDir, "results.json.gz"), gzipSync(JSON.stringify({ label, reps, totalCostUsd, summaries, results, runs }, null, 2)));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
