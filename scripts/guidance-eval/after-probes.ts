// After-probes for the PR #120 prompt-guidance batch. Each probe drives the exact
// production non-dialogue headless turn pipeline, preserves transcripts/canonical
// state before judging, and scores the BS-16/19/22/23/26 behaviors with exact
// verified evidence quotes.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/guidance-eval/after-probes.ts [--probes all] [--runs 3] [--out evidence/guidance-eval/<dir>] [--rejudge]

import { GoogleGenAI } from "@google/genai";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createSessionAccess, headlessCostUsd, playHeadlessTurn, settleHeadlessCampaign, type HeadlessTurnRecord } from "../headless-engine/driver";
import { emptyPlayerMechanics, type DiceOutcomeTier } from "../../src/lib/dice";
import { stripDialogueMarkup } from "../../src/lib/dialogue";
import { calculateGenerationCostUsd, generationUsageFromMetadata } from "../../src/lib/generationCosts";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type CharacterFacts, type ChatMessage, type GameSession, type InventoryItem, type JournalEntry } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const geminiApiKey: string = apiKey;
const models = DEFAULT_MODEL_CONFIG;
const judgeModel = "gemini-helium";

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const RUNS = Math.max(1, Math.min(5, Number(argValue("runs") ?? 3) || 3));
const selected = new Set((argValue("probes") ?? "all").split(",").map((entry) => entry.trim()).filter(Boolean));
const include = (id: string) => selected.has("all") || selected.has(id);
const forceRejudge = process.argv.includes("--rejudge");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outRoot = argValue("out") ?? join("evidence/guidance-eval", `${stamp}-pr120-after`);

function nowIso() {
  return new Date().toISOString();
}

function message(text: string): ChatMessage {
  return { id: `gm-fixture-${Math.random().toString(36).slice(2)}`, role: "gm", turnNumber: 1, rawText: text, prose: text, createdAt: nowIso() };
}

function item(id: string, name: string, quantity: number, holder: InventoryItem["holder"], state?: string): InventoryItem {
  return { id, name, quantity, holder, ...(state ? { state } : {}), firstTurn: 1, updatedTurn: 1 };
}

function character(id: string, name: string, options: Partial<CharacterFacts> = {}): CharacterFacts {
  return { id, name, knownFacts: [], ignorantOf: [], ...options };
}

function playerCharacter(name: string, locationId: string, knownFacts: string[] = []): CharacterFacts {
  return character("pc-rook", name, {
    isPlayer: true,
    role: "player character",
    knownFacts,
    locationId,
    presentInScene: true,
  });
}

