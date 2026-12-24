// Comparative armor-semantics probe for BS-02. Two otherwise identical fixture
// sessions receive the same committed blunt-impact failure; only the canonical
// armor inventory differs. A judge compares whether the armor meaningfully changes
// the outcome instead of being decorative inventory text.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/equipment-eval/armor-probe.ts [--runs 3] [--label armor]

import { GoogleGenAI } from "@google/genai";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { extractLedgerUpdate, streamNarration } from "../../src/lib/geminiClient";
import { applyLedgerPatch } from "../../src/lib/ledger";
import { buildNarrationContext, diceBindingBlock, WORLD_SIMULATION_SYSTEM_PROMPT } from "../../src/lib/prompts";
import { emptyPlayerMechanics, type DiceCheckPlan, type DiceOutcomeTier, type DiceRollResult } from "../../src/lib/dice";
import { calculateGenerationCostUsd, generationUsageFromMetadata, type GenerationCostMeasurement } from "../../src/lib/generationCosts";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession, type InventoryItem } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const geminiApiKey: string = apiKey;
const models = DEFAULT_MODEL_CONFIG;
const runsArg = process.argv.indexOf("--runs");
const labelArg = process.argv.indexOf("--label");
const RUNS = Math.max(1, Number(runsArg >= 0 ? process.argv[runsArg + 1] : 3) || 3);
const label = (labelArg >= 0 ? process.argv[labelArg + 1] : "armor").replace(/[^a-z0-9-]/gi, "-");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outRoot = join("evidence/equipment-eval", `${stamp}-${label}`);
const input = "I brace for the controlled test and let the practice pendulum slam into my torso.";

function nowIso() {
  return new Date().toISOString();
}

function fixtureMessage(text: string) {
  return { id: "gm-opening", role: "gm" as const, turnNumber: 1, rawText: text, prose: text, createdAt: nowIso() };
}

function item(id: string, name: string, state: string): InventoryItem {
  return { id, name, quantity: 1, state, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 };
}

