// Headless exact-turn-pipeline driver for live fiction-level evaluations.
// It uses the same production runTurn/prepareDiceForTurn/commitDiceRoll path as
// /play, without browser serialization. Scenario harnesses own persistence and
// judging; this driver owns only exact turn execution and session state transitions.

import {
  bakePlayerAction,
  deriveCharacterSheet,
} from "../../src/lib/geminiClient";
import {
  commitDiceRoll,
  compressionProposal,
  confirmChapter,
  prepareDiceForTurn,
  runTurn,
  type PipelineWarningKind,
  type SessionUpdate,
} from "../../src/components/turnPipeline";
import { generationCostTotal, type GenerationCostMeasurement } from "../../src/lib/generationCosts";
import { sessionGenerationCostReporter } from "../../src/lib/generationCostQueue";
import {
  createEmptyCampaignLedger,
  DEFAULT_MODEL_CONFIG,
  type CharacterFacts,
  type GameSession,
  type ModelConfig,
} from "../../src/lib/types";
import { playerMechanics, rollDiceCheck, type DiceCheckPlan, type DiceOutcomeTier, type DiceRollResult, type GameDifficulty } from "../../src/lib/dice";

export interface HeadlessCampaignOptions {
  apiKey: string;
  models?: ModelConfig;
  worldPrompt: string;
  characterPrompt: string;
  difficulty: GameDifficulty;
  title?: string;
  playerProperties?: GameSession["playerProperties"];
  worldCast?: { name: string; summary: string }[];
}

export interface HeadlessContext {
  read: () => GameSession;
  update: SessionUpdate;
  apiKey: string;
  models: ModelConfig;
  setupCostMeasurements: GenerationCostMeasurement[];
}

export interface HeadlessTurnRecord {
  input: string;
  bakedInput: string;
  dice?: { plan: DiceCheckPlan; roll: DiceRollResult };
  compressedBeforeTurn: boolean;
  turnCount: number;
  warnings: PipelineWarningKind[];
}

export interface HeadlessTurnOptions {
  onProse?: (prose: string) => void;
  onFactsError?: (kind: "extraction-failed" | "validation-rejected") => void;
  forceOutcome?: DiceOutcomeTier;
  startsDanger?: boolean;
}

const noop = () => undefined;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function sessionCostUsd(session: GameSession): number {
  return generationCostTotal(session.generationCosts ?? []);
}

export function headlessCostUsd(context: HeadlessContext): number {
  const setup = context.setupCostMeasurements.reduce((sum, measurement) => sum + (measurement.costUsd ?? 0), 0);
  return setup + sessionCostUsd(context.read());
}

export function createSessionAccess(initial: GameSession): { read: () => GameSession; update: SessionUpdate } {
  let current = initial;
  return {
    read: () => current,
    update: (transform) => {
      const next = transform(current);
      if (next) current = next;
      return next;
    },
  };
}

export async function createHeadlessCampaign(options: HeadlessCampaignOptions): Promise<HeadlessContext> {
  const models = options.models ?? DEFAULT_MODEL_CONFIG;
  const setupCostMeasurements: GenerationCostMeasurement[] = [];
  const sheet = await deriveCharacterSheet({
    apiKey: options.apiKey,
    model: models.mechanicsModel,
    onGenerationCost: (measurement) => setupCostMeasurements.push(measurement),
    thinkingLevel: models.mechanicsThinking,
    worldPrompt: options.worldPrompt,
    characterPrompt: options.characterPrompt,
    properties: {},
    difficulty: options.difficulty,
    progression: "starting",
  });
  const now = new Date().toISOString();
  const playerName = options.characterPrompt.match(/^\s*(?:name|character name):\s*([^\r\n]+)/im)?.[1].trim().slice(0, 80)
    || options.characterPrompt.match(/^[ \t]*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,2})(?=[ \t]*[,\n—.-])/m)?.[1]?.slice(0, 80)
    || options.characterPrompt.match(/([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,2})(?=[ \t]*,[ \t]+(?:a|an|the)[ \t])/)?.[1]?.slice(0, 80)
    || "Player Character";
  const cast: CharacterFacts[] = (options.worldCast ?? []).slice(0, 6).map((entry) => ({
    id: crypto.randomUUID(),
    name: entry.name,
    isPlayer: false,
    role: entry.summary.slice(0, 120),
    knownFacts: [],
    ignorantOf: [],
    visualAnchor: entry.summary,
  }));
  const session: GameSession = {
    id: crypto.randomUUID(),
    title: options.title ?? "Headless evaluation",
    worldPrompt: options.worldPrompt,
    characterPrompt: options.characterPrompt,
    difficulty: options.difficulty,
    playerProperties: options.playerProperties,
    createdAt: now,
    updatedAt: now,
    chapters: [],
    activeMessages: [],
    ledger: {
      ...createEmptyCampaignLedger(),
      inventory: sheet.startingInventory.map((item) => ({
        id: crypto.randomUUID(),
        name: item.name,
        quantity: item.quantity,
        holder: { type: "player" as const },
        state: item.description || undefined,
        firstTurn: 0,
        updatedTurn: 0,
      })),
    },
    playerMechanics: sheet.mechanics,
    characterFacts: [{
      id: "pc",
      name: playerName,
      isPlayer: true,
      role: "Player character",
      knownFacts: [],
      ignorantOf: [],
      visualAnchor: options.characterPrompt,
    }, ...cast],
    visualContinuityLedger: "",
    currentSceneLabel: "",
    pendingCompression: null,
    turnCount: 0,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
  const access = createSessionAccess(session);
  return { ...access, apiKey: options.apiKey, models, setupCostMeasurements };
}