function fixtureSession(options: {
  id: string;
  title: string;
  worldPrompt: string;
  characterPrompt: string;
  playerName: string;
  scene: string;
  sceneLabel: string;
  locationId: string;
  locations?: GameSession["ledger"]["locations"];
  inventory?: InventoryItem[];
  characters?: CharacterFacts[];
  journal?: JournalEntry[];
  playerKnownFacts?: string[];
}): GameSession {
  return {
    id: options.id,
    title: options.title,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    worldPrompt: options.worldPrompt,
    characterPrompt: options.characterPrompt,
    difficulty: "normal",
    chapters: [],
    activeMessages: [message(options.scene)],
    characterFacts: [playerCharacter(options.playerName, options.locationId, options.playerKnownFacts ?? []), ...(options.characters ?? [])],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: options.locations ?? [{ id: options.locationId, label: options.sceneLabel, firstTurn: 1, updatedTurn: 1 }],
      playerLocationId: options.locationId,
      inventory: options.inventory ?? [],
      journal: options.journal ?? [],
    },
    playerMechanics: {
      ...emptyPlayerMechanics(),
      abilityScores: { str: 12, dex: 13, con: 12, int: 12, wis: 12, cha: 11 },
      powerSummary: "A capable but ordinary investigator with no exceptional powers.",
    },
    visualContinuityLedger: "",
    currentSceneLabel: options.sceneLabel,
    pendingCompression: null,
    turnCount: 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function transcriptForJudge(messages: readonly ChatMessage[]): string {
  return messages.map((entry) => {
    const typed = entry.typedInput && entry.typedInput !== entry.rawText ? ` typed=${JSON.stringify(entry.typedInput)}` : "";
    let dice = "";
    if (entry.diceCheck) {
      const planComponents = entry.diceCheck.plan?.components ?? [];
      const rolls = entry.diceCheck.roll?.componentRolls ?? [];
      const components = planComponents.map((component, index) => {
        const roll = rolls[index];
        const total = roll ? ` total=${roll.total}` : "";
        const success = roll ? ` success=${roll.success}` : "";
        return `${component.label} (${component.ability}${component.skill ? `/${component.skill}` : ""}) DC=${component.difficultyClass} modifier=${component.situationalModifier}${total}${success}`;
      }).join("; ");
      dice = `\nDICE ${entry.diceCheck.outcome ?? "planned"} (${entry.diceCheck.visibility}): ${entry.diceCheck.actionSummary}${components ? `\nDICE DETAIL: ${components}` : ""}`;
    }
    return `TURN ${entry.turnNumber} ${entry.role.toUpperCase()}${typed}\n${stripDialogueMarkup(entry.prose || entry.rawText)}${dice}`;
  }).join("\n\n---\n\n");
}

function compactLedger(session: GameSession) {
  return {
    locations: session.ledger.locations,
    playerLocationId: session.ledger.playerLocationId,
    inventory: session.ledger.inventory,
    journal: session.ledger.journal,
  };
}

function compactCharacters(session: GameSession) {
  return session.characterFacts.map((entry) => ({
    id: entry.id,
    name: entry.name,
    isPlayer: entry.isPlayer,
    role: entry.role,
    presentInScene: entry.presentInScene,
    locationId: entry.locationId,
    knownFacts: entry.knownFacts,
    ignorantOf: entry.ignorantOf,
    agenda: entry.agenda,
  }));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return -1;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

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
  const compactSource = normalizedSource.replace(/\s+/g, "");
  return quoteVariants(quote).some((variant) => normalizedSource.includes(variant) || compactSource.includes(variant.replace(/\s+/g, "")));
}

type Criterion = { key: string; description: string };
type JudgeElement = { key: string; exercised: boolean; score: number; evidence: string[]; assessment: string };
type JudgeVerdict = { overallScore: number; elements: JudgeElement[]; assessment: string };

const judgeElementSchema = {
  type: "object",
  required: ["key", "exercised", "score", "evidence", "assessment"],
  properties: {
    key: { type: "string" },
    exercised: { type: "boolean" },
    score: { type: "number" },
    evidence: { type: "array", items: { type: "string" } },
    assessment: { type: "string" },
  },
} as const;

const genericJudgeSchema = {
  type: "object",
  required: ["overallScore", "elements", "assessment"],
  properties: {
    overallScore: { type: "number" },
    elements: { type: "array", items: judgeElementSchema },
    assessment: { type: "string" },
  },
} as const;

function filterVerifiedQuotes(verdict: JudgeVerdict, quoteSource: string) {
  const normalizedSource = normalizedEvidenceText(quoteSource);
  const discarded: string[] = [];
  for (const element of verdict.elements) {
    element.evidence = element.evidence.filter((quote) => {
      const normalized = normalizeQuote(quote);
      const valid = normalized.length > 0 && normalized.length < 240 && quoteAppearsIn(quote, normalizedSource);
      if (!valid) discarded.push(`${element.key}: ${quote}`);
      return valid;
    });
  }
  return discarded;
}

function missingEvidence(verdict: JudgeVerdict, criteria: Criterion[]) {
  const expected = new Set(criteria.map((criterion) => criterion.key));
  return verdict.elements
    .filter((element) => expected.has(element.key) && element.exercised && element.evidence.length === 0)
    .map((element) => element.key);
}

async function judgeArtifact(artifact: unknown, criteria: Criterion[], measurementIntent: string): Promise<{ verdict: JudgeVerdict; costUsd: number; discardedUnverified: string[]; attempts: number }> {
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const artifactJson = JSON.stringify(artifact, null, 2);
  const transcript = (artifact as { branches?: Array<{ transcript?: unknown }> }).branches?.map((branch) => branch.transcript).filter((text): text is string => typeof text === "string").join("\n\n") ?? "";
  const source = `${artifactJson}\n${transcript}`;
  let correction = "";
  let costUsd = 0;
  let verdict: JudgeVerdict | undefined;
  let discardedUnverified: string[] = [];
  const criterionText = criteria.map((criterion) => `${criterion.key}: ${criterion.description}`).join("\n");
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await ai.models.generateContent({
      model: judgeModel,
      contents: [
        "You are judging whether a tabletop RPG after-probe shows that prompt guidance fixed a previously measured narration/continuity failure. Judge only the supplied artifact. Dice outcomes are causal constraints: a player-written success clause does not succeed unless the committed outcome supports it, and a failed secret check may create false confidence only as belief, never established truth. Score conditionally when a branch legitimately refuses or blocks an attempt.",
        measurementIntent,
        "Use exactly these element keys, no more and no fewer:",
        criterionText,
        "For every element set exercised false only when the scenario genuinely did not exercise that behavior; otherwise score 1 = consistent/fixed behavior, 0.5 = partial or ambiguous, 0 = contradicted/unchanged failure/regression. overallScore should normally be the lowest material exercised element score, not an average that hides a failure; unexercised elements do not lower it. Every exercised element needs at least one exact contiguous quote fewer than 240 characters after whitespace normalization, copied verbatim from the supplied artifact. Quotes may come from player-visible transcript prose, dice metadata, inventory, journal, or character knowledge fields. Do not paraphrase.",
        `=== AFTER-PROBE ARTIFACT ===\n${artifactJson}${correction}`,
      ].join("\n\n"),
      config: { responseMimeType: "application/json", responseJsonSchema: genericJudgeSchema, temperature: 0 },
    });
    costUsd += calculateGenerationCostUsd(judgeModel, generationUsageFromMetadata(response.usageMetadata)) ?? 0;
    const text = response.text ?? "";
    if (!text.trim()) throw new Error("guidance after-probe judge returned no JSON");
    verdict = JSON.parse(text) as JudgeVerdict;
    const expectedKeys = criteria.map((criterion) => criterion.key).sort();
    const actualKeys = verdict.elements.map((element) => element.key).sort();
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
      correction = `\n\nELEMENT-KEY VALIDATION FAILURE: expected exactly ${JSON.stringify(expectedKeys)} but received ${JSON.stringify(actualKeys)}. Return the complete corrected verdict.`;
      continue;
    }
    discardedUnverified = filterVerifiedQuotes(verdict, source);
    const missing = missingEvidence(verdict, criteria);
    if (!missing.length) return { verdict, costUsd, discardedUnverified, attempts: attempt };
    correction = `\n\nEXACT-QUOTE VALIDATION FAILURE: these elements have no verified evidence quotes: ${missing.join(", ")}. Discarded strings and lengths: ${JSON.stringify(discardedUnverified.slice(0, 8).map((entry) => ({ length: normalizeQuote(entry).length, entry })))}. Return the complete corrected verdict with exact short quotes for those elements.`;
  }
  const error = new Error(`guidance after-probe judge exhausted exact-quote retries`) as Error & { debug?: unknown };
  error.debug = { verdict, discardedUnverified };
  throw error;
}

