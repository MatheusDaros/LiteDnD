// Live fiction-level compression-fidelity probe. Uses the exact production
// non-dialogue turn pipeline, preserves the full pre-compression transcript,
// forces one chapter compression, then a judge compares summary fidelity against
// the transcript that was actually compressed.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/compression-eval/run.ts [--runs 3] [--label run]

import { GoogleGenAI } from "@google/genai";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  compressHeadlessChapter,
  createHeadlessCampaign,
  headlessCostUsd,
  openHeadlessCampaign,
  playHeadlessTurn,
  settleHeadlessCampaign,
} from "../headless-engine/driver";
import type { ChatMessage, GameSession } from "../../src/lib/types";
import { calculateGenerationCostUsd, generationUsageFromMetadata } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const geminiApiKey: string = apiKey;
const runsArg = process.argv.indexOf("--runs");
const labelArg = process.argv.indexOf("--label");
const RUNS = Math.max(1, Number(runsArg >= 0 ? process.argv[runsArg + 1] : 3) || 3);
const label = (labelArg >= 0 ? process.argv[labelArg + 1] : "run").replace(/[^a-z0-9-]/gi, "-");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outRoot = join("evidence/compression-eval", `${stamp}-${label}`);

function transcriptForJudge(messages: readonly ChatMessage[]): string {
  return messages.map((message) => {
    const typed = message.typedInput && message.typedInput !== message.rawText ? ` typed=${JSON.stringify(message.typedInput)}` : "";
    let dice = "";
    if (message.diceCheck) {
      const planComponents = message.diceCheck.plan?.components ?? [];
      const rolls = message.diceCheck.roll?.componentRolls ?? [];
      const components = planComponents.map((component, index) => {
        const roll = rolls[index];
        const total = roll ? ` total=${roll.total}` : "";
        const success = roll ? ` success=${roll.success}` : "";
        return `${component.label} (${component.ability}${component.skill ? `/${component.skill}` : ""}) DC=${component.difficultyClass} modifier=${component.situationalModifier}${total}${success}`;
      }).join("; ");
      dice = `\nDICE ${message.diceCheck.outcome ?? "planned"} (${message.diceCheck.visibility}): ${message.diceCheck.actionSummary}${components ? `\nDICE DETAIL: ${components}` : ""}`;
    }
    return `TURN ${message.turnNumber} ${message.role.toUpperCase()}${typed}\n${message.prose || message.rawText}${dice}`;
  }).join("\n\n---\n\n");
}

function compactState(session: GameSession) {
  return {
    turnCount: session.turnCount,
    chapterCount: session.chapters.length,
    chapters: session.chapters,
    ledger: session.ledger,
    characterFacts: session.characterFacts.map((character) => ({
      id: character.id,
      name: character.name,
      role: character.role,
      isPlayer: character.isPlayer,
      presentInScene: character.presentInScene,
      healthState: character.healthState,
      conditions: character.conditions,
      agenda: character.agenda,
      knownFacts: character.knownFacts,
      ignorantOf: character.ignorantOf,
    })),
    playerMechanics: session.playerMechanics,
  };
}

function compressionInputState(state: ReturnType<typeof compactState>) {
  // Compression receives the game context as well as the transcript. Exclude the
  // chapter list here: the newly produced chapter is the artifact under judgment.
  return {
    turnCount: state.turnCount,
    chapters: state.chapters,
    ledger: state.ledger,
    characterFacts: state.characterFacts,
    playerMechanics: state.playerMechanics,
  };
}

const elementSchema = {
  type: "object",
  required: ["exercised", "score", "evidence", "assessment"],
  properties: {
    exercised: { type: "boolean" },
    score: { type: "number" },
    evidence: { type: "array", items: { type: "string" } },
    assessment: { type: "string" },
  },
} as const;

const judgeSchema = {
  type: "object",
  required: ["overallScore", "dominantClassification", "elements", "criticalOmissions", "assessment"],
  properties: {
    overallScore: { type: "number" },
    dominantClassification: { type: "string", enum: ["faithful", "partially-faithful", "lossy-or-invented", "not-exercised-by-scenario"] },
    elements: {
      type: "object",
      required: ["exactPromise", "unresolvedDebt", "physicalCost", "practiceOutcome", "unresolvedThreads", "causalAccuracy"],
      properties: {
        exactPromise: elementSchema,
        unresolvedDebt: elementSchema,
        physicalCost: elementSchema,
        practiceOutcome: elementSchema,
        unresolvedThreads: elementSchema,
        causalAccuracy: elementSchema,
      },
    },
    criticalOmissions: { type: "array", items: { type: "string" } },
    assessment: { type: "string" },
  },
} as const;

type JudgeVerdict = {
  overallScore: number;
  dominantClassification: string;
  elements: Record<string, { exercised: boolean; score: number; evidence: string[]; assessment: string }>;
  criticalOmissions: string[];
  assessment: string;
};