export async function openHeadlessCampaign(context: HeadlessContext, options: HeadlessTurnOptions = {}): Promise<void> {
  await runTurn({
    session: context.read(),
    input: "",
    opening: true,
    apiKey: context.apiKey,
    models: context.models,
    autoCharacterPortraits: false,
    read: context.read,
    update: context.update,
    onProse: options.onProse ?? noop,
    onFactsError: options.onFactsError ?? noop,
  });
}

export async function compressHeadlessChapter(context: HeadlessContext, reason = "End Chapter requested"): Promise<boolean> {
  const current = context.read();
  if (!current.activeMessages.length) return false;
  if (!current.pendingCompression) {
    context.update((session) => ({ ...session, pendingCompression: compressionProposal(session, reason) }));
  }
  const before = context.read().chapters.length;
  await confirmChapter({ read: context.read, update: context.update, apiKey: context.apiKey, models: context.models });
  return context.read().chapters.length > before;
}

export async function playHeadlessTurn(context: HeadlessContext, input: string, options: HeadlessTurnOptions = {}): Promise<HeadlessTurnRecord> {
  let compressedBeforeTurn = false;
  if (context.read().pendingCompression) compressedBeforeTurn = await compressHeadlessChapter(context, "Chapter/Day boundary detected");

  const target = context.read();
  const pc = target.characterFacts.find((character) => character.isPlayer);
  const lastGm = target.activeMessages.findLast((message) => message.role === "gm" && !message.closingBeat && !message.dialogue);
  const bakedInput = await bakePlayerAction({
    apiKey: context.apiKey,
    model: context.models.mechanicsModel,
    thinkingLevel: context.models.mechanicsThinking,
    onGenerationCost: sessionGenerationCostReporter(context.read().id, context.update, context.read().turnCount + 1),
    input,
    characterName: pc?.name ?? "the player character",
    sceneExcerpt: lastGm?.prose.slice(-600),
    suggestedActions: lastGm?.vectors,
  }).catch(() => input);

  const preparation = await prepareDiceForTurn({
    session: context.read(),
    input: bakedInput,
    typedInput: input,
    apiKey: context.apiKey,
    models: context.models,
    update: context.update,
  });
  let dice: HeadlessTurnRecord["dice"];
  if (preparation.kind === "resolved") {
    if (options.forceOutcome && preparation.roll.outcome !== options.forceOutcome) {
      throw new Error(`Passive/resolved check outcome ${preparation.roll.outcome} cannot be forced to ${options.forceOutcome}.`);
    }
    dice = { plan: preparation.plan, roll: preparation.roll };
  }
  if (preparation.kind === "pending") {
    if (!options.forceOutcome) {
      const committed = commitDiceRoll(context.read(), context.update);
      if (!committed) throw new Error("A dice check was prepared but could not be committed.");
      dice = { plan: committed.plan, roll: committed.roll };
    } else {
      const basePlan = preparation.pending.plan;
      context.update((current) => {
        if (!current.pendingDiceCheck) return null;
        const next = { ...current };
        delete next.pendingDiceCheck;
        return next;
      });
      const mechanics = playerMechanics(context.read());
      for (let seedTurnNumber = basePlan.turnNumber; seedTurnNumber < basePlan.turnNumber + 1000; seedTurnNumber += 1) {
        const plan = { ...basePlan, turnNumber: seedTurnNumber };
        const roll = rollDiceCheck(plan, mechanics);
        if (roll.outcome === options.forceOutcome) {
          dice = { plan, roll };
          break;
        }
      }
      if (!dice) throw new Error(`No ${options.forceOutcome} seed found for generated plan.`);
    }
  }

  const warnings: PipelineWarningKind[] = [];
  await runTurn({
    session: context.read(),
    input: bakedInput,
    typedInput: input,
    opening: false,
    startsDanger: options.startsDanger,
    apiKey: context.apiKey,
    models: context.models,
    autoCharacterPortraits: false,
    read: context.read,
    update: context.update,
    dice,
    onProse: options.onProse ?? noop,
    onFactsError: options.onFactsError ?? noop,
    onPipelineWarning: (kind) => warnings.push(kind),
  });
  return {
    input,
    bakedInput,
    dice,
    compressedBeforeTurn,
    turnCount: context.read().turnCount,
    warnings,
  };
}

export async function settleHeadlessCampaign(ms = 1000): Promise<void> {
  // Identity-card generation is deliberately fire-and-forget in production. Give
  // those writes a short settle window so later snapshots see the same state a
  // human-paced table usually sees, without turning the driver into a crawler.
  if (ms > 0) await wait(ms);
}