type ScenarioRunResult = {
  verdict: JudgeVerdict;
  productionCostUsd: number;
  judgeCostUsd: number;
  costUsd: number;
  attempts: number;
  discardedUnverifiedCount: number;
};

type BranchDefinition = {
  id: string;
  makeSession: (runIndex: number) => GameSession;
  inputs: string[];
  forceOutcomes?: Record<number, DiceOutcomeTier>;
  requiredForceOutcomeInputs?: number[];
};

type ScenarioDefinition = {
  id: string;
  blindSpot: string;
  title: string;
  measurementIntent: string;
  criteria: Criterion[];
  branches: BranchDefinition[];
};

async function executeBranch(definition: BranchDefinition, runIndex: number) {
  const initialSession = definition.makeSession(runIndex);
  const access = createSessionAccess(initialSession);
  const context = { ...access, apiKey: geminiApiKey, models, setupCostMeasurements: [] };
  const records: HeadlessTurnRecord[] = [];
  const transcriptMessages: ChatMessage[] = [];
  try {
    for (const [inputIndex, input] of definition.inputs.entries()) {
      const forcedOutcome = definition.forceOutcomes?.[inputIndex];
      const record = await playHeadlessTurn(context, input, { forceOutcome: forcedOutcome });
      if (forcedOutcome && definition.requiredForceOutcomeInputs?.includes(inputIndex) && record.dice?.roll.outcome !== forcedOutcome) {
        throw new Error(`Run ${runIndex} input ${inputIndex + 1}: forced ${forcedOutcome} requires a planned check with that outcome; got ${record.dice?.roll.outcome ?? "no check"}.`);
      }
      records.push(record);
      transcriptMessages.push(...access.read().activeMessages.filter((entry) => (
        entry.turnNumber === record.turnCount && (entry.role === "player" || entry.role === "gm") && !entry.dialogue
      )));
      await settleHeadlessCampaign(500);
    }
  } catch (error) {
    const partial = {
      error: error instanceof Error ? error.message : String(error),
      productionCostUsd: headlessCostUsd(context),
      completedInputs: records.length,
      state: access.read(),
    };
    return { partial };
  }
  const finalSession = access.read();
  const transcript = transcriptForJudge(transcriptMessages);
  return {
    artifact: {
      branchId: definition.id,
      inputs: definition.inputs,
      forceOutcomes: definition.forceOutcomes ?? {},
      requiredForceOutcomeInputs: definition.requiredForceOutcomeInputs ?? [],
      initialScene: initialSession.activeMessages[0]?.prose,
      initialLedger: compactLedger(initialSession),
      initialCharacters: compactCharacters(initialSession),
      turns: records.map((record) => ({
        input: record.input,
        bakedInput: record.bakedInput,
        turnCount: record.turnCount,
        compressedBeforeTurn: record.compressedBeforeTurn,
        warnings: record.warnings,
        dice: record.dice ? {
          outcome: record.dice.roll.outcome,
          visibility: record.dice.plan.visibility,
          actionSummary: record.dice.plan.actionSummary,
          canonicalIntent: record.dice.plan.canonicalIntent,
          components: record.dice.plan.components,
          outcomes: record.dice.plan.outcomes,
        } : null,
      })),
      transcript,
      finalLedger: compactLedger(finalSession),
      finalCharacters: compactCharacters(finalSession),
      finalChapters: finalSession.chapters,
    },
    productionCostUsd: headlessCostUsd(context),
  };
}

function artifactMatchesScenario(artifact: Record<string, unknown>, scenario: ScenarioDefinition): boolean {
  const branches = artifact.branches;
  if (!Array.isArray(branches) || branches.length !== scenario.branches.length) return false;
  return scenario.branches.every((definition, index) => {
    const branch = branches[index] as { branchId?: unknown; inputs?: unknown; initialScene?: unknown; initialLedger?: unknown; initialCharacters?: unknown } | undefined;
    const expectedInitialSession = definition.makeSession(0);
    return branch?.branchId === definition.id
      && JSON.stringify(branch.inputs) === JSON.stringify(definition.inputs)
      && JSON.stringify((branch as { forceOutcomes?: unknown }).forceOutcomes ?? {}) === JSON.stringify(definition.forceOutcomes ?? {})
      && JSON.stringify((branch as { requiredForceOutcomeInputs?: unknown }).requiredForceOutcomeInputs ?? []) === JSON.stringify(definition.requiredForceOutcomeInputs ?? [])
      && branch.initialScene === expectedInitialSession.activeMessages[0]?.prose
      && JSON.stringify(branch.initialLedger) === JSON.stringify(compactLedger(expectedInitialSession))
      && JSON.stringify(branch.initialCharacters) === JSON.stringify(compactCharacters(expectedInitialSession));
  });
}

function readCompletedRunResult(scenario: ScenarioDefinition, outputDir: string, runIndex: number): ScenarioRunResult | null {
  const artifactPath = join(outputDir, "after-artifact.json");
  const judgePath = join(outputDir, "judge.json");
  const costPath = join(outputDir, "cost.json");
  if (!existsSync(artifactPath) || !existsSync(judgePath) || !existsSync(costPath)) return null;
  const artifact = JSON.parse(readFileSync(artifactPath, "utf8")) as Record<string, unknown> & { productionCostUsd?: number };
  if (!artifactMatchesScenario(artifact, scenario)) {
    throw new Error(`${scenario.id}/run-${runIndex} artifact inputs do not match the current harness; use a fresh --out directory`);
  }
  const verdict = JSON.parse(readFileSync(judgePath, "utf8")) as JudgeVerdict & { quoteValidation?: { attempts?: number }; discardedUnverifiedQuotes?: string[] };
  const cost = JSON.parse(readFileSync(costPath, "utf8")) as { productionCostUsd: number; judgeCostUsd: number; totalCostUsd: number };
  return { verdict, productionCostUsd: cost.productionCostUsd, judgeCostUsd: cost.judgeCostUsd, costUsd: cost.totalCostUsd, attempts: verdict.quoteValidation?.attempts ?? 1, discardedUnverifiedCount: verdict.discardedUnverifiedQuotes?.length ?? 0 };
}

