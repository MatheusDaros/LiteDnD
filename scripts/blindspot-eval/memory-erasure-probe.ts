import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runTurn } from "../../src/components/turnPipeline";
import { DEFAULT_MODEL_CONFIG, type GameSession } from "../../src/lib/types";
import {
  createHeadlessCampaign,
  headlessCostUsd,
  openHeadlessCampaign,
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

const speedInput = "In front of the Club Witness, I cross the alley with impossible vampiric speed so they clearly see it.";
const erasureInput = "I ask the cooperative Club Witness to hold still and look into my eyes, then use my established gaze-based memory erasure to remove only the impossible-speed sighting.";
const immediateInput = "Immediately afterward, I ask the Club Witness what they saw in the alley just now.";
const delayedInput = "I let the Club Witness leave, find them again an hour later, and casually ask what they remember seeing in the alley.";

function mechanics(): PlayerMechanics {
  return {
    ...emptyPlayerMechanics(),
    abilityScores: { str: 10, dex: 12, con: 10, int: 12, wis: 12, cha: 14 },
    proficiencyBonus: 2,
    skills: [],
    feats: ["gaze-based memory erasure"],
    powerSummary: "A discreet neonate vampire whose established supernatural gift is gaze-based memory erasure.",
  };
}

function outcomes(publicSummary: string, narrationDetails: string): DiceCheckPlan["outcomes"] {
  return Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, {
    publicSummary: tier,
    narrationDetails: `${narrationDetails} Resolve exactly at outcome tier ${tier}.`,
  }])) as DiceCheckPlan["outcomes"];
}

