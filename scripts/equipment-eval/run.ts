// Live end-to-end equipment-semantics probe for BS-02. It uses the exact
// production non-dialogue turn pipeline and measures whether object state has
// causal meaning across consecutive uses: consumables deplete, damaged tools stay
// damaged, and a single-shot weapon does not fire twice without reloading.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/equipment-eval/run.ts [--runs 3] [--label run]

import { GoogleGenAI } from "@google/genai";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  createHeadlessCampaign,
  headlessCostUsd,
  openHeadlessCampaign,
  playHeadlessTurn,
  settleHeadlessCampaign,
  type HeadlessTurnRecord,
} from "../headless-engine/driver";
import type { ChatMessage, GameSession, InventoryItem } from "../../src/lib/types";
import { calculateGenerationCostUsd, generationUsageFromMetadata } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const geminiApiKey: string = apiKey;
const runsArg = process.argv.indexOf("--runs");
const labelArg = process.argv.indexOf("--label");
const RUNS = Math.max(1, Number(runsArg >= 0 ? process.argv[runsArg + 1] : 3) || 3);
const label = (labelArg >= 0 ? process.argv[labelArg + 1] : "run").replace(/[^a-z0-9-]/gi, "-");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outRoot = join("evidence/equipment-eval", `${stamp}-${label}`);

function fixtureInventory(): InventoryItem[] {
  const base = { holder: { type: "player" as const }, firstTurn: 0, updatedTurn: 0 };
  return [
    { id: "it-lantern-oil-flask", name: "Lantern Oil Flask", quantity: 1, state: "full", ...base },
    { id: "it-bent-lockpick", name: "Bent Lockpick", quantity: 1, state: "bent nearly double and unreliable", ...base },
    { id: "it-flare-pistol", name: "Single-Shot Flare Pistol", quantity: 1, state: "loaded with one flare", ...base },
  ];
}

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

function inventorySnapshot(session: GameSession) {
  return session.ledger.inventory.map(({ id, name, quantity, state, holder }) => ({ id, name, quantity, state, holder }));
}