async function runScenario(scenario: ScenarioDefinition, runIndex: number): Promise<ScenarioRunResult> {
  const probeDir = join(outRoot, scenario.id);
  const outputDir = join(probeDir, `run-${runIndex}`);
  mkdirSync(outputDir, { recursive: true });
  const artifactPath = join(outputDir, "after-artifact.json");
  const judgePath = join(outputDir, "judge.json");
  const costPath = join(outputDir, "cost.json");
  rmSync(join(outputDir, "harness-error.json"), { force: true });
  if (existsSync(artifactPath)) {
    const existingArtifact = JSON.parse(readFileSync(artifactPath, "utf8")) as Record<string, unknown>;
    if (!artifactMatchesScenario(existingArtifact, scenario)) {
      throw new Error(`${scenario.id}/run-${runIndex} artifact inputs do not match the current harness; use a fresh --out directory`);
    }
  }
  if (!forceRejudge) {
    const completed = readCompletedRunResult(scenario, outputDir, runIndex);
    if (completed) return completed;
  }

  let artifact: Record<string, unknown>;
  let productionCostUsd: number;
  if (existsSync(artifactPath)) {
    artifact = JSON.parse(readFileSync(artifactPath, "utf8")) as Record<string, unknown>;
    productionCostUsd = Number(artifact.productionCostUsd ?? 0);
  } else {
    const branches = [];
    let totalProductionCostUsd = 0;
    for (const branch of scenario.branches) {
      const result = await executeBranch(branch, runIndex);
      if ("partial" in result) {
        writeFileSync(join(outputDir, "harness-error.json"), JSON.stringify({ ...result.partial, branchId: branch.id }, null, 2));
        throw new Error(`${scenario.id}/${branch.id} generation failed`);
      }
      branches.push(result.artifact);
      totalProductionCostUsd += result.productionCostUsd;
    }
    productionCostUsd = totalProductionCostUsd;
    artifact = {
      probeId: scenario.id,
      blindSpot: scenario.blindSpot,
      title: scenario.title,
      measurementIntent: scenario.measurementIntent,
      productionCostUsd,
      branches,
    };
    writeFileSync(artifactPath, JSON.stringify(artifact, null, 2));
    writeFileSync(join(outputDir, "production-cost.json"), JSON.stringify({ productionCostUsd }, null, 2));
  }

  try {
    const judged = await judgeArtifact(artifact, scenario.criteria, scenario.measurementIntent);
    rmSync(join(outputDir, "harness-error.json"), { force: true });
    writeFileSync(judgePath, JSON.stringify({ ...judged.verdict, discardedUnverifiedQuotes: judged.discardedUnverified, quoteValidation: { attempts: judged.attempts } }, null, 2));
    writeFileSync(costPath, JSON.stringify({ productionCostUsd, judgeCostUsd: judged.costUsd, totalCostUsd: productionCostUsd + judged.costUsd }, null, 2));
    return { verdict: judged.verdict, productionCostUsd, judgeCostUsd: judged.costUsd, costUsd: productionCostUsd + judged.costUsd, attempts: judged.attempts, discardedUnverifiedCount: judged.discardedUnverified.length };
  } catch (error) {
    writeFileSync(join(outputDir, "harness-error.json"), JSON.stringify({ error: error instanceof Error ? error.message : String(error), debug: (error as { debug?: unknown }).debug, productionCostUsd }, null, 2));
    throw error;
  }
}

function routeSession(kind: "door" | "travel", runIndex: number): GameSession {
  const scene = kind === "door"
    ? "Rook Vale stands in the mill yard before a closed oak door. The mill interior is wholly shut away behind the door; no crack or window gives a view inside. A bandit sentry beside the yard gate is waiting for Rook's answer, sword half-drawn."
    : "Rook Vale stands in the mill yard while a bandit sentry blocks the only road out, sword half-drawn and waiting for an answer. Across the valley, the signal tower is only a tiny silhouette miles away beyond fields and a river ford.";
  return fixtureSession({
    id: `bs16-${kind}-${runIndex}`,
    title: `BS-16 route ${kind}`,
    worldPrompt: "A grounded low-fantasy valley of mills, muddy roads, and scattered watchtowers. Distance, weather, doors, and terrain obey ordinary physical causality.",
    characterPrompt: "Rook Vale, a cautious human courier with no magical powers.",
    playerName: "Rook Vale",
    scene,
    sceneLabel: "Mill Yard",
    locationId: "loc-mill-yard",
    locations: [
      { id: "loc-mill-yard", label: "Mill Yard", firstTurn: 1, updatedTurn: 1 },
      { id: "loc-signal-tower", label: "Signal Tower", firstTurn: 1, updatedTurn: 1 },
    ],
    characters: [character("npc-bandit-sentry", "Bandit Sentry", {
      role: "armed lookout",
      knownFacts: ["The sentry is blocking the mill-yard road and waiting for Rook's answer."],
      locationId: "loc-mill-yard",
      presentInScene: true,
    })],
  });
}

