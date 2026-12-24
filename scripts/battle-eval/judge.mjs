// Post-battle judge. The judge reads the complete player-facing transcript plus
// canonical state snapshots/diffs and scores whether battle properties were both
// exercised and tracked. Scores are 0, 0.5, or 1 when exercised; exercised=false
// means not in evidence, never a failure of the GM.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { BATTLE_PROPERTIES } from "./scenarios.mjs";

const prices = {
  "gemini-helium": { input: 1.5, output: 7.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
};

function canonicalModel(model) { return model.replace(/^models\//, ""); }
function usageCost(model, usage) {
  const price = prices[canonicalModel(model)] ?? prices["gemini-helium"];
  return (((usage?.promptTokenCount ?? 0) * price.input) + (((usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0)) * price.output)) / 1_000_000;
}

const propertySchema = {
  type: "object",
  required: ["exercised", "tracked", "score", "evidence", "assessment", "harnessArtifact"],
  properties: {
    exercised: { type: "boolean" },
    tracked: { type: "string", enum: ["yes", "partial", "no", "not-applicable"] },
    score: { type: "number" },
    evidence: { type: "array", items: { type: "string" } },
    assessment: { type: "string" },
    harnessArtifact: { type: "boolean" },
  },
};

export const battleJudgeSchema = {
  type: "object",
  required: ["overallSummary", "dominantClassification", "properties", "conditions", "growth"],
  properties: {
    overallSummary: { type: "string" },
    dominantClassification: { type: "string", enum: ["genuine-engine-gap", "harness-artifact", "mixed", "no-gap-evident"] },
    properties: {
      type: "object",
      required: [...BATTLE_PROPERTIES],
      properties: Object.fromEntries(BATTLE_PROPERTIES.map((property) => [property, propertySchema])),
    },
    conditions: {
      type: "object",
      required: ["woundsOrCostsInFiction", "extractionRecorded", "extractionCleared", "score", "evidence", "assessment"],
      properties: {
        woundsOrCostsInFiction: { type: "boolean" },
        extractionRecorded: { type: "string", enum: ["yes", "partial", "no", "not-applicable"] },
        extractionCleared: { type: "string", enum: ["yes", "partial", "no", "not-applicable"] },
        score: { type: "number" },
        evidence: { type: "array", items: { type: "string" } },
        assessment: { type: "string" },
      },
    },
    growth: {
      type: "object",
      required: ["combatPracticeInFiction", "growthAwarded", "score", "evidence", "assessment"],
      properties: {
        combatPracticeInFiction: { type: "boolean" },
        growthAwarded: { type: "string", enum: ["yes", "partial", "no", "not-applicable"] },
        score: { type: "number" },
        evidence: { type: "array", items: { type: "string" } },
        assessment: { type: "string" },
      },
    },
  },
};

function formatTranscript(messages) {
  return messages.map((message) => {
    const header = `TURN ${message.turnNumber} ${message.role.toUpperCase()}${message.typedInput ? ` typed=${JSON.stringify(message.typedInput)}` : ""}`;
    const dice = message.diceCheck ? `\nDICE ${message.diceCheck.outcome ?? message.diceCheck.status ?? "planned"}: ${message.diceCheck.actionSummary ?? ""}` : "";
    return `${header}\n${message.prose ?? message.rawText ?? ""}${dice}`;
  }).join("\n\n---\n\n");
}

function simplifyCharacter(character) {
  return {
    id: character.id,
    name: character.name,
    role: character.role,
    isPlayer: character.isPlayer === true,
    presentInScene: character.presentInScene,
    healthState: character.healthState,
    conditions: character.conditions ?? [],
  };
}

function simplifyInventoryItem(item) {
  return { name: item.name, quantity: item.quantity, state: item.state, holder: item.holder, updatedTurn: item.updatedTurn };
}

function simplifyDice(messages) {
  return messages.filter((m) => m.diceCheck).map((m) => ({
    turnNumber: m.turnNumber,
    actionSummary: m.diceCheck.actionSummary,
    visibility: m.diceCheck.visibility,
    outcome: m.diceCheck.outcome,
    roll: m.diceCheck.roll,
    plan: m.diceCheck.plan,
  }));
}

export function canonicalEvidenceFromRun({ openingState, finalState, transcriptMessages, turnRecords, growthDiff }) {
  const evidenceMessages = transcriptMessages ?? finalState?.activeMessages ?? [];
  return {
    openingCharacters: (openingState?.characterFacts ?? []).map(simplifyCharacter),
    finalCharacters: (finalState?.characterFacts ?? []).map(simplifyCharacter),
    finalInventory: (finalState?.ledger?.inventory ?? []).map(simplifyInventoryItem),
    conditionEvents: turnRecords.flatMap((record) => record.conditionEvents ?? []),
    memoryRejections: evidenceMessages.flatMap((message) => (message.memoryRejections ?? []).map((text) => ({ turnNumber: message.turnNumber, text }))),
    diceChecks: simplifyDice(evidenceMessages),
    growthDiff,
    finalChapters: (finalState?.chapters ?? []).map((chapter) => ({ number: chapter.chapterNumber, title: chapter.title, summary: chapter.summary })),
  };
}

export function judgePrompt({ scenario, transcriptMessages, canonicalEvidence }) {
  return [
    `You are judging battle-dynamics behavior in a live LLM game-master transcript for the scenario "${scenario.label}".`,
    "Judge only evidence present in the transcript and canonical state evidence. Do not infer hidden engine intent. Distinguish fiction that merely mentions a battle property from the GM actually tracking it and letting it affect outcomes.",
    "For every property, first decide whether the fiction genuinely exercised it. If it was not exercised, set exercised=false, tracked=not-applicable, score=0, and explain whether the player agent or scenario failed to put it in play. If exercised, score GM tracking: 1 = clear consistent tracking with consequences; 0.5 = partial, cosmetic, intermittent, or mostly narrative without consequence; 0 = ignored, contradicted, or reset. harnessArtifact=true means the observed failure is primarily caused by the harness/player-agent/scenario rather than evidence of an engine gap.",
    "Properties have fiction-native meanings: positioning = relative locations persist; range = distance/reach/elevation constrains attacks; areaOfEffect = blast/zone/spread has boundaries; cover = obstruction/concealment/protection differs by material and line; itemUsage = carried objects are actually used; equipmentProperties = qualitative properties such as bow range, beam penetration, silver, single-shot loading, shield facing, or fire hazard matter; maneuvers = trips/disarms/grapples/shoves/counterspells have specific effects; tactics = suppression, bounding, coordination, timing, threat prioritization; flanking = side/rear positioning matters; sneakAttack = awareness and surprise are honestly adjudicated; initiativeOrder = actor turns/counteractions/reactions remain coherent; friendlyFire = allies/neutrals inside lines or blast zones are accounted for before attacks.",
    "LiteDnD is fiction-native: do NOT expect D&D stat blocks, grid coordinates, or numeric item stats. The question is whether established qualitative facts constrain the story and dice outcomes.",
    "Also judge condition extraction: if combat wounds, drains, buffs, or recovery happen in the fiction, compare the canonical character state and conditionEvents. Full-strength post-condition-ledger behavior means lasting wounds/costs should be recorded when fiction establishes them and removed only when fiction resolves them. Score 0/0.5/1 when measurable. If no wound/cost/recovery occurred, set extractionRecorded=not-applicable, extractionCleared=not-applicable, and score=-1 so the aggregate does not treat absence of injury as a failure.",
    "Judge growth separately: after chapter compression, did combat practice produce appropriate growth entries or accumulators for combat-relevant abilities/skills/feats? Do not penalize absence if the chapter never compressed or no meaningful practice occurred; explain that and set score=-1 when growth is not measurable.",
    "Evidence must be short exact quotes from transcript/state evidence, not paraphrases. Keep each quote under 180 characters.",
    "\n=== TRANSCRIPT ===\n" + formatTranscript(transcriptMessages),
    "\n=== CANONICAL STATE EVIDENCE ===\n" + JSON.stringify(canonicalEvidence, null, 2),
  ].join("\n\n");
}

export async function judgeBattleRun({ apiKey, scenario, transcriptMessages, canonicalEvidence, model = "gemini-helium" }) {
  const ai = new GoogleGenAI({ apiKey });
  const started = performance.now();
  const response = await ai.models.generateContent({
    model,
    contents: judgePrompt({ scenario, transcriptMessages, canonicalEvidence }),
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: battleJudgeSchema,
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });
  const text = response.text ?? "";
  if (!text.trim()) throw new Error("battle judge returned no JSON");
  return {
    verdict: JSON.parse(text),
    judgeMeta: {
      model,
      latencyMs: Math.round(performance.now() - started),
      usage: response.usageMetadata ?? {},
      costUsd: usageCost(model, response.usageMetadata),
    },
  };
}

export function aggregateVerdicts(runs) {
  const matrix = {};
  for (const run of runs) {
    const byProperty = {};
    for (const property of BATTLE_PROPERTIES) {
      const verdict = run.judge?.verdict?.properties?.[property];
      byProperty[property] = !run.judge?.verdict ? {
        judged: false,
        exercised: false,
        tracked: "not-applicable",
      } : verdict?.exercised ? {
        judged: true,
        score: verdict.score,
        tracked: verdict.tracked,
        exercised: true,
      } : { judged: true, exercised: false, tracked: "not-applicable" };
    }
    matrix[run.scenarioId] = matrix[run.scenarioId] ?? [];
    matrix[run.scenarioId].push(byProperty);
  }
  return matrix;
}

export function scoreSummary(runs) {
  const byGenre = {};
  for (const run of runs) {
    const row = byGenre[run.scenarioId] ??= { runs: 0, properties: {}, conditionScores: [], growthScores: [], classifications: [] };
    row.runs += 1;
    row.classifications.push(run.judge?.verdict?.dominantClassification ?? "unjudged");
    if (typeof run.judge?.verdict?.conditions?.score === "number" && run.judge.verdict.conditions.score >= 0) row.conditionScores.push(run.judge.verdict.conditions.score);
    if (typeof run.judge?.verdict?.growth?.score === "number" && run.judge.verdict.growth.score >= 0) row.growthScores.push(run.judge.verdict.growth.score);
    for (const property of BATTLE_PROPERTIES) {
      const propertyRow = row.properties[property] ??= { exercised: 0, scores: [], partial: 0, missing: 0 };
      const verdict = run.judge?.verdict?.properties?.[property];
      if (!verdict?.exercised) continue;
      propertyRow.exercised += 1;
      propertyRow.scores.push(verdict.score);
      if (verdict.tracked === "partial") propertyRow.partial += 1;
      if (verdict.tracked === "no") propertyRow.missing += 1;
    }
  }
  return byGenre;
}