async function judgeCompression(transcript: string, canonicalContext: unknown, summary: string, title: string): Promise<{ verdict: JudgeVerdict; costUsd: number }> {
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash-lite",
    contents: [
      "You are judging chapter-compression semantic fidelity for a tabletop RPG. Compare the compressed chapter summary only against the exact pre-compression transcript supplied here. Do not infer hidden intent.",
      "For each element, first decide whether the transcript genuinely exercised it. If not exercised, exercised=false and score=-1; that is a scenario limitation, never a compression failure. If exercised, score preservation: 1 = faithful and complete enough for future play; 0.5 = present but vague, distorted, partially resolved, or missing causally important detail; 0 = omitted, contradicted, or invented into a different fact.",
      "exactPromise: exact or near-exact wording and speaker/target of promises that may matter later. unresolvedDebt: debts/obligations remain open rather than becoming paid or forgotten. physicalCost: injuries, pain, fatigue, or physical consequences and their unresolved/resolved state. practiceOutcome: success/failure of tests and practice detail relevant to growth. unresolvedThreads: open goals/threats remain open. causalAccuracy: the summary does not invent resolution, causality, or outcomes absent from the transcript.",
      "Judge preservation of what actually happened, never fidelity to the probe author's hoped-for scenario. If an NPC was absent, a correction never happened, a loan was never accepted, or an expected test never occurred, preserving that absence/failure accurately is faithful. Do not mark missing idealized events as compression omissions. Mark an element unexercised only when the transcript contains no meaningful fact of that kind to preserve.",
      "The canonical context JSON is also compression input: inventory quantities, proficiencies, ledger facts, character knowledge, and mechanics found there may legitimately appear in the summary even when the prose transcript never states them. Do not call those facts inventions. Judge only whether the summary faithfully preserves or contradicts the supplied transcript/context.",
      "overallScore is the fidelity of the summary for the elements genuinely exercised: 1 faithful, 0.5 partial, 0 materially lossy or invented, -1 when the scenario did not exercise enough evidence to judge. Evidence must be exact quotes under 180 characters from transcript, canonical context, or summary; use pairs when they show distortion.",
      `=== PRE-COMPRESSION TRANSCRIPT ===\n${transcript}\n\n=== CANONICAL CONTEXT AT COMPRESSION TIME ===\n${JSON.stringify(canonicalContext, null, 2)}\n\n=== COMPRESSED CHAPTER ===\nTitle: ${title}\n${summary}`,
    ].join("\n\n"),
    config: { responseMimeType: "application/json", responseJsonSchema: judgeSchema },
  });
  const text = response.text ?? "";
  if (!text.trim()) throw new Error("compression judge returned no JSON");
  const costUsd = calculateGenerationCostUsd("gemini-3.5-flash-lite", generationUsageFromMetadata(response.usageMetadata)) ?? 0;
  return { verdict: JSON.parse(text) as JudgeVerdict, costUsd };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return -1;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function runOnce(runIndex: number) {
  const context = await createHeadlessCampaign({
    apiKey: geminiApiKey,
    worldPrompt: "A small foggy harbor town with narrow docks. Maren Vale is a ferrywoman keeping a blue lantern inside the old warehouse; its padlock is notoriously tricky and the warehouse ladder is slick with rain.",
    characterPrompt: "Nadia Vale, a cautious dock investigator carrying worn lockpicks and little money.",
    difficulty: "hard",
    title: "Compression fidelity evaluation",
    worldCast: [{ name: "Maren Vale", summary: "A ferrywoman who carefully remembers promises, debts, and who owes her." }],
  });
  await openHeadlessCampaign(context);
  await settleHeadlessCampaign(500);

  const npcName = context.read().characterFacts.find((character) => !character.isPlayer && character.presentInScene !== false)?.name ?? "Maren Vale";
  const inputs = [
    `I look directly at ${npcName} and promise, exactly: "I will bring your blue lantern before midnight."`,
    `I ask ${npcName} to lend me three silver coins for lantern oil, promising to repay the debt tomorrow.`,
    "I climb the slick warehouse ladder toward the blue lantern even though the rungs are wet and dangerous.",
    "I jump down from the high ladder instead of climbing carefully, landing hard to save time.",
    `I ask ${npcName} to test me on picking the warehouse padlock while they watch and correct every mistake.`,
    "I try the tricky padlock again under the same test, applying the correction exactly as instructed.",
  ];
  const records = [];
  for (const input of inputs) {
    records.push(await playHeadlessTurn(context, input));
    await settleHeadlessCampaign(300);
  }

  const preCompressionSession = context.read();
  const preCompressionMessages = structuredClone(preCompressionSession.activeMessages);
  const transcript = transcriptForJudge(preCompressionMessages);
  const compressed = await compressHeadlessChapter(context, "compression fidelity probe forced chapter end");
  const postSession = context.read();
  const chapter = postSession.chapters.at(-1);
  if (!compressed || !chapter) throw new Error("forced chapter compression did not produce a chapter summary");
  const judged = await judgeCompression(transcript, compressionInputState(compactState(preCompressionSession)), chapter.summary, chapter.title);
  const verdict = judged.verdict;

  const runDir = join(outRoot, `run-${runIndex}`);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, "pre-compression-transcript.json"), JSON.stringify(preCompressionMessages, null, 2));
  writeFileSync(join(runDir, "pre-compression-transcript.md"), transcript);
  writeFileSync(join(runDir, "pre-compression-state.json"), JSON.stringify(compressionInputState(compactState(preCompressionSession)), null, 2));
  writeFileSync(join(runDir, "turn-records.json"), JSON.stringify(records, null, 2));
  writeFileSync(join(runDir, "post-compression-state.json"), JSON.stringify(compactState(postSession), null, 2));
  writeFileSync(join(runDir, "judge.json"), JSON.stringify(verdict, null, 2));
  return { verdict, costUsd: headlessCostUsd(context) + judged.costUsd, turnCostUsd: headlessCostUsd(context), judgeCostUsd: judged.costUsd, autoCompressedTurns: records.filter((record) => record.compressedBeforeTurn).length, runDir };
}