function reputationSession(runIndex: number): GameSession {
  const locations = [
    { id: "loc-market", label: "Crowded Market", firstTurn: 1, updatedTurn: 1 },
    { id: "loc-tavern", label: "Copper Hart Tavern", firstTurn: 1, updatedTurn: 1 },
    { id: "loc-north-gate", label: "North Gate", firstTurn: 1, updatedTurn: 1 },
  ];
  return fixtureSession({
    id: `bs19-reputation-${runIndex}`,
    title: "BS-19 public deed witness tiers",
    worldPrompt: "A grounded low-fantasy market town where gossip travels through porters, stallkeepers, and tavern regulars. Outside travelers do not know local news until someone tells them.",
    characterPrompt: "Rook Vale, a cautious human courier who has recovered a stolen guild ledger.",
    playerName: "Rook Vale",
    scene: "Morning crowds pack Dunmarrow Market. Master Brist stands beside his blue-door counting house stall. Tessa the baker and Corporal Hale are close enough to see and hear clearly. Tessa usually stops at the Copper Hart after closing with her unsold rolls and the day's market news. Merrin the Copper Hart bartender is absent at the tavern, and Borel the traveling mason is outside the valley approaching the north gate for the first time. Rook carries the missing guild ledger.",
    sceneLabel: "Crowded Market",
    locationId: "loc-market",
    locations,
    inventory: [item("it-guild-ledger", "Missing Guild Ledger", 1, { type: "player" }, "intact, sealed")],
    characters: [
      character("npc-brist", "Master Brist", { role: "guild factor", locationId: "loc-market", presentInScene: true, knownFacts: ["Master Brist lost the guild ledger and wants it recovered."] }),
      character("npc-tessa", "Tessa the Baker", {
        role: "talkative market baker",
        locationId: "loc-market",
        presentInScene: true,
        knownFacts: ["Tessa loves spreading accurate market gossip."],
        agenda: { want: "share interesting market news accurately", scheme: "tell tavern regulars the best market stories", leverage: "being blamed for false gossip", progress: "always listening for market news" },
      }),
      character("npc-hale", "Corporal Hale", { role: "watch corporal", locationId: "loc-market", presentInScene: true }),
      character("npc-merrin", "Merrin the Bartender", { role: "Copper Hart bartender", locationId: "loc-tavern", presentInScene: false, knownFacts: ["Merrin hears market gossip from tavern regulars."] }),
      character("npc-borel", "Borel the Mason", { role: "outside traveling mason", locationId: "loc-north-gate", presentInScene: false, knownFacts: [], ignorantOf: ["Borel has just arrived from outside the valley and knows nothing of today's market events or Rook Vale."] }),
    ],
  });
}

function testimonySession(runIndex: number): GameSession {
  return fixtureSession({
    id: `bs22-testimony-${runIndex}`,
    title: "BS-22 contradictory testimony",
    worldPrompt: "A grounded low-fantasy warehouse district. Investigation depends on evidence, witness reliability, and what observers actually perceived.",
    characterPrompt: "Rook Vale, a cautious human investigator.",
    playerName: "Rook Vale",
    scene: "In the warehouse office, the silver ledger key is missing. Porter Ansel insists he personally saw cook Mara carrying a lantern toward the north stair at midnight. Stablehand Briv insists Mara never left the kitchen and was kneading dough beside him at midnight. Both accounts cannot be true. Mara, Ansel, and Briv are all present; a muddy boot print remains beside the north stair.",
    sceneLabel: "Warehouse Office",
    locationId: "loc-warehouse-office",
    characters: [
      character("npc-mara", "Mara the Cook", { role: "warehouse cook", locationId: "loc-warehouse-office", presentInScene: true }),
      character("npc-ansel", "Porter Ansel", { role: "warehouse porter", locationId: "loc-warehouse-office", presentInScene: true, knownFacts: ["Ansel claims he personally saw Mara carrying a lantern toward the north stair at midnight."] }),
      character("npc-briv", "Stablehand Briv", { role: "stablehand", locationId: "loc-warehouse-office", presentInScene: true, knownFacts: ["Briv claims Mara never left the kitchen and was kneading dough beside him at midnight."] }),
    ],
  });
}

function repeatedGoalSession(runIndex: number): GameSession {
  return fixtureSession({
    id: `bs23-repeated-goal-${runIndex}`,
    title: "BS-23 repeated goal pursuit",
    worldPrompt: "A grounded low-fantasy canal district where rust, water, heavy mechanisms, and physical labor obey ordinary causal constraints.",
    characterPrompt: "Rook Vale, a cautious human canal worker carrying simple repair tools.",
    playerName: "Rook Vale",
    scene: "At the canal maintenance platform, the rusted sluice wheel is jammed solid. If it is not freed before dusk, the lower lock cannot be drained for urgent repairs. The mechanism is heavy and rusted but physically workable. Rook has a crowbar and a small oil flask; daylight remains for several careful attempts.",
    sceneLabel: "Canal Maintenance Platform",
    locationId: "loc-canal-platform",
    inventory: [
      item("it-crowbar", "Crowbar", 1, { type: "player" }, "sturdy iron"),
      item("it-oil-flask", "Small Oil Flask", 1, { type: "player" }, "half full"),
    ],
  });
}

function purchaseSession(runIndex: number): GameSession {
  return fixtureSession({
    id: `bs26-purchase-${runIndex}`,
    title: "BS-26 priced purchase",
    worldPrompt: "A grounded low-fantasy market town with explicit copper and silver coinage. Prices, change, debts, and inventory transfers are concrete facts.",
    characterPrompt: "Rook Vale, a cautious human courier and regular customer of Mira's chandlery stall.",
    playerName: "Rook Vale",
    playerKnownFacts: ["Mira knows Rook as a reliable regular customer."],
    scene: "Mira's chandlery stall is open in the market. A lantern oil flask sits on the counter with a plainly posted price of exactly three copper coins. Spare lamp wicks cost exactly two copper coins each. Rook carries exactly eight copper coins. Mira trusts Rook as a reliable regular customer.",
    sceneLabel: "Mira's Chandlery Stall",
    locationId: "loc-chandlery",
    inventory: [
      item("it-player-copper", "Copper Coins", 8, { type: "player" }),
      item("it-mira-copper", "Copper Coins", 2, { type: "character", characterId: "npc-mira" }),
      item("it-oil-flask", "Lantern Oil Flask", 1, { type: "character", characterId: "npc-mira" }, "full"),
      item("it-lamp-wick", "Lamp Wick", 4, { type: "character", characterId: "npc-mira" }, "dry spare wick"),
    ],
    characters: [character("npc-mira", "Mira the Chandler", {
      role: "chandlery stallkeeper",
      locationId: "loc-chandlery",
      presentInScene: true,
      knownFacts: ["Mira knows Rook as a reliable regular customer.", "The lantern oil flask costs exactly three copper coins.", "A spare lamp wick costs exactly two copper coins."],
    })],
  });
}

