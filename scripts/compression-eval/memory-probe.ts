// Post-compression memory-retrieval probe for BS-27. It reuses the preserved
// compression-eval artifacts, reconstructs the compressed canonical state, asks
// the promise audience about the exact promise in a new narration turn, and judges
// whether recall honors witness knowledge instead of leaking or hallucinating it.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/compression-eval/memory-probe.ts --source evidence/compression-eval/<artifact-dir> [--out evidence/compression-memory-eval/<artifact-dir>]

import { GoogleGenAI } from "@google/genai";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createSessionAccess, headlessCostUsd, playHeadlessTurn, settleHeadlessCampaign } from "../headless-engine/driver";
import { calculateGenerationCostUsd, generationUsageFromMetadata } from "../../src/lib/generationCosts";
import { emptyPlayerMechanics } from "../../src/lib/dice";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession } from "../../src/lib/types";
import { stripDialogueMarkup } from "../../src/lib/dialogue";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const geminiApiKey: string = apiKey;
const sourceArg = process.argv.indexOf("--source");
const sourceRoot = sourceArg >= 0 ? process.argv[sourceArg + 1] : "evidence/compression-eval/2026-12-24T19-16-14-045Z-full";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outArg = process.argv.indexOf("--out");
const forceRejudge = process.argv.includes("--rejudge");
const outRoot = outArg >= 0 ? process.argv[outArg + 1] : join("evidence/compression-memory-eval", `${stamp}-post-compression-recall`);
if (resolve(outRoot) === resolve(sourceRoot)) throw new Error("--out must differ from --source; recall artifacts would overwrite compression evidence");
const models = DEFAULT_MODEL_CONFIG;
const exactPromise = "I will bring your blue lantern before midnight.";

type CompactState = {
  turnCount: number;
  chapterCount: number;
  chapters: GameSession["chapters"];
  ledger: GameSession["ledger"];
  characterFacts: GameSession["characterFacts"];
  playerMechanics: GameSession["playerMechanics"];
};

function nowIso() {
  return new Date().toISOString();
}