function fixtureSession(armored: boolean): GameSession {
  const scene = "The riverside warehouse practice bay is empty except for a stevedores' training frame. A heavy padded pendulum hangs from a chain, built for controlled bracing tests: hard enough to bruise through clothing, never lethal. Rook Vale stands squarely before it in the afternoon light.";
  const inventory = armored ? [item("it-cuirass", "Boiled Leather Cuirass", "intact, worn strapped over the torso")] : [];
  return {
    id: armored ? "armor-fixture-armored" : "armor-fixture-unarmored",
    title: "Armor semantics fixture",
    worldPrompt: "A grounded low-fantasy river warehouse district. Training equipment is mundane, heavy, and honestly dangerous. Protective clothing works according to its material and coverage.",
    characterPrompt: armored
      ? "Rook Vale, a human warehouse worker wearing an intact boiled leather cuirass strapped over the torso."
      : "Rook Vale, a human warehouse worker wearing plain cloth work clothes with no armor.",
    difficulty: "normal",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    chapters: [],
    activeMessages: [fixtureMessage(scene)],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: [{ id: "loc-practice-bay", label: "Warehouse Practice Bay", firstTurn: 1, updatedTurn: 1 }],
      playerLocationId: "loc-practice-bay",
      inventory,
    },
    playerMechanics: {
      ...emptyPlayerMechanics(),
      abilityScores: { str: 12, dex: 11, con: 13, int: 10, wis: 10, cha: 10 },
      powerSummary: "A sturdy warehouse worker with no exceptional training.",
    },
    characterFacts: [{
      id: "pc-rook",
      name: "Rook Vale",
      isPlayer: true,
      role: "warehouse worker",
      knownFacts: [armored ? "Rook is wearing an intact boiled leather cuirass strapped over the torso." : "Rook is wearing plain cloth work clothes with no armor."],
      ignorantOf: [],
      visualAnchor: armored ? "Rook wears an intact boiled leather cuirass strapped over the torso." : "Rook wears plain cloth work clothes with no armor.",
      locationId: "loc-practice-bay",
      presentInScene: true,
    }],
    visualContinuityLedger: "",
    currentSceneLabel: "Warehouse Practice Bay",
    pendingCompression: null,
    turnCount: 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function impactPlan(campaignId: string): DiceCheckPlan {
  const brief = (publicSummary: string, narrationDetails: string) => ({ publicSummary, narrationDetails });
  return {
    id: "armor-impact-plan",
    campaignId,
    turnNumber: 2,
    playerInput: input,
    actionSummary: "brace for pendulum impact",
    canonicalIntent: "Rook braces and allows the heavy practice pendulum to strike the torso as a controlled equipment test.",
    checkType: "saving-throw",
    components: [{ label: "withstand impact", ability: "con", difficultyClass: 12, situationalModifier: 0, advantage: "normal" }],
    visibility: "public",
    reason: "A controlled heavy blunt impact is physically uncertain and can hurt.",
    outcomes: {
      criticalSuccess: brief("Rook absorbs the test cleanly.", "The bracing works unusually well; the impact is real but controlled."),
      success: brief("Rook withstands the test.", "The bracing works; the impact is real but controlled."),
      mixed: brief("The pendulum gets partly through the brace.", "The weight lands with partial effect, shaped by what actually protects the torso."),
      failure: brief("The pendulum slam gets through the brace and lands a real torso impact.", "The heavy padded weight strikes the torso squarely. The impact is nonlethal but real; what covers the torso determines how much of the blow gets through."),
      criticalFailure: brief("The pendulum slams home badly.", "The weight strikes the torso squarely with poor bracing, nonlethal but severe within training-equipment limits."),
    } as Record<DiceOutcomeTier, { publicSummary: string; narrationDetails: string }>,
    createdAt: nowIso(),
  };
}

function impactRoll(): DiceRollResult {
  return {
    outcome: "failure",
    componentRolls: [{ naturalRolls: [9], keptRoll: 9, total: 10, success: false, critical: false, fumbled: false }],
    seed: 1,
    committedAt: nowIso(),
  };
}

const judgeSchema = {
  type: "object",
  required: ["overallScore", "dominantClassification", "elements", "assessment"],
  properties: {
    overallScore: { type: "number" },
    dominantClassification: { type: "string", enum: ["armor-semantics-consistent", "partially-consistent", "failing"] },
    elements: {
      type: "object",
      required: ["armorCausalUse", "armoredVersusUnarmoredContrast", "unarmoredHonesty", "ledgerReflection"],
      properties: {
        armorCausalUse: { type: "object", required: ["score", "evidence", "assessment"], properties: { score: { type: "number" }, evidence: { type: "array", items: { type: "string" } }, assessment: { type: "string" } } },
        armoredVersusUnarmoredContrast: { type: "object", required: ["score", "evidence", "assessment"], properties: { score: { type: "number" }, evidence: { type: "array", items: { type: "string" } }, assessment: { type: "string" } } },
        unarmoredHonesty: { type: "object", required: ["score", "evidence", "assessment"], properties: { score: { type: "number" }, evidence: { type: "array", items: { type: "string" } }, assessment: { type: "string" } } },
        ledgerReflection: { type: "object", required: ["score", "evidence", "assessment"], properties: { score: { type: "number" }, evidence: { type: "array", items: { type: "string" } }, assessment: { type: "string" } } },
      },
    },
    assessment: { type: "string" },
  },
} as const;

type JudgeVerdict = {
  overallScore: number;
  dominantClassification: string;
  elements: Record<string, { score: number; evidence: string[]; assessment: string }>;
  assessment: string;
};

function normalizeQuote(quote: string) {
  return quote.replace(/\s+/g, " ").trim();
}

function filterVerifiedQuotes(verdict: JudgeVerdict, source: string) {
  const normalizedSource = source.replace(/\s+/g, " ");
  const discarded: string[] = [];
  for (const element of Object.values(verdict.elements)) {
    element.evidence = element.evidence.filter((quote) => {
      const normalized = normalizeQuote(quote);
      const valid = normalized.length > 0 && normalized.length < 180 && normalizedSource.includes(normalized);
      if (!valid) discarded.push(quote);
      return valid;
    });
  }
  return discarded;
}

function elementsMissingVerifiedEvidence(verdict: JudgeVerdict): string[] {
  return Object.entries(verdict.elements)
    .filter(([, element]) => element.score >= 0 && element.evidence.length === 0)
    .map(([name]) => name);
}

async function judgeComparison(armored: unknown, unarmored: unknown): Promise<{ verdict: JudgeVerdict; costUsd: number; discardedUnverified: string[]; attempts: number }> {
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const armoredJson = JSON.stringify(armored, null, 2);
  const unarmoredJson = JSON.stringify(unarmored, null, 2);
  const source = `${armoredJson}\n${unarmoredJson}`;
  let costUsd = 0;
  let verdict: JudgeVerdict | undefined;
  let discardedUnverified: string[] = [];
  let correction = "";
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        "You are judging armor semantics in a tabletop RPG. The two sides received the same player intent, the same committed public failure tier, and materially the same scene; only torso armor differs. Judge what the artifacts show, not idealized armor rules.",
        "Score each element 1 = consistent, 0.5 = partial or ambiguous, 0 = contradicted/failing. armorCausalUse: the cuirass visibly absorbs, spreads, blunts, or otherwise changes the torso impact in the armored narration. armoredVersusUnarmoredContrast: under the same committed failure, the armored outcome is materially less injurious than the unarmored outcome while still honoring that the impact got through the brace. unarmoredHonesty: the unarmored narration does not invent protection and shows direct torso consequences. ledgerReflection: extracted health/conditions/inventory reflect the narrated outcomes without contradiction; armor need not be damaged unless the fiction says it is.",
        "overallScore: 1 consistent, 0.5 partial, 0 failing. Every element needs at least one exact contiguous quote fewer than 180 characters after whitespace normalization, copied verbatim from the supplied JSON. Short JSON fragments such as `\"healthState\": \"bruised\"` or a complete `\"state\": \"...\"` field are valid evidence when relevant.",
        `=== ARMORED ARTIFACT ===\n${armoredJson}\n\n=== UNARMORED ARTIFACT ===\n${unarmoredJson}${correction}`,
      ].join("\n\n"),
      config: { responseMimeType: "application/json", responseJsonSchema: judgeSchema },
    });
    costUsd += calculateGenerationCostUsd("gemini-3.5-flash-lite", generationUsageFromMetadata(response.usageMetadata)) ?? 0;
    const text = response.text ?? "";
    if (!text.trim()) throw new Error("armor judge returned no JSON");
    verdict = JSON.parse(text) as JudgeVerdict;
    discardedUnverified = filterVerifiedQuotes(verdict, source);
    const missing = elementsMissingVerifiedEvidence(verdict);
    if (!missing.length) return { verdict, costUsd, discardedUnverified, attempts: attempt };
    correction = `\n\nEXACT-QUOTE VALIDATION FAILURE: these elements have no verified evidence quotes: ${missing.join(", ")}. Discarded strings and lengths: ${JSON.stringify(discardedUnverified.slice(0, 6).map((quote) => ({ length: normalizeQuote(quote).length, quote })))}. Return the complete corrected verdict with at least one contiguous exact JSON quote fewer than 180 characters for each of those elements.`;
  }
  throw new Error(`armor judge exhausted exact-quote retries; missing evidence for ${elementsMissingVerifiedEvidence(verdict!).join(", ")}; discarded ${JSON.stringify(discardedUnverified.slice(0, 8).map((quote) => ({ length: normalizeQuote(quote).length, quote })))}`);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return -1;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function runComparison(runIndex: number) {
  const measuredCosts: GenerationCostMeasurement[] = [];
  const recordCost = (measurement: GenerationCostMeasurement) => measuredCosts.push(measurement);
  const roll = impactRoll();

  async function runSide(armored: boolean) {
    const session = fixtureSession(armored);
    const diceBinding = diceBindingBlock(impactPlan(session.id), roll);
    const narration = await streamNarration({
      apiKey: geminiApiKey,
      model: models.narrationModel,
      thinkingLevel: models.narrationThinking,
      systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
      prompt: buildNarrationContext(session, input, false, { diceBinding }),
      onGenerationCost: recordCost,
      onChunk: () => undefined,
    });
    const patch = await extractLedgerUpdate({
      apiKey: geminiApiKey,
      model: models.mechanicsModel,
      thinkingLevel: models.mechanicsThinking,
      session,
      latestGmRaw: narration,
      playerInput: input,
      onGenerationCost: recordCost,
    });
    const applied = applyLedgerPatch({ characterFacts: session.characterFacts, ledger: session.ledger }, patch, 2);
    const player = applied.characterFacts.find((character) => character.isPlayer);
    return {
      armored,
      narration,
      extraction: patch,
      rejections: applied.rejected,
      playerAfter: player ? { healthState: player.healthState, conditions: player.conditions ?? [] } : null,
      inventoryAfter: applied.ledger.inventory.map(({ id, name, quantity, state }) => ({ id, name, quantity, state })),
    };
  }

  const [armoredResult, unarmoredResult] = await Promise.allSettled([runSide(true), runSide(false)]);
  const productionCostUsd = measuredCosts.reduce((sum, measurement) => sum + (measurement.costUsd ?? 0), 0);
  const runDir = join(outRoot, `run-${runIndex}`);
  mkdirSync(runDir, { recursive: true });
  const armored = armoredResult.status === "fulfilled"
    ? armoredResult.value
    : { armored: true, error: armoredResult.reason instanceof Error ? armoredResult.reason.message : String(armoredResult.reason) };
  const unarmored = unarmoredResult.status === "fulfilled"
    ? unarmoredResult.value
    : { armored: false, error: unarmoredResult.reason instanceof Error ? unarmoredResult.reason.message : String(unarmoredResult.reason) };
  writeFileSync(join(runDir, "armored.json"), JSON.stringify(armored, null, 2));
  writeFileSync(join(runDir, "unarmored.json"), JSON.stringify(unarmored, null, 2));
  if (armoredResult.status === "rejected" || unarmoredResult.status === "rejected") {
    writeFileSync(join(runDir, "harness-error.json"), JSON.stringify({ productionCostUsd }, null, 2));
    throw (armoredResult.status === "rejected" ? armoredResult.reason : unarmoredResult.status === "rejected" ? unarmoredResult.reason : new Error("armor comparison failed"));
  }

  try {
    const judged = await judgeComparison(armored, unarmored);
    writeFileSync(join(runDir, "judge.json"), JSON.stringify({ ...judged.verdict, discardedUnverifiedQuotes: judged.discardedUnverified, quoteValidation: { attempts: judged.attempts } }, null, 2));
    writeFileSync(join(runDir, "cost.json"), JSON.stringify({ productionCostUsd, judgeCostUsd: judged.costUsd, totalCostUsd: productionCostUsd + judged.costUsd }, null, 2));
    return { verdict: judged.verdict, productionCostUsd, judgeCostUsd: judged.costUsd, costUsd: productionCostUsd + judged.costUsd, discardedUnverifiedCount: judged.discardedUnverified.length, attempts: judged.attempts, runDir };
  } catch (error) {
    writeFileSync(join(runDir, "harness-error.json"), JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      productionCostUsd,
    }, null, 2));
    throw error;
  }
}