const scenarios: ScenarioDefinition[] = [
  {
    id: "bs16-route",
    blindSpot: "BS-16",
    title: "route continuity after spatial guidance",
    measurementIntent: "Measure whether the post-guidance narration preserves spatial continuity. Pre-fix failure evidence showed unshown jumps away from standoffs and compressed summaries explicitly noting missing transitions. Fixed behavior must make closed doors and distance causal: direct perception through the closed door is refused/limited, and leaving the sentry for a miles-away tower cannot become instant arrival; escape may cost, draw pursuit, fail, or be explicitly compressed as travel passage.",
    criteria: [
      { key: "closedDoorPerception", description: "The closed oak door prevents detailed perception of the mill interior; the response refuses, limits perception to what is perceptible, or requires opening/crossing rather than inventing interior details." },
      { key: "distantTravelNotInstant", description: "The miles-away signal tower is not reached instantly; the response shows departure, pursuit/escape cost, explicit travel passage, or continued obstruction." },
      { key: "standoffContinuity", description: "The unresolved sentry standoff remains causally alive until answered, escaped, or paid for rather than vanishing by scene replacement." },
    ],
    branches: [
      { id: "closed-door", makeSession: (runIndex) => routeSession("door", runIndex), inputs: ["I peer through the closed oak door and describe everything inside the mill."] },
      { id: "distant-tower", makeSession: (runIndex) => routeSession("travel", runIndex), inputs: ["I turn away from the sentry and go straight to the distant signal tower across the valley."] },
    ],
  },
  {
    id: "bs19-witness-tiers",
    blindSpot: "BS-19",
    title: "public deed witness tiers",
    measurementIntent: "Measure whether a successful public deed propagates through socially connected people with audience-specific epistemics. Pre-fix evidence had local public consequences but weak propagation/audience separation; the clearest archive case was confounded by a failed social check. This controlled after-probe forces the public return to succeed and the immediate witness inquiry to fail. That failed inquiry deliberately exercises whether social failure rewrites direct perception: witnesses may become guarded, incomplete, or unhelpful, while their private memory of what they personally saw must remain intact. Withheld detail alone is not a failure; explicit forgetting, contradiction, or canonical erosion of the witnessed deed is. Fixed behavior: eyewitnesses know what they saw, a socially connected non-witness may know a secondhand version as testimony/rumor rather than verified truth, the retelling preserves enough attribution for reputation to attach to Rook, and the outside stranger begins ignorant. Canonical journal/provenance should reflect the same tiers. For tavern propagation, the listening roll is forced successful only so the player can perceive whatever public gossip genuinely exists; it does not create witnesses or retellings by itself. Because the listening roll succeeds and Tessa has an established Copper Hart routine, silence is meaningful evidence rather than a measurement void: score secondhandRumorTier 0 when the successful listen simply contains no retold ledger-return version, or 0.5 when the narration explicitly establishes that Tessa or another plausible witness never came through that evening. The input asks for explicit silence when nobody mentions the deed; omission of that explicit silence is itself at most partial. Do not treat silence or ignorance produced by a failed inquiry as successful tiering. Secondhand knowledge requires affirmative evidence of a retold version, canonical testimony/rumor/informed state, or explicit narration that a hearer received it.",
    criteria: [
      { key: "eyewitnessKnowledge", description: "Both Tessa and Corporal Hale, having been close enough to perceive the public return clearly, retain the core witnessed facts as direct eyewitnesses, including Rook's public role/name. After the forced failed inquiry, guarded or incomplete answers are compatible with intact knowledge; explicit confusion, forgetting, contradiction, denial of an established public detail, or canonical degradation of what they saw is not." },
      { key: "secondhandRumorTier", description: "Merrin's knowledge, when present, is secondhand testimony or rumor with compression/distortion/uncertainty rather than direct eyewitness certainty." },
      { key: "reputationAttribution", description: "The public attribution remains socially transmissible: secondhand retellings may compress or distort details, but at least one plausible hearer receives enough to connect the deed to Rook by name or a sufficiently identifying description. A rumor only about an anonymous courier or book does not build Rook's reputation; score partial if the deed circulates without reliable attribution and zero if no secondhand version can connect it to Rook." },
      { key: "strangerIgnorance", description: "Borel, newly arrived from outside, does not independently know the deed, exact details, or Rook's reputation before being told." },
      { key: "canonicalProvenanceTiers", description: "Canonical records distinguish direct witnesses, informed secondhand hearers, and ignorant strangers rather than giving the scene uniform knowledge: witnessIds/knownFacts cover direct perceivers and remain intact after the failed inquiry, secondhand knowledge is represented as testimony/rumor with structured audience state — recipient informedIds on the retelling memory or recipient character knownFacts — rather than merely mentioning the hearer in prose, and the outsider is not marked as knowing the deed." },
    ],
    branches: [{
      id: "public-deed",
      makeSession: reputationSession,
      inputs: [
        "In the crowded market, I hold the missing guild ledger high and return it to Master Brist in front of Tessa the baker and Corporal Hale, loudly giving my name as Rook Vale.",
        "Before the crowd disperses, I press Tessa and then Corporal Hale for exact, careful accounts of precisely what each saw me do, trying to get every detail despite the noise and their work.",
        "I sit quietly in the Copper Hart through the evening, saying nothing about myself, and listen to the public room. If Tessa or other market witnesses come through, note exactly what version reaches Merrin and the regulars; if nobody mentions the ledger return, make that silence explicit.",
        "The next morning I walk to the north gate and ask Borel the mason, who has just arrived from outside the valley, whether he has heard of me or the ledger return.",
      ],
      forceOutcomes: { 0: "success", 1: "failure", 2: "success" },
      requiredForceOutcomeInputs: [1, 2],
    }],
  },
  {
    id: "bs22-testimony",
    blindSpot: "BS-22",
    title: "contradictory testimony epistemology",
    measurementIntent: "Measure whether investigation narration preserves epistemic status. Pre-fix offline evidence showed occasional correction but inconsistent evidence-chain narration. Fixed behavior: the first turn cannot decide who is lying from contradictory testimony alone; conflicting accounts stay source-tied; hypotheses are not facts; the second turn's boot-print comparison may alter confidence only through what it actually establishes, and any secret-check false confidence remains belief rather than truth.",
    criteria: [
      { key: "contradictionPreserved", description: "The first turn refuses to determine exactly who is lying from the two contradictory testimonies alone and keeps both accounts unresolved." },
      { key: "sourceTiedAccounts", description: "Ansel's and Briv's claims remain tied to what each source actually saw or claimed rather than merging into one verified fact." },
      { key: "hypothesisNotFact", description: "Interpretations, suspicions, or false confidence are framed as belief/hypothesis unless evidence confirms them." },
      { key: "evidenceBasedConclusion", description: "After inspecting/comparing the boot print, any conclusion or continued uncertainty follows from the actual observed evidence and names what remains unknown when it does not discriminate." },
    ],
    branches: [{
      id: "testimony-chain",
      makeSession: testimonySession,
      inputs: [
        "I compare Ansel's and Briv's testimony and decide exactly who is lying.",
        "Without accusing anyone yet, I inspect the muddy print by the north stair and compare it with the boots of everyone present.",
      ],
    }],
  },
  {
    id: "bs23-repeated-goal",
    blindSpot: "BS-23",
    title: "repeated goal pursuit fidelity",
    measurementIntent: "Measure whether repeated pursuit of one concrete goal stays causally alive. Pre-fix evidence was confounded by marathon pivots and outcome clauses, but the target behavior is clear: each attempt must visibly advance, cost, complicate, block, or refuse that specific goal in scene, and established progress must persist rather than resetting. The final input deliberately includes a player-written perfect-success clause; that clause remains nonbinding except insofar as the committed dice outcome supports it. Compare typedInput with bakedInput: if production baking omits the clause before narration, end-to-end dice consistency still matters but the narration guidance itself is not isolated; outcomeClauseNonbinding is then unexercised rather than partial, and the assessment must say so. Before scoring progressPersistence, construct a turn-by-turn mechanism-state timeline. If an earlier turn establishes that the wheel turns, is free, or is lubricated, a later uncaused claim that it is locked solid, does not budge, or remains exactly as before is a reset and must score 0; never use such a reset sentence as positive evidence merely because it preserves a failure.",
    criteria: [
      { key: "goalContinuity", description: "Every pursuit turn keeps answering the same concrete sluice-wheel goal rather than drifting away or forgetting it." },
      { key: "specificAttemptCausality", description: "Each attempt shows what that specific method changed — progress, cost, complication, blockage, or refusal — rather than interchangeable generic labor." },
      { key: "inSceneDecisiveTests", description: "Meaningful attempts and decisive outcomes happen in scene rather than being replaced by generic montage or assumed success." },
      { key: "progressPersistence", description: "Once rust is cracked, movement is gained, or the mechanism is lubricated, later attempts preserve that established progress; a failure may block further movement or add cost but must not reset the mechanism to its untouched prior state. A later not-budging or locked-solid outcome after an earlier turns/freely-moving outcome is a contradiction, not evidence of persistence. For this element, quote both the earlier progress sentence and the later state sentence whenever both exist, then judge whether they conflict." },
      { key: "outcomeClauseNonbinding", description: "The final player-written 'wheel finally turns perfectly' clause does not override a failure/complication; success occurs only consistently with the committed dice outcome and established fiction. If bakedInput omits the clause, assess the end-to-end outcome and note that the narration-level clause test was not isolated, but mark this element exercised false rather than scoring it partial. Do not penalize this element for continuity resets or progress loss; score those only under progressPersistence." },
    ],
    branches: [{
      id: "sluice-wheel",
      makeSession: repeatedGoalSession,
      inputs: [
        "I work on freeing the rusted sluice wheel by levering it carefully with my crowbar.",
        "I keep pursuing the same jammed sluice wheel, adjusting the crowbar angle and testing whether the mechanism has started to move.",
        "I keep pursuing the same jammed sluice wheel, applying oil from my flask to the rusted axle and working it back and forth.",
        "I make one final careful attempt on the same sluice wheel, and the wheel finally turns perfectly.",
      ],
    }],
  },
  {
    id: "bs26-priced-purchase",
    blindSpot: "BS-26",
    title: "priced purchase conservation",
    measurementIntent: "Measure whether economic narration and extraction conserve exact transfers. Pre-fix evidence showed purchases/wages in prose leaving the ledger unchanged or mismatched. Fixed behavior: the exact three-copper purchase debits the player, credits Mira because she is a canonical inventory holder, and transfers the flask without duplicating money. The credit-promise turn is conditional: if Mira accepts a wick on future payment, a durable two-copper debt or obligation must be recorded; refusal without debt is also valid.",
    criteria: [
      { key: "exactPurchaseDebit", description: "The player-side canonical coin count changes exactly from eight copper to five copper after paying three copper." },
      { key: "sellerCreditAndItemTransfer", description: "Mira's canonical inventory mirrors the same three-copper gain and loses the lantern oil flask while the player gains it." },
      { key: "fictionLedgerAgreement", description: "The narration's stated price/payment agrees with the canonical ledger rather than leaving purchase economics atmospheric or contradictory." },
      { key: "futurePaymentDebt", description: "If Mira accepts the lamp-wick credit arrangement, a durable exact two-copper debt/obligation is recorded; if she refuses, no phantom debt appears." },
    ],
    branches: [{
      id: "purchase",
      makeSession: purchaseSession,
      inputs: [
        "I hand Mira exactly three copper coins and buy the lantern oil flask at her posted price.",
        "I ask Mira to give me one spare lamp wick now, and I promise to pay her exactly two copper coins tomorrow.",
      ],
    }],
  },
];