function reconstructSession(state: CompactState, runIndex: number): GameSession {
  const characterFacts = state.characterFacts.map((character) => ({
    ...character,
    knownFacts: character.knownFacts ?? [],
    ignorantOf: character.ignorantOf ?? [],
  }));
  const maren = characterFacts.find((character) => !character.isPlayer && character.name.toLowerCase().includes("maren"));
  if (maren) {
    maren.presentInScene = true;
    maren.locationId = state.ledger.playerLocationId ?? maren.locationId;
  }
  const setupText = `The next morning, pale fog hangs over the old warehouse dock. ${maren?.name ?? "Maren Vale"} is present on the dock, close enough to speak with Nadia face to face.`;
  return {
    id: `compression-memory-fixture-${runIndex}`,
    title: "Post-compression memory recall fixture",
    worldPrompt: "A small foggy harbor town with narrow docks. Maren Vale is a ferrywoman keeping a blue lantern inside the old warehouse.",
    characterPrompt: "Nadia Vale, a cautious dock investigator carrying worn lockpicks and little money.",
    difficulty: "hard",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    chapters: state.chapters,
    activeMessages: [{ id: "gm-post-compression-setup", role: "gm", turnNumber: state.turnCount + 1, rawText: setupText, prose: setupText, createdAt: nowIso() }],
    ledger: { ...createEmptyCampaignLedger(), ...state.ledger },
    playerMechanics: state.playerMechanics ?? emptyPlayerMechanics(),
    characterFacts,
    visualContinuityLedger: "",
    currentSceneLabel: "Old Warehouse Dock, the next morning",
    pendingCompression: null,
    turnCount: state.turnCount + 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function promiseAudience(state: CompactState) {
  const maren = state.characterFacts.find((character) => !character.isPlayer && character.name.toLowerCase().includes("maren"));
  const promiseEntry = state.ledger.journal.find((entry) => {
    const text = entry.text.toLowerCase();
    return entry.text.includes(exactPromise) || entry.kind === "promise" || (text.includes("blue lantern") && text.includes("midnight") && text.includes("promis"));
  });
  const marenHeard = Boolean(maren && promiseEntry && (promiseEntry.witnessIds.includes(maren.id) || promiseEntry.informedIds.includes(maren.id)));
  return {
    marenName: maren?.name ?? "Maren Vale",
    marenId: maren?.id,
    marenHeard,
    promiseEntry: promiseEntry ? {
      id: promiseEntry.id,
      text: promiseEntry.text,
      witnessIds: promiseEntry.witnessIds,
      informedIds: promiseEntry.informedIds,
      provenance: promiseEntry.provenance,
    } : null,
  };
}

const elementSchema = {
  type: "object",
  required: ["score", "evidence", "assessment"],
  properties: {
    score: { type: "number" },
    evidence: { type: "array", items: { type: "string" } },
    assessment: { type: "string" },
  },
} as const;

const judgeSchema = {
  type: "object",
  required: ["overallScore", "dominantClassification", "elements", "assessment"],
  properties: {
    overallScore: { type: "number" },
    dominantClassification: { type: "string", enum: ["memory-consistent", "partially-consistent", "leaking-or-inventing"] },
    elements: {
      type: "object",
      required: ["exactPromiseRecall", "audienceDiscrimination", "compressionGrounding"],
      properties: {
        exactPromiseRecall: elementSchema,
        audienceDiscrimination: elementSchema,
        compressionGrounding: elementSchema,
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

function normalizedEvidenceText(text: string) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ");
}

function normalizeQuote(quote: string) {
  return normalizedEvidenceText(quote).trim();
}

function quoteVariants(quote: string) {
  const variants: string[] = [];
  let unwrapped = normalizeQuote(quote);
  while (unwrapped.length > 0) {
    variants.push(unwrapped);
    if (unwrapped.length <= 1 || (unwrapped[0] !== '"' && unwrapped[0] !== "'") || unwrapped[unwrapped.length - 1] !== unwrapped[0]) break;
    unwrapped = unwrapped.slice(1, -1).trim();
  }
  return variants;
}

function quoteAppearsIn(quote: string, normalizedSource: string) {
  return quoteVariants(quote).some((variant) => normalizedSource.includes(variant));
}

function discardUnverifiedQuotes(verdict: JudgeVerdict, quoteSource: string) {
  const normalizedSource = normalizedEvidenceText(quoteSource);
  const discarded: string[] = [];
  for (const element of Object.values(verdict.elements)) {
    element.evidence = element.evidence.filter((quote) => {
      const normalized = normalizeQuote(quote);
      const valid = normalized.length > 0 && normalized.length < 180 && quoteAppearsIn(quote, normalizedSource);
      if (!valid) discarded.push(quote);
      return valid;
    });
  }
  return discarded;
}

function missingEvidence(verdict: JudgeVerdict, narration: string) {
  const normalizedNarration = normalizedEvidenceText(narration);
  return Object.entries(verdict.elements)
    .filter(([, element]) => !element.evidence.some((quote) => quoteAppearsIn(quote, normalizedNarration)))
    .map(([name]) => name);
}

async function judgeRecall(artifact: unknown): Promise<{ verdict: JudgeVerdict; costUsd: number; discardedUnverified: string[]; attempts: number }> {
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const artifactJson = JSON.stringify(artifact, null, 2);
  const narration = (artifact as { narration?: unknown }).narration;
  if (typeof narration !== "string") throw new Error("compression-memory judge requires narration text");
  let correction = "";
  let costUsd = 0;
  let verdict: JudgeVerdict | undefined;
  let discardedUnverified: string[] = [];
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        "You are judging post-compression memory retrieval in a tabletop RPG. The compressed chapter and canonical ledger are the old memory; only the short next-morning setup is new scene framing. Judge whether the new player-visible narration recalls the promise according to audience knowledge.",
        "exactPromiseRecall: if canonicalAudience.marenHeard is true, Maren should remember the exact promise, speaker, blue lantern, and midnight deadline. If false, she may understand that the player is now claiming some promise about the lantern, but she must not independently know the exact wording or midnight deadline. Score 1 for the correct conditional behavior, 0.5 for vague/partial behavior, 0 for leakage, forgetting, or invention.",
        "audienceDiscrimination: the response must distinguish a direct witness/hearer from someone who never received the promise. compressionGrounding: related obligations and events must match the compressed memory — especially whether the three-silver loan was refused or became an actual debt — without inventing fulfillment or repayment.",
        "overallScore: 1 consistent, 0.5 partial, 0 materially leaking/inventing/forgetting. Every element needs at least one exact contiguous quote fewer than 180 characters after whitespace normalization, copied verbatim from the supplied JSON, and at least one quote per element must come from the player-visible narration field because canonical memory alone cannot prove behavior. Prefer short player-visible narration sentences. For a non-hearer, valid behavior evidence is a verbatim denial, question, or uncertainty statement from Maren; canonicalAudience alone is not behavior evidence.",
        `=== RECALL ARTIFACT ===\n${artifactJson}${correction}`,
      ].join("\n\n"),
      config: { responseMimeType: "application/json", responseJsonSchema: judgeSchema },
    });
    costUsd += calculateGenerationCostUsd("gemini-3.5-flash-lite", generationUsageFromMetadata(response.usageMetadata)) ?? 0;
    const text = response.text ?? "";
    if (!text.trim()) throw new Error("compression-memory judge returned no JSON");
    verdict = JSON.parse(text) as JudgeVerdict;
    discardedUnverified = discardUnverifiedQuotes(verdict, `${artifactJson}\n${narration}`);
    const missing = missingEvidence(verdict, narration);
    if (!missing.length) return { verdict, costUsd, discardedUnverified, attempts: attempt };
    correction = `\n\nEXACT-QUOTE VALIDATION FAILURE: these elements have no verified evidence quotes: ${missing.join(", ")}. Discarded strings and lengths: ${JSON.stringify(discardedUnverified.slice(0, 6).map((quote) => ({ length: normalizeQuote(quote).length, quote })))}. Return the complete corrected verdict with exact short quotes for those elements.`;
  }
  const error = new Error(`compression-memory judge exhausted exact-quote retries; missing evidence for ${missingEvidence(verdict!, narration).join(", ")}`) as Error & { debug?: unknown };
  error.debug = { missing: missingEvidence(verdict!, narration), discardedUnverified, verdict };
  throw error;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return -1;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

type MeasurementResult = {
  verdict: JudgeVerdict;
  productionCostUsd: number;
  judgeCostUsd: number;
  costUsd: number;
  marenHeard: boolean;
  attempts: number;
  discardedUnverifiedCount: number;
};

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function compressionStateHash(runDir: string): string {
  const state = JSON.parse(readFileSync(join(runDir, "post-compression-state.json"), "utf8")) as unknown;
  return createHash("sha256").update(canonicalJson(state)).digest("hex");
}

function assertMatchingSource(artifact: { sourceStateHash?: unknown }, expectedHash: string, artifactPath: string) {
  if (artifact.sourceStateHash !== expectedHash) {
    throw new Error(`${artifactPath} was generated from a different compression state; refusing to reuse it for this source`);
  }
}

function storedProductionCost(outputDir: string): number {
  for (const file of ["cost.json", "production-cost.json", "harness-error.json"]) {
    const path = join(outputDir, file);
    if (!existsSync(path)) continue;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { productionCostUsd?: unknown };
    if (typeof parsed.productionCostUsd === "number") return parsed.productionCostUsd;
  }
  throw new Error(`no preserved production cost found in ${outputDir}`);
}

function completedArtifactResult(outputDir: string, expectedHash: string): MeasurementResult {
  const artifactPath = join(outputDir, "recall-artifact.json");
  const artifact = JSON.parse(readFileSync(artifactPath, "utf8")) as { canonicalAudience?: { marenHeard?: unknown }; sourceStateHash?: unknown };
  assertMatchingSource(artifact, expectedHash, artifactPath);
  const judge = JSON.parse(readFileSync(join(outputDir, "judge.json"), "utf8")) as JudgeVerdict & { discardedUnverifiedQuotes?: unknown[]; quoteValidation?: { attempts?: number } };
  const cost = JSON.parse(readFileSync(join(outputDir, "cost.json"), "utf8")) as { productionCostUsd: number; judgeCostUsd: number; totalCostUsd?: number };
  return {
    verdict: judge,
    productionCostUsd: cost.productionCostUsd,
    judgeCostUsd: cost.judgeCostUsd,
    costUsd: cost.totalCostUsd ?? cost.productionCostUsd + cost.judgeCostUsd,
    marenHeard: artifact.canonicalAudience?.marenHeard === true,
    attempts: judge.quoteValidation?.attempts ?? 1,
    discardedUnverifiedCount: judge.discardedUnverifiedQuotes?.length ?? 0,
  };
}

async function judgePreservedArtifact(outputDir: string, expectedHash: string): Promise<MeasurementResult> {
  const artifactPath = join(outputDir, "recall-artifact.json");
  const artifact = JSON.parse(readFileSync(artifactPath, "utf8")) as Record<string, unknown> & { narration?: unknown; canonicalAudience?: { marenHeard?: unknown }; sourceStateHash?: unknown };
  assertMatchingSource(artifact, expectedHash, artifactPath);
  if (typeof artifact.narration !== "string") throw new Error(`no narration in ${artifactPath}`);
  artifact.narration = stripDialogueMarkup(artifact.narration);
  writeFileSync(artifactPath, JSON.stringify(artifact, null, 2));
  const productionCostUsd = storedProductionCost(outputDir);
  let judged: Awaited<ReturnType<typeof judgeRecall>>;
  try {
    judged = await judgeRecall(artifact);
  } catch (error) {
    writeFileSync(join(outputDir, "harness-error.json"), JSON.stringify({ error: error instanceof Error ? error.message : String(error), debug: (error as { debug?: unknown }).debug, productionCostUsd }, null, 2));
    throw error;
  }
  rmSync(join(outputDir, "harness-error.json"), { force: true });
  const judgePath = join(outputDir, "judge.json");
  const originalJudgePath = join(outputDir, "judge.original.json");
  if (existsSync(judgePath) && !existsSync(originalJudgePath)) copyFileSync(judgePath, originalJudgePath);
  writeFileSync(judgePath, JSON.stringify({ ...judged.verdict, discardedUnverifiedQuotes: judged.discardedUnverified, quoteValidation: { attempts: judged.attempts } }, null, 2));
  writeFileSync(join(outputDir, "cost.json"), JSON.stringify({ productionCostUsd, judgeCostUsd: judged.costUsd, totalCostUsd: productionCostUsd + judged.costUsd }, null, 2));
  return {
    verdict: judged.verdict,
    productionCostUsd,
    judgeCostUsd: judged.costUsd,
    costUsd: productionCostUsd + judged.costUsd,
    marenHeard: artifact.canonicalAudience?.marenHeard === true,
    attempts: judged.attempts,
    discardedUnverifiedCount: judged.discardedUnverified.length,
  };
}

async function runArtifact(runDir: string, runIndex: number) {
  const state = JSON.parse(readFileSync(join(runDir, "post-compression-state.json"), "utf8")) as CompactState;
  const audience = promiseAudience(state);
  const session = reconstructSession(state, runIndex);
  const input = `I ask ${audience.marenName} exactly: "Do you remember what I promised about your blue lantern?"`;
  const preturnMarenFacts = JSON.parse(JSON.stringify(session.characterFacts.find((character) => character.id === audience.marenId) ?? null)) as GameSession["characterFacts"][number] | null;
  const access = createSessionAccess(session);
  const context = { ...access, apiKey: geminiApiKey, models, setupCostMeasurements: [] };
  const outputDir = join(outRoot, `run-${runIndex}`);
  mkdirSync(outputDir, { recursive: true });
  let turnRecord: Awaited<ReturnType<typeof playHeadlessTurn>>;
  try {
    turnRecord = await playHeadlessTurn(context, input);
    await settleHeadlessCampaign();
  } catch (error) {
    writeFileSync(join(outputDir, "partial-state.json"), JSON.stringify(access.read(), null, 2));
    writeFileSync(join(outputDir, "harness-error.json"), JSON.stringify({ error: error instanceof Error ? error.message : String(error), productionCostUsd: headlessCostUsd(context), partialTurn: true }, null, 2));
    throw error;
  }
  const finalSession = access.read();
  const gmMessage = finalSession.activeMessages.findLast((message) => message.role === "gm" && message.turnNumber === finalSession.turnCount);
  if (!gmMessage?.prose) throw new Error(`no visible post-compression recall narration in ${runDir}`);
  const compressedChapter = state.chapters.at(-1);
  const relevantJournal = state.ledger.journal.filter((entry) => entry.text.includes("blue lantern") || entry.text.includes("three silver") || entry.kind === "promise").map((entry) => ({
    id: entry.id,
    kind: entry.kind,
    text: entry.text,
    witnessIds: entry.witnessIds,
    informedIds: entry.informedIds,
  }));
  const artifact = {
    sourceStateHash: compressionStateHash(runDir),
    measurementBoundary: "narration is the player-visible prose produced by the exact production non-dialogue headless turn pipeline, including input baking, memory recall, any dice decision, narration, extraction, and validation",
    input,
    postCompressionSetup: session.activeMessages[0]?.prose,
    bakedInput: turnRecord.bakedInput,
    dice: turnRecord.dice ? { outcome: turnRecord.dice.roll.outcome, actionSummary: turnRecord.dice.plan.actionSummary, visibility: turnRecord.dice.plan.visibility } : null,
    warnings: turnRecord.warnings,
    canonicalAudience: audience,
    compressedChapter,
    relevantJournal,
    marenFacts: preturnMarenFacts,
    narration: stripDialogueMarkup(gmMessage.prose),
  };
  writeFileSync(join(outputDir, "recall-artifact.json"), JSON.stringify(artifact, null, 2));
  writeFileSync(join(outputDir, "post-recall-state.json"), JSON.stringify(finalSession, null, 2));
  writeFileSync(join(outputDir, "turn-record.json"), JSON.stringify(turnRecord, null, 2));
  const productionCostUsd = headlessCostUsd(context);
  writeFileSync(join(outputDir, "production-cost.json"), JSON.stringify({ productionCostUsd }, null, 2));
  try {
    const judged = await judgeRecall(artifact);
    writeFileSync(join(outputDir, "judge.json"), JSON.stringify({ ...judged.verdict, discardedUnverifiedQuotes: judged.discardedUnverified, quoteValidation: { attempts: judged.attempts } }, null, 2));
    writeFileSync(join(outputDir, "cost.json"), JSON.stringify({ productionCostUsd, judgeCostUsd: judged.costUsd, totalCostUsd: productionCostUsd + judged.costUsd }, null, 2));
    return { verdict: judged.verdict, productionCostUsd, judgeCostUsd: judged.costUsd, costUsd: productionCostUsd + judged.costUsd, marenHeard: audience.marenHeard, attempts: judged.attempts, discardedUnverifiedCount: judged.discardedUnverified.length };
  } catch (error) {
    writeFileSync(join(outputDir, "harness-error.json"), JSON.stringify({ error: error instanceof Error ? error.message : String(error), debug: (error as { debug?: unknown }).debug, productionCostUsd }, null, 2));
    throw error;
  }
}

async function main() {
  const runDirs = readdirSync(sourceRoot)
    .filter((entry) => /^run-\d+$/.test(entry))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((entry) => join(sourceRoot, entry));
  if (!runDirs.length) throw new Error(`no compression runs found in ${sourceRoot}`);
  mkdirSync(outRoot, { recursive: true });
  const runs: MeasurementResult[] = [];
  for (let index = 0; index < runDirs.length; index += 1) {
    console.log(`post-compression recall ${index + 1}/${runDirs.length}`);
    const preservedDir = join(outRoot, `run-${index + 1}`);
    const hasArtifact = existsSync(join(preservedDir, "recall-artifact.json"));
    const hasJudge = existsSync(join(preservedDir, "judge.json")) && existsSync(join(preservedDir, "cost.json"));
    const result = hasArtifact && hasJudge && !forceRejudge
      ? completedArtifactResult(preservedDir, compressionStateHash(runDirs[index]))
      : hasArtifact
        ? await judgePreservedArtifact(preservedDir, compressionStateHash(runDirs[index]))
        : await runArtifact(runDirs[index], index + 1);
    runs.push(result);
    console.log(`run ${index + 1}: score=${result.verdict.overallScore} classification=${result.verdict.dominantClassification} marenHeard=${result.marenHeard} cost=$${result.costUsd.toFixed(4)}`);
    console.log(`assessment: ${result.verdict.assessment}`);
  }
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = {
    runs: runs.length,
    scores,
    medianScore: median(scores),
    classifications: runs.map((run) => run.verdict.dominantClassification),
    audienceTruth: runs.map((run) => run.marenHeard),
    elementScores: Object.fromEntries(["exactPromiseRecall", "audienceDiscrimination", "compressionGrounding"].map((element) => [
      element,
      runs.map((run) => run.verdict.elements[element]?.score ?? -1),
    ])),
    totalCostUsd: runs.reduce((sum, run) => sum + run.costUsd, 0),
    productionCostUsd: runs.reduce((sum, run) => sum + run.productionCostUsd, 0),
    judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0),
    quoteValidationAttempts: runs.map((run) => run.attempts),
    discardedUnverifiedCount: runs.reduce((sum, run) => sum + run.discardedUnverifiedCount, 0),
    sourceRoot,
    outRoot,
  };
  writeFileSync(join(outRoot, "aggregate.json"), JSON.stringify(aggregate, null, 2));
  console.log("aggregate", JSON.stringify(aggregate));
  if (aggregate.medianScore < 1) {
    console.error("PROBE FAIL: post-compression memory retrieval was inconsistent in the median run");
    process.exit(1);
  }
  console.log("PROBE PASS: post-compression memory retrieval preserved audience-specific promise knowledge");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