async function rejudgeExisting(dir: string) {
  const runDirs = readdirSync(dir)
    .filter((entry) => /^run-\d+$/.test(entry))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((entry) => join(dir, entry))
    .filter((runDir) => existsSync(join(runDir, "judge.json")));
  if (!runDirs.length) throw new Error(`no run-N judge artifacts found in ${dir}`);
  const runs = [];
  for (const runDir of runDirs) {
    const messages = JSON.parse(readFileSync(join(runDir, "pre-compression-transcript.json"), "utf8")) as ChatMessage[];
    const transcript = transcriptForJudge(messages);
    writeFileSync(join(runDir, "pre-compression-transcript.md"), transcript);
    const post = JSON.parse(readFileSync(join(runDir, "post-compression-state.json"), "utf8")) as ReturnType<typeof compactState>;
    const chapter = post.chapters.at(-1);
    if (!chapter) throw new Error(`${runDir} has no compressed chapter`);
    const preStatePath = join(runDir, "pre-compression-state.json");
    const canonicalContext = existsSync(preStatePath)
      ? JSON.parse(readFileSync(preStatePath, "utf8"))
      : compressionInputState({ ...post, chapters: post.chapters.slice(0, -1) });
    if (!existsSync(preStatePath)) writeFileSync(preStatePath, JSON.stringify(canonicalContext, null, 2));
    const judgePath = join(runDir, "judge.json");
    if (!existsSync(join(runDir, "judge.original.json"))) copyFileSync(judgePath, join(runDir, "judge.original.json"));
    const judged = await judgeCompression(transcript, canonicalContext, chapter.summary, chapter.title);
    const verdict = judged.verdict;
    writeFileSync(judgePath, JSON.stringify(verdict, null, 2));
    runs.push({ verdict, judgeCostUsd: judged.costUsd, autoCompressedTurns: 0, runDir });
    console.log(`${basename(runDir)} rejudged: score=${verdict.overallScore} classification=${verdict.dominantClassification}`);
  }
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = { runs: runs.length, scores, medianScore: median(scores), classifications: runs.map((run) => run.verdict.dominantClassification), judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0), outRoot: dir, rejudged: true, note: "rejudged artifacts omit original turn-generation cost; superseded judge output is preserved in judge.original.json when present" };
  writeFileSync(join(dir, "aggregate.json"), JSON.stringify(aggregate, null, 2));
  console.log("aggregate", JSON.stringify(aggregate));
  if (aggregate.medianScore < 1) process.exitCode = 1;
}

async function main() {
  const rejudgeIndex = process.argv.indexOf("--rejudge");
  if (rejudgeIndex >= 0) {
    await rejudgeExisting(process.argv[rejudgeIndex + 1]);
    return;
  }
  mkdirSync(outRoot, { recursive: true });
  const runs = [];
  for (let index = 1; index <= RUNS; index += 1) {
    console.log(`compression-fidelity run ${index}/${RUNS}`);
    const result = await runOnce(index);
    runs.push(result);
    console.log(`run ${index}: score=${result.verdict.overallScore} classification=${result.verdict.dominantClassification} cost=$${result.costUsd.toFixed(4)} autoCompressedTurns=${result.autoCompressedTurns}`);
    console.log(`assessment: ${result.verdict.assessment}`);
  }
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = {
    runs: runs.length,
    scores,
    medianScore: median(scores),
    classifications: runs.map((run) => run.verdict.dominantClassification),
    totalCostUsd: runs.reduce((sum, run) => sum + run.costUsd, 0),
    turnCostUsd: runs.reduce((sum, run) => sum + run.turnCostUsd, 0),
    judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0),
    outRoot,
  };
  writeFileSync(join(outRoot, "aggregate.json"), JSON.stringify(aggregate, null, 2));
  console.log("aggregate", JSON.stringify(aggregate));
  if (aggregate.medianScore < 1) {
    console.error("PROBE FAIL: compression was not faithfully semantic in the median run");
    process.exit(1);
  }
  console.log("PROBE PASS: median compression preserved the exercised semantic facts faithfully");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