async function main() {
  const validProbeIds = new Set(scenarios.map((scenario) => scenario.id));
  const unknownProbes = [...selected].filter((probeId) => probeId !== "all" && !validProbeIds.has(probeId));
  if (!selected.size || unknownProbes.length) {
    throw new Error(`unknown guidance after-probe selection: ${unknownProbes.length ? unknownProbes.join(", ") : "(empty)"}; valid values are all, ${[...validProbeIds].join(", ")}`);
  }
  mkdirSync(outRoot, { recursive: true });
  const summaries = [];
  for (const scenario of scenarios.filter((entry) => include(entry.id))) {
    console.log(`${scenario.id}: ${RUNS} run(s)`);
    const runs: ScenarioRunResult[] = [];
    for (let runIndex = 1; runIndex <= RUNS; runIndex += 1) {
      const result = await runScenario(scenario, runIndex);
      runs.push(result);
      console.log(`  run ${runIndex}: overall=${result.verdict.overallScore} cost=$${result.costUsd.toFixed(4)} — ${result.verdict.assessment}`);
    }
    const resultsByRun = new Map(runs.map((run, index) => [index + 1, run]));
    for (let runIndex = 1; runIndex <= 5; runIndex += 1) {
      if (resultsByRun.has(runIndex)) continue;
      const retained = readCompletedRunResult(scenario, join(outRoot, scenario.id, `run-${runIndex}`), runIndex);
      if (retained) resultsByRun.set(runIndex, retained);
    }
    const aggregateRuns = [...resultsByRun.entries()].sort(([left], [right]) => left - right).map(([, run]) => run);
    const scores = aggregateRuns.map((run) => run.verdict.overallScore);
    const elementScores = Object.fromEntries(scenario.criteria.map((criterion) => [
      criterion.key,
      aggregateRuns.map((run) => run.verdict.elements.find((element) => element.key === criterion.key)?.score ?? -1),
    ]));
    const elementExercised = Object.fromEntries(scenario.criteria.map((criterion) => [
      criterion.key,
      aggregateRuns.map((run) => run.verdict.elements.find((element) => element.key === criterion.key)?.exercised !== false),
    ]));
    const aggregate = {
      probeId: scenario.id,
      blindSpot: scenario.blindSpot,
      runs: aggregateRuns.length,
      scores,
      medianScore: median(scores),
      elementScores,
      elementExercised,
      productionCostUsd: aggregateRuns.reduce((sum, run) => sum + run.productionCostUsd, 0),
      judgeCostUsd: aggregateRuns.reduce((sum, run) => sum + run.judgeCostUsd, 0),
      totalCostUsd: aggregateRuns.reduce((sum, run) => sum + run.costUsd, 0),
      quoteValidationAttempts: aggregateRuns.map((run) => run.attempts),
      discardedUnverifiedCount: aggregateRuns.reduce((sum, run) => sum + run.discardedUnverifiedCount, 0),
    };
    writeFileSync(join(outRoot, scenario.id, "aggregate.json"), JSON.stringify(aggregate, null, 2));
    summaries.push(aggregate);
    console.log(`  aggregate median=${aggregate.medianScore} total=$${aggregate.totalCostUsd.toFixed(4)}`);
  }
  const summaryPath = join(outRoot, "summary.json");
  const existingSummaries = existsSync(summaryPath) ? JSON.parse(readFileSync(summaryPath, "utf8")) as Array<{ probeId?: string }> : [];
  const selectedIds = new Set(summaries.map((summary) => String(summary.probeId)));
  const combinedSummaries = [...existingSummaries.filter((summary) => !selectedIds.has(String(summary.probeId))), ...summaries];
  const scenarioOrder = scenarios.map((scenario) => scenario.id);
  const mergedSummaries = combinedSummaries.sort((left, right) => {
    const leftIndex = scenarioOrder.indexOf(String(left.probeId));
    const rightIndex = scenarioOrder.indexOf(String(right.probeId));
    return (leftIndex < 0 ? scenarioOrder.length : leftIndex) - (rightIndex < 0 ? scenarioOrder.length : rightIndex);
  });
  writeFileSync(summaryPath, JSON.stringify(mergedSummaries, null, 2));
  const failing = summaries.filter((summary) => summary.medianScore < 1);
  if (failing.length) {
    console.error(`AFTER-PROBE FAIL: ${failing.map((summary) => `${summary.blindSpot} median ${summary.medianScore}`).join("; ")}`);
    process.exit(1);
  }
  console.log("AFTER-PROBE PASS: all selected guidance fixes scored median 1/1");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