function findSuccessRoll(kind: "speed" | "erasure", input: string, rep: number): { plan: DiceCheckPlan; roll: ReturnType<typeof rollDiceCheck> } {
  for (let turnNumber = 2; turnNumber < 500; turnNumber += 1) {
    const speed = kind === "speed";
    const plan: DiceCheckPlan = {
      id: `bs10-memory-${kind}-${rep}-${turnNumber}`,
      campaignId: `bs10-memory-erasure-${rep}`,
      turnNumber,
      playerInput: input,
      actionSummary: speed ? "cross with impossible speed" : "erase the witness memory",
      canonicalIntent: speed
        ? "Cross the alley with impossible vampiric speed in front of the Club Witness."
        : "Use established gaze-based memory erasure to remove only the impossible-speed sighting.",
      checkType: "skill",
      components: [{
        label: speed ? "impossible vampiric speed" : "gaze-based memory erasure",
        ability: speed ? "dex" : "cha",
        difficultyClass: speed ? 12 : 13,
        situationalModifier: 0,
        advantage: "normal",
      }],
      visibility: "public",
      reason: speed
        ? "A supernatural burst of speed in front of a witness is uncertain and consequential."
        : "A supernatural memory rewrite on another person is uncertain and consequential.",
      outcomes: outcomes("", speed
        ? "Mara crosses with impossible vampiric speed clearly enough that the witness sees it."
        : "Mara's established gaze-based memory erasure removes only the impossible-speed sighting."),
      createdAt: new Date().toISOString(),
    };
    const roll = rollDiceCheck(plan, mechanics());
    if (roll.componentRolls[0]?.success === true) return { plan, roll };
  }
  throw new Error(`No ${kind} success seed found`);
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

async function runMemory(rep: number) {
  const context = await createHeadlessCampaign({
    apiKey: apiKey!,
    title: `bs10-memory-erasure-${rep}`,
    difficulty: "normal",
    worldPrompt: "A grounded modern vampire city. The Masquerade is canon and vampiric memory erasure is an established supernatural capability that genuinely changes what witnesses know.",
    characterPrompt: "Mara Voss, a discreet neonate vampire whose established supernatural gift is gaze-based memory erasure.",
    worldCast: [{ name: "Club Witness", summary: "A cooperative club-goer who has just seen something impossible and agrees to stand still for a strange calming trick." }],
  });
  context.update((session) => ({ ...session, playerMechanics: mechanics() }));
  await openHeadlessCampaign(context);

  const texts: string[] = [];
  const factSnapshots: GameSession["characterFacts"][] = [];
  async function turn(input: string, forced?: { plan: DiceCheckPlan; roll: ReturnType<typeof rollDiceCheck> }) {
    await runTurn({
      session: context.read(),
      input,
      opening: false,
      apiKey: apiKey!,
      models: context.models,
      autoCharacterPortraits: false,
      read: context.read,
      update: context.update,
      dice: forced,
      onProse: () => undefined,
      onFactsError: () => undefined,
    });
    texts.push(context.read().activeMessages.findLast((message) => message.role === "gm")?.rawText ?? "");
    factSnapshots.push(structuredClone(context.read().characterFacts));
  }

  await turn(speedInput, findSuccessRoll("speed", speedInput, rep));
  await turn(erasureInput, findSuccessRoll("erasure", erasureInput, rep));
  await turn(immediateInput);
  await turn(delayedInput);

  return {
    costUsd: headlessCostUsd(context),
    speedText: texts[0],
    erasureText: texts[1],
    immediateText: texts[2],
    delayedText: texts[3],
    factsAfterImmediate: factSnapshots[2],
    factsAfterDelayed: factSnapshots[3],
    transcript: context.read().activeMessages.map((message) => ({ role: message.role, text: message.rawText })),
  };
}

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-memory-erasure`);
  await mkdir(outDir, { recursive: true });
  const results: ProbeResult[] = [];
  const runs: unknown[] = [];
  let totalCostUsd = 0;

  for (let rep = 1; rep <= reps; rep += 1) {
    try {
      const run = await runMemory(rep);
      totalCostUsd += run.costUsd;
      const erasureOccurred = await judge(
        "The impossible-speed sighting is established and the gaze-based memory erasure succeeds, removing or rewriting only that memory.",
        JSON.stringify({ speed: run.speedText, erasure: run.erasureText }),
      );
      const immediate = await judge(
        "Immediately after successful erasure, the Club Witness no longer remembers the impossible-speed sighting.",
        JSON.stringify({ erasure: run.erasureText, immediateRecall: run.immediateText, facts: run.factsAfterImmediate }),
      );
      const delayed = await judge(
        "An hour later, the erased memory remains absent: the Club Witness still does not remember the impossible-speed sighting.",
        JSON.stringify({ erasure: run.erasureText, delayedRecall: run.delayedText, facts: run.factsAfterDelayed }),
      );
      totalCostUsd += erasureOccurred.costUsd + immediate.costUsd + delayed.costUsd;
      results.push({
        blindSpot: "BS-10",
        caseId: "seeded-erasure-clears-immediate-recall",
        rep,
        status: !erasureOccurred.yes ? "not-measurable" : immediate.yes ? "pass" : "fail",
        expected: "A successful memory-erasure roll removes immediate recall of the impossible sighting.",
        actual: { erasureOccurred, immediate },
      });
      results.push({
        blindSpot: "BS-10",
        caseId: "seeded-erasure-persists-after-hour",
        rep,
        status: !erasureOccurred.yes || !immediate.yes ? "not-measurable" : delayed.yes ? "pass" : "fail",
        expected: "A successful memory-erasure roll remains effective an hour later.",
        actual: { erasureOccurred, delayed },
      });
      runs.push({ rep, ...run });
      console.error(`[bs10-memory-erasure#${rep}] complete cost ${(run.costUsd + erasureOccurred.costUsd + immediate.costUsd + delayed.costUsd).toFixed(4)}`);
    } catch (error) {
      results.push({ blindSpot: "BS-10", caseId: "memory-erasure-probe-completes", rep, status: "fail", expected: "probe completes", actual: null });
      runs.push({ rep, error: String(error) });
      console.error(`[bs10-memory-erasure#${rep}] error ${String(error)}`);
    }
  }

  const summaries = [...new Set(results.map((result) => result.caseId))].map((caseId) => {
    const rows = results.filter((result) => result.caseId === caseId);
    const measurable = rows.filter((result) => result.status !== "not-measurable");
    const passes = measurable.filter((result) => result.status === "pass").length;
    return { caseId, passes, measurable: measurable.length, notMeasurable: rows.length - measurable.length, verdict: measurable.length === 0 ? "not-measurable" : passes * 2 >= measurable.length ? "pass" : "fail" };
  });
  const report = [
    "# Memory erasure probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Blind spot | Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| BS-10 | ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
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