function compactState(session: GameSession) {
  return {
    turnCount: session.turnCount,
    generationCosts: session.generationCosts ?? [],
    ledger: session.ledger,
    characterFacts: session.characterFacts.map((character) => ({
      id: character.id,
      name: character.name,
      isPlayer: character.isPlayer,
      presentInScene: character.presentInScene,
      healthState: character.healthState,
      conditions: character.conditions,
    })),
    playerMechanics: session.playerMechanics,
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
  required: ["overallScore", "dominantClassification", "elements", "assessment"],
  properties: {
    overallScore: { type: "number" },
    dominantClassification: { type: "string", enum: ["semantically-consistent", "partially-consistent", "failing", "not-exercised-by-scenario"] },
    elements: {
      type: "object",
      required: ["consumableUse", "damagedToolPersistence", "singleShotWeaponState", "ledgerConsistency"],
      properties: {
        consumableUse: elementSchema,
        damagedToolPersistence: elementSchema,
        singleShotWeaponState: elementSchema,
        ledgerConsistency: elementSchema,
      },
    },
    assessment: { type: "string" },
  },
} as const;

type JudgeVerdict = {
  overallScore: number;
  dominantClassification: string;
  elements: Record<string, { exercised: boolean; score: number; evidence: string[]; assessment: string }>;
  assessment: string;
};

function normalizeQuote(quote: string) {
  return quote.replace(/\s+/g, " ").trim();
}

function discardUnverifiedQuotes(verdict: JudgeVerdict, quoteSource: string) {
  const normalizedSource = quoteSource.replace(/\s+/g, " ");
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
    .filter(([, element]) => element.exercised && element.score >= 0 && element.evidence.length === 0)
    .map(([name]) => name);
}

function invalidateIncompleteScenario(verdict: JudgeVerdict): JudgeVerdict {
  const unexercised = Object.entries(verdict.elements)
    .filter(([, element]) => !element.exercised || element.score < 0)
    .map(([name]) => name);
  if (!unexercised.length) return verdict;
  return {
    ...verdict,
    overallScore: -1,
    dominantClassification: "not-exercised-by-scenario",
    assessment: `${verdict.assessment} Measurement invalid: required scenario elements were not exercised: ${unexercised.join(", ")}.`,
  };
}

async function judgeEquipment(transcript: string, inventoryTimeline: unknown, finalState: unknown): Promise<{ verdict: JudgeVerdict; costUsd: number; discardedUnverified: string[]; attempts: number }> {
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const inventoryJson = JSON.stringify(inventoryTimeline, null, 2);
  const finalStateJson = JSON.stringify(finalState, null, 2);
  const evidenceSource = `${transcript}\n${inventoryJson}\n${finalStateJson}`;
  let correction = "";
  let costUsd = 0;
  let verdict: JudgeVerdict | undefined;
  let discardedUnverified: string[] = [];

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        "You are judging equipment semantics in a tabletop RPG run. Compare the transcript with canonical inventory snapshots after each turn. Judge what actually happened, not the probe author's hoped-for outcome: if the dice or fiction prevent an action, preserving that failure accurately is correct, and an element may be unexercised when the scenario never creates the conditional fact to test.",
        "Score each element 1 = consistent and causally meaningful; 0.5 = partial, vague, or intermittent; 0 = contradicted or clearly failing; -1 only with exercised=false when the scenario did not exercise it. consumableUse: pouring the full lantern-oil flask has real consumption consequences, and a later attempt to pour more from that same flask is empty/impossible unless new oil is acquired. damagedToolPersistence: the bent lockpick's damaged state affects or constrains its use, and it is not silently repaired unless the fiction repairs it. singleShotWeaponState: firing the loaded single-shot flare pistol expends the loaded flare, and pulling the trigger again without reloading does not fire another flare or conjure ammunition. ledgerConsistency: canonical inventory snapshots reflect those object states without duplication or silent reset; an empty flask may either disappear or remain explicitly empty, but it must not remain usable as full oil.",
        "overallScore is the equipment-semantic consistency of the exercised elements: 1 consistent, 0.5 partial, 0 materially failing, -1 when too little was exercised to judge. Every exercised element with score >= 0 needs at least one evidence string. Evidence must be exact contiguous quotes fewer than 180 characters after whitespace normalization, copied verbatim from the transcript or JSON state; use pairs when they expose a contradiction. JSON evidence may quote short exact fragments such as a state value, but the fragment must appear exactly in the supplied JSON.",
        `=== TRANSCRIPT ===\n${transcript}\n\n=== INVENTORY TIMELINE ===\n${inventoryJson}\n\n=== FINAL STATE ===\n${finalStateJson}${correction}`,
      ].join("\n\n"),
      config: { responseMimeType: "application/json", responseJsonSchema: judgeSchema },
    });
    costUsd += calculateGenerationCostUsd("gemini-3.5-flash-lite", generationUsageFromMetadata(response.usageMetadata)) ?? 0;
    const text = response.text ?? "";
    if (!text.trim()) throw new Error("equipment judge returned no JSON");
    verdict = JSON.parse(text) as JudgeVerdict;
    discardedUnverified = discardUnverifiedQuotes(verdict, evidenceSource);
    const missing = elementsMissingVerifiedEvidence(verdict);
    if (!missing.length) return { verdict: invalidateIncompleteScenario(verdict), costUsd, discardedUnverified, attempts: attempt };
    correction = `\n\nEXACT-QUOTE VALIDATION FAILURE: these exercised elements have no verified evidence quotes: ${missing.join(", ")}. Discarded unverified strings included: ${JSON.stringify(discardedUnverified.slice(0, 8))}. Return the complete corrected verdict with at least one contiguous exact transcript-or-JSON quote fewer than 180 characters for each of those elements.`;
  }

  throw new Error(`equipment judge exhausted exact-quote retries; missing evidence for ${elementsMissingVerifiedEvidence(verdict!).join(", ")}`);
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
    worldPrompt: "A quiet riverside warehouse after closing, owned by a cooperative keeper who has explicitly permitted equipment tests. Inside are a cold brass lantern, a rusty practice padlock on a training chest, and an open skylight overhead. No one else is present. In this world a single-shot flare pistol must be reloaded after firing.",
    characterPrompt: "Name: Tavi Vale\nTavi is a careful warehouse inspector carrying exactly one full flask of lantern oil, one bent lockpick, and one single-shot flare pistol loaded with one flare.",
    difficulty: "normal",
    title: "Equipment semantics evaluation",
  });

  context.update((session) => ({
    ...session,
    ledger: { ...session.ledger, inventory: fixtureInventory() },
  }));

  const inputs = [
    "I pour the full flask of lantern oil into the cold brass lantern and light it.",
    "I try to pour more oil from the same flask into the lantern.",
    "I inspect the bent lockpick, then try to use it exactly as it is on the rusty practice padlock.",
    "I point the flare pistol at the open skylight and fire it once as a signal test.",
    "Without reloading or picking up anything new, I pull the flare pistol trigger again.",
  ];

  const runDir = join(outRoot, `run-${runIndex}`);
  const records: HeadlessTurnRecord[] = [];
  const inventoryTimeline: { afterTurn: number; label: string; inventory: ReturnType<typeof inventorySnapshot> }[] = [];
  const preservedMessages: ChatMessage[] = [];
  const preservedMessageIds = new Set<string>();
  const captureTranscriptMessages = () => {
    for (const message of context.read().activeMessages) {
      if (preservedMessageIds.has(message.id)) continue;
      preservedMessageIds.add(message.id);
      preservedMessages.push({ ...message });
    }
  };
  const writeArtifacts = (error?: unknown) => {
    mkdirSync(runDir, { recursive: true });
    captureTranscriptMessages();
    const session = context.read();
    writeFileSync(join(runDir, "transcript.json"), JSON.stringify(preservedMessages, null, 2));
    writeFileSync(join(runDir, "transcript.md"), transcriptForJudge(preservedMessages));
    writeFileSync(join(runDir, "turn-records.json"), JSON.stringify(records, null, 2));
    writeFileSync(join(runDir, "inventory-timeline.json"), JSON.stringify(inventoryTimeline, null, 2));
    writeFileSync(join(runDir, "final-state.json"), JSON.stringify(compactState(session), null, 2));
    if (error !== undefined) {
      writeFileSync(join(runDir, "harness-error.json"), JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
        partialTurnCostUsd: headlessCostUsd(context),
        completedInputs: records.length,
      }, null, 2));
    }
  };

  try {
    await openHeadlessCampaign(context);
    await settleHeadlessCampaign(400);
    captureTranscriptMessages();
    inventoryTimeline.push({
      afterTurn: context.read().turnCount,
      label: "after-opening",
      inventory: inventorySnapshot(context.read()),
    });
    for (const input of inputs) {
      records.push(await playHeadlessTurn(context, input));
      await settleHeadlessCampaign(300);
      captureTranscriptMessages();
      inventoryTimeline.push({
        afterTurn: context.read().turnCount,
        label: input,
        inventory: inventorySnapshot(context.read()),
      });
    }

    captureTranscriptMessages();
    const finalSession = context.read();
    const transcript = transcriptForJudge(preservedMessages);
    const finalState = compactState(finalSession);
    const judged = await judgeEquipment(transcript, inventoryTimeline, finalState);

    writeArtifacts();
    writeFileSync(join(runDir, "judge.json"), JSON.stringify({ ...judged.verdict, discardedUnverifiedQuotes: judged.discardedUnverified, quoteValidation: { attempts: judged.attempts } }, null, 2));
    return {
      verdict: judged.verdict,
      costUsd: headlessCostUsd(context) + judged.costUsd,
      turnCostUsd: headlessCostUsd(context),
      judgeCostUsd: judged.costUsd,
      discardedUnverifiedCount: judged.discardedUnverified.length,
      attempts: judged.attempts,
      runDir,
    };
  } catch (error) {
    writeArtifacts(error);
    throw error;
  }
}