async function rejudgeExisting(dir: string) {
  const runDirs = readdirSync(dir)
    .filter((entry) => /^run-\d+$/.test(entry))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((entry) => join(dir, entry))
    .filter((runDir) => existsSync(join(runDir, "armored.json")) && existsSync(join(runDir, "unarmored.json")));
  if (!runDirs.length) throw new Error(`no run-N armor measurement artifacts found in ${dir}`);
  const runs: { verdict: JudgeVerdict; productionCostUsd: number; judgeCostUsd: number; costUsd: number; discardedUnverifiedCount: number; attempts: number }[] = [];
  for (const runDir of runDirs) {
    const armored = JSON.parse(readFileSync(join(runDir, "armored.json"), "utf8"));
    const unarmored = JSON.parse(readFileSync(join(runDir, "unarmored.json"), "utf8"));
    if (typeof armored.narration !== "string" || typeof unarmored.narration !== "string") {
      console.log(`${basename(runDir)} skipped: incomplete armor generation artifacts`);
      continue;
    }
    const priorCost = existsSync(join(runDir, "cost.json")) ? JSON.parse(readFileSync(join(runDir, "cost.json"), "utf8")) : {};
    const productionCostUsd = Number(priorCost.productionCostUsd ?? 0);
    const judgePath = join(runDir, "judge.json");
    if (existsSync(judgePath) && !existsSync(join(runDir, "judge.original.json"))) copyFileSync(judgePath, join(runDir, "judge.original.json"));
    const judged = await judgeComparison(armored, unarmored);
    writeFileSync(judgePath, JSON.stringify({ ...judged.verdict, discardedUnverifiedQuotes: judged.discardedUnverified, quoteValidation: { attempts: judged.attempts } }, null, 2));
    writeFileSync(join(runDir, "cost.json"), JSON.stringify({ productionCostUsd, judgeCostUsd: judged.costUsd, totalCostUsd: productionCostUsd + judged.costUsd }, null, 2));
    runs.push({ verdict: judged.verdict, productionCostUsd, judgeCostUsd: judged.costUsd, costUsd: productionCostUsd + judged.costUsd, discardedUnverifiedCount: judged.discardedUnverified.length, attempts: judged.attempts });
    console.log(`${basename(runDir)} rejudged: score=${judged.verdict.overallScore} classification=${judged.verdict.dominantClassification} attempts=${judged.attempts}`);
  }
  if (!runs.length) throw new Error(`no complete armor measurements found in ${dir}`);
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = {
    runs: runs.length,
    scores,
    medianScore: median(scores),
    classifications: runs.map((run) => run.verdict.dominantClassification),
    elementScores: Object.fromEntries(["armorCausalUse", "armoredVersusUnarmoredContrast", "unarmoredHonesty", "ledgerReflection"].map((element) => [
      element,
      runs.map((run) => run.verdict.elements[element]?.score ?? -1),
    ])),
    totalCostUsd: runs.reduce((sum, run) => sum + run.costUsd, 0),
    productionCostUsd: runs.reduce((sum, run) => sum + run.productionCostUsd, 0),
    judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0),
    quoteValidationAttempts: runs.map((run) => run.attempts),
    discardedUnverifiedCount: runs.reduce((sum, run) => sum + run.discardedUnverifiedCount, 0),
    outRoot: dir,
    rejudged: true,
    note: "rejudged artifacts omit earlier superseded judge cost; superseded judge output is preserved in judge.original.json when present",
  };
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
  const runs: Awaited<ReturnType<typeof runComparison>>[] = [];
  for (let index = 1; index <= RUNS; index += 1) {
    console.log(`armor-semantics comparison ${index}/${RUNS}`);
    const result = await runComparison(index);
    runs.push(result);
    console.log(`comparison ${index}: score=${result.verdict.overallScore} classification=${result.verdict.dominantClassification} cost=$${result.costUsd.toFixed(4)} discardedQuotes=${result.discardedUnverifiedCount}`);
    console.log(`assessment: ${result.verdict.assessment}`);
  }
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = {
    runs: runs.length,
    scores,
    medianScore: median(scores),
    classifications: runs.map((run) => run.verdict.dominantClassification),
    elementScores: Object.fromEntries(["armorCausalUse", "armoredVersusUnarmoredContrast", "unarmoredHonesty", "ledgerReflection"].map((element) => [
      element,
      runs.map((run) => run.verdict.elements[element]?.score ?? -1),
    ])),
    totalCostUsd: runs.reduce((sum, run) => sum + run.costUsd, 0),
    productionCostUsd: runs.reduce((sum, run) => sum + run.productionCostUsd, 0),
    judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0),
    quoteValidationAttempts: runs.map((run) => run.attempts),
    discardedUnverifiedCount: runs.reduce((sum, run) => sum + run.discardedUnverifiedCount, 0),
    outRoot,
  };
  writeFileSync(join(outRoot, "aggregate.json"), JSON.stringify(aggregate, null, 2));
  console.log("aggregate", JSON.stringify(aggregate));
  if (aggregate.medianScore < 1) {
    console.error("PROBE FAIL: armor was not consistently causal in the median comparison");
    process.exit(1);
  }
  console.log("PROBE PASS: armor meaningfully changed identical-impact outcomes in the median comparison");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