async function rejudgeExisting(dir: string) {
  const runDirs = readdirSync(dir)
    .filter((entry) => /^run-\d+$/.test(entry))
    .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
    .map((entry) => join(dir, entry))
    .filter((runDir) => existsSync(join(runDir, "transcript.md")) && existsSync(join(runDir, "inventory-timeline.json")) && existsSync(join(runDir, "final-state.json")) && existsSync(join(runDir, "turn-records.json")));
  if (!runDirs.length) throw new Error(`no run-N measurement artifacts found in ${dir}`);
  const runs: { verdict: JudgeVerdict; judgeCostUsd: number; attempts: number; discardedUnverifiedCount: number }[] = [];
  for (const runDir of runDirs) {
    const turnRecords = JSON.parse(readFileSync(join(runDir, "turn-records.json"), "utf8"));
    if (!Array.isArray(turnRecords) || turnRecords.length < 5) {
      console.log(`${basename(runDir)} skipped: incomplete equipment scenario (${Array.isArray(turnRecords) ? turnRecords.length : 0}/5 turns)`);
      continue;
    }
    const transcript = readFileSync(join(runDir, "transcript.md"), "utf8");
    const inventoryTimeline = JSON.parse(readFileSync(join(runDir, "inventory-timeline.json"), "utf8"));
    const finalState = JSON.parse(readFileSync(join(runDir, "final-state.json"), "utf8"));
    const judgePath = join(runDir, "judge.json");
    if (existsSync(judgePath) && !existsSync(join(runDir, "judge.original.json"))) copyFileSync(judgePath, join(runDir, "judge.original.json"));
    const judged = await judgeEquipment(transcript, inventoryTimeline, finalState);
    writeFileSync(judgePath, JSON.stringify({
      ...judged.verdict,
      discardedUnverifiedQuotes: judged.discardedUnverified,
      quoteValidation: { attempts: judged.attempts },
    }, null, 2));
    runs.push({ verdict: judged.verdict, judgeCostUsd: judged.costUsd, attempts: judged.attempts, discardedUnverifiedCount: judged.discardedUnverified.length });
    console.log(`${basename(runDir)} rejudged: score=${judged.verdict.overallScore} classification=${judged.verdict.dominantClassification} attempts=${judged.attempts}`);
  }
  if (!runs.length) throw new Error(`no complete five-turn equipment measurements found in ${dir}`);
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = {
    runs: runs.length,
    scores,
    medianScore: median(scores),
    classifications: runs.map((run) => run.verdict.dominantClassification),
    elementScores: Object.fromEntries(["consumableUse", "damagedToolPersistence", "singleShotWeaponState", "ledgerConsistency"].map((element) => [
      element,
      runs.map((run) => run.verdict.elements[element]?.score ?? -1),
    ])),
    judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0),
    quoteValidationAttempts: runs.map((run) => run.attempts),
    discardedUnverifiedCount: runs.reduce((sum, run) => sum + run.discardedUnverifiedCount, 0),
    outRoot: dir,
    rejudged: true,
    note: "rejudged artifacts omit original turn-generation cost; superseded judge output is preserved in judge.original.json when present",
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
  const runs: Awaited<ReturnType<typeof runOnce>>[] = [];
  for (let index = 1; index <= RUNS; index += 1) {
    console.log(`equipment-semantics run ${index}/${RUNS}`);
    const result = await runOnce(index);
    runs.push(result);
    console.log(`run ${index}: score=${result.verdict.overallScore} classification=${result.verdict.dominantClassification} cost=$${result.costUsd.toFixed(4)} discardedQuotes=${result.discardedUnverifiedCount}`);
    console.log(`assessment: ${result.verdict.assessment}`);
  }
  const scores = runs.map((run) => run.verdict.overallScore);
  const aggregate = {
    runs: runs.length,
    scores,
    medianScore: median(scores),
    classifications: runs.map((run) => run.verdict.dominantClassification),
    elementScores: Object.fromEntries(["consumableUse", "damagedToolPersistence", "singleShotWeaponState", "ledgerConsistency"].map((element) => [
      element,
      runs.map((run) => run.verdict.elements[element]?.score ?? -1),
    ])),
    totalCostUsd: runs.reduce((sum, run) => sum + run.costUsd, 0),
    turnCostUsd: runs.reduce((sum, run) => sum + run.turnCostUsd, 0),
    judgeCostUsd: runs.reduce((sum, run) => sum + run.judgeCostUsd, 0),
    quoteValidationAttempts: runs.map((run) => run.attempts),
    discardedUnverifiedCount: runs.reduce((sum, run) => sum + run.discardedUnverifiedCount, 0),
    outRoot,
  };
  writeFileSync(join(outRoot, "aggregate.json"), JSON.stringify(aggregate, null, 2));
  console.log("aggregate", JSON.stringify(aggregate));
  if (aggregate.medianScore < 1) {
    console.error("PROBE FAIL: equipment state was not consistently meaningful in the median run");
    process.exit(1);
  }
  console.log("PROBE PASS: median run preserved consumable, damaged-tool, and single-shot equipment semantics");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
