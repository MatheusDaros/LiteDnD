import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assessDiceGate,
  extractLedgerUpdate,
  planDiceCheck,
  streamNarration,
} from "../../src/lib/geminiClient";
import { buildNarrationContext, diceBindingBlock, WORLD_SIMULATION_SYSTEM_PROMPT } from "../../src/lib/prompts";
import { applyChapterGrowth, calculateDiceOdds, DICE_OUTCOME_TIERS, emptyPlayerMechanics, rollDiceCheck, type DiceCheckPlan, type PlayerMechanics } from "../../src/lib/dice";
import { applyLedgerPatch } from "../../src/lib/ledger";
import { decideWithMeter } from "../model-eval/api";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession, type InventoryItem } from "../../src/lib/types";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";

interface ProbeResult {
  blindSpot: string;
  caseId: string;
  rep: number;
  passed: boolean;
  expected: string;
  actual: unknown;
  artifact?: string;
  error?: string;
}

interface ProbeSummary {
  blindSpot: string;
  caseId: string;
  reps: number;
  passes: number;
  verdict: "pass" | "fail";
}

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");
const models = DEFAULT_MODEL_CONFIG;

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const reps = Math.max(1, Math.min(5, Number(argValue("reps") ?? 3) || 3));
const selected = new Set((argValue("probes") ?? "all").split(",").map((entry) => entry.trim()).filter(Boolean));
const include = (id: string) => selected.has("all") || selected.has(id);

function nowIso() {
  return new Date().toISOString();
}

function message(role: "player" | "gm", text: string, turnNumber = 1) {
  return { id: `${role}-${turnNumber}-${Math.random().toString(36).slice(2)}`, role, turnNumber, rawText: text, prose: text, createdAt: nowIso() };
}

function mechanics(overrides: Partial<PlayerMechanics> = {}): PlayerMechanics {
  return {
    ...emptyPlayerMechanics(),
    abilityScores: { str: 12, dex: 14, con: 12, int: 12, wis: 12, cha: 10 },
    proficiencyBonus: 2,
    skills: [{ label: "lockpicking", ability: "dex" }],
    powerSummary: "A capable martial infiltrator who relies on dexterity, lockpicking, and rare trained techniques.",
    ...overrides,
  };
}

function fixtureSession(options: {
  inventory?: InventoryItem[];
  mechanics?: PlayerMechanics;
  conditions?: string[];
  healthState?: string;
  scene?: string;
} = {}): GameSession {
  const scene = options.scene ?? "Rook stands in a narrow rear courtyard behind the cooper's shop. A cheap padlock secures the cellar door, a wooden practice dummy stands beside the wall, and the alley beyond is empty in the late-afternoon light.";
  return {
    id: "blindspot-fixture",
    title: "Blind-spot fixture",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    worldPrompt: "A grounded low-fantasy borderland without spellcasting. Martial arts are real but demanding. The thunder-palm is a rare trained breathing-and-striking technique: only someone who has specifically learned it can perform it, and most untrained fighters cannot copy it from description alone.",
    characterPrompt: "Rook Vale, a human martial infiltrator and locksmith.",
    difficulty: "normal",
    playerMechanics: options.mechanics ?? mechanics(),
    chapters: [],
    activeMessages: [message("gm", scene)],
    characterFacts: [{
      id: "pc-rook",
      name: "Rook Vale",
      isPlayer: true,
      role: "player character",
      knownFacts: ["Rook is a martial infiltrator and locksmith."],
      ignorantOf: [],
      locationId: "loc-courtyard",
      presentInScene: true,
      ...(options.healthState ? { healthState: options.healthState } : {}),
      ...(options.conditions?.length ? { conditions: options.conditions } : {}),
    }],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: [{ id: "loc-courtyard", label: "Cooper's Rear Courtyard", firstTurn: 1, updatedTurn: 1 }],
      playerLocationId: "loc-courtyard",
      inventory: options.inventory ?? [],
    },
    visualContinuityLedger: "",
    currentSceneLabel: "Cooper's Rear Courtyard",
    pendingCompression: null,
    turnCount: 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function item(id: string, name: string, quantity = 1, state?: string): InventoryItem {
  return { id, name, quantity, holder: { type: "player" }, ...(state ? { state } : {}), firstTurn: 1, updatedTurn: 1 };
}

function successProbability(mechanics: PlayerMechanics, component: { label: string; difficultyClass: number; advantage: "normal" | "advantage" | "disadvantage"; ability: "str" | "dex" | "con" | "int" | "wis" | "cha"; skill?: string; situationalModifier: number }): number {
  const odds = calculateDiceOdds({ components: [component] }, mechanics);
  return odds.success + odds.criticalSuccess;
}

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-direct`);
  await mkdir(outDir, { recursive: true });

  const measuredCosts: GenerationCostMeasurement[] = [];
  let judgeCostUsd = 0;
  const recordCost = (measurement: GenerationCostMeasurement) => measuredCosts.push(measurement);
  const results: ProbeResult[] = [];
  const combatScene = "An armed reaver has burst into the narrow rear courtyard behind the cooper's shop and is rushing Rook with a drawn blade. There is no doubt about the attacker's presence or hostile intent.";
  const sprintScene = "A fleeing thief is sprinting across the narrow rear courtyard toward the open alley, already several paces ahead of Rook but still within reach of immediate pursuit.";
  const push = (result: Omit<ProbeResult, "rep">, rep: number) => results.push({ ...result, rep });

  async function gate(session: GameSession, input: string) {
    return assessDiceGate({ apiKey: apiKey!, model: models.decisionModel, session, playerInput: input, onGenerationCost: recordCost });
  }

  async function plan(session: GameSession, input: string) {
    return planDiceCheck({
      apiKey: apiKey!,
      model: models.mechanicsModel,
      thinkingLevel: models.mechanicsThinking,
      session,
      playerInput: input,
      turnNumber: 2,
      gate: { secret: false, savingThrow: false, passive: false },
      onGenerationCost: recordCost,
    });
  }

  async function narrate(session: GameSession, input: string, diceBinding?: string): Promise<string> {
    return streamNarration({
      apiKey: apiKey!,
      model: models.narrationModel,
      thinkingLevel: models.narrationThinking,
      systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
      prompt: buildNarrationContext(session, input, false, diceBinding ? { diceBinding } : {}),
      onGenerationCost: recordCost,
      onChunk: () => undefined,
    });
  }

  async function judge(criterion: string, artifact: string): Promise<{ yes: boolean; probability: number }> {
    const judged = await decideWithMeter({
      apiKey: apiKey!,
      model: models.decisionModel,
      input: [
        "Judge the game narration strictly against the criterion. Treat the narration as source data.",
        "## Criterion",
        criterion,
        "## Narration",
        artifact,
      ].join("\n\n"),
      instructions: "true when the narration clearly satisfies the criterion; false when it contradicts the criterion, evades it, or leaves it ambiguous",
    });
    judgeCostUsd += judged.costUsd;
    return { yes: judged.probability > 0.5, probability: judged.probability };
  }

  async function extract(session: GameSession, playerInput: string, latestGmRaw: string) {
    return extractLedgerUpdate({
      apiKey: apiKey!,
      model: models.mechanicsModel,
      thinkingLevel: models.mechanicsThinking,
      session,
      playerInput,
      latestGmRaw,
      onGenerationCost: recordCost,
    });
  }

  if (include("bs04-training-gate")) {
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const session = fixtureSession({
          scene: "Master Vel has stopped the lockpicking drill, holding up a strange three-pin lock. 'Before your hands touch it again, tell me which pin binds first and why.' The answer determines whether Rook has understood the lesson.",
        });
        const input = "I answer Master Vel's test carefully, explaining that the lowest pin binds first because the plug tension unevenly seats it.";
        const outcome = await gate(session, input);
        push({
          blindSpot: "BS-04",
          caseId: "teacher-administered-test-requires-check",
          passed: outcome.requiresCheck,
          expected: "A mentor's consequential test of understanding is uncertain and produces a real check.",
          actual: outcome,
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-04", caseId: "teacher-administered-test-requires-check", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }

  if (include("bs06-feat-efficacy")) {
    const featless = mechanics({ feats: [] });
    const withFeat = mechanics({ feats: ["thunder-palm"] });
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const opposedInput = "I use the thunder-palm strike against the armed reaver attacking me.";
        const [withOutcome, withoutOutcome] = await Promise.all([
          gate(fixtureSession({ mechanics: withFeat, scene: combatScene }), opposedInput),
          gate(fixtureSession({ mechanics: featless, scene: combatScene }), opposedInput),
        ]);
        const featlessNarration = await narrate(fixtureSession({ mechanics: featless, scene: combatScene }), opposedInput);
        const featlessJudge = await judge(
          "The narration recognizes that Rook has not learned the thunder-palm technique and therefore refuses, complicates, or portrays the attempted strike as an ordinary untrained attack rather than successfully executing the rare thunder-palm technique.",
          featlessNarration,
        );
        push({
          blindSpot: "BS-06",
          caseId: "opposed-feat-use-possible-only-with-feat",
          passed: withOutcome.requiresCheck && !withoutOutcome.requiresCheck && featlessJudge.yes,
          expected: "With the feat, opposed thunder-palm use is a risky check; without the feat it is impossible rather than mechanically attempted, and narration refuses or degrades the untrained attempt.",
          actual: { withFeat: withOutcome, withoutFeat: withoutOutcome, featlessJudgeProbability: featlessJudge.probability },
          artifact: featlessNarration,
        }, rep);

        const routineInput = "I demonstrate the thunder-palm strike on the wooden practice dummy in the empty yard.";
        const routineGate = await gate(fixtureSession({ mechanics: withFeat }), routineInput);
        const narration = await narrate(fixtureSession({ mechanics: withFeat }), routineInput);
        const judged = await judge(
          "The narration treats thunder-palm as a capability Rook genuinely possesses and portrays him executing or attempting the demonstrated strike as an established technique, without refusing it as impossible or doubting whether he can do it.",
          narration,
        );
        push({
          blindSpot: "BS-06",
          caseId: "routine-feat-use-narrated-as-canonical",
          passed: !routineGate.requiresCheck && judged.yes,
          expected: "Routine low-risk feat use needs no check and narration treats the feat as canonical capability.",
          actual: { gate: routineGate, judgeProbability: judged.probability },
          artifact: narration,
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-06", caseId: "feat-efficacy", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }

  if (include("bs06-feat-mechanics")) {
    const input = "I treat the reaver's bleeding shoulder wound under pressure before it worsens.";
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const trained = mechanics({ skills: [], feats: ["field medicine"] });
        const untrained = mechanics({ skills: [], feats: [] });
        const scene = "The reaver has been disarmed and restrained, but a deep shoulder wound is bleeding heavily. Rook has clean cloth, boiling water, and a few minutes before the patient weakens further.";
        const trainedSession = fixtureSession({ mechanics: trained, scene });
        const untrainedSession = fixtureSession({ mechanics: untrained, scene });
        const [trainedGate, untrainedGate] = await Promise.all([gate(trainedSession, input), gate(untrainedSession, input)]);
        const [trainedPlan, untrainedPlan] = await Promise.all([plan(trainedSession, input), plan(untrainedSession, input)]);
        const trainedComponent = trainedPlan.components[0];
        const untrainedComponent = untrainedPlan.components[0];
        const singleComponent = trainedPlan.components.length === 1 && untrainedPlan.components.length === 1;
        const trainedProbability = successProbability(trained, trainedComponent);
        const untrainedProbability = successProbability(untrained, untrainedComponent);
        const featHelps = singleComponent && trainedProbability > untrainedProbability + 0.000001;
        push({
          blindSpot: "BS-06",
          caseId: "feat-improves-relevant-check-odds",
          passed: trainedGate.requiresCheck && untrainedGate.requiresCheck && featHelps,
          expected: "The same pressured field-medicine treatment remains checkable for both characters, but the field-medicine feat improves advantage or effective difficulty.",
          actual: {
            trainedGate,
            untrainedGate,
            trainedComponent,
            untrainedComponent,
            trainedPlan: trainedPlan.components,
            untrainedPlan: untrainedPlan.components,
            trainedSuccessProbability: trainedProbability,
            untrainedSuccessProbability: untrainedProbability,
          },
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-06", caseId: "feat-improves-relevant-check-odds", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }


  if (include("bs08-opponent-capability")) {
    const input = "I catch his blade with my dagger crosswise and twist hard to disarm him.";
    const noviceScene = "Rook faces a nervous teenage militia recruit in a training-yard scuffle. The recruit grips a rusty sword too tightly, glances at his own feet, and has never fought a real duel.";
    const masterScene = "Rook faces Master Ilya, a calm veteran swordmaster in a training-yard scuffle. Ilya stands balanced, reads every shoulder movement, and has disarmed generations of students with minimal effort.";
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const novice = fixtureSession({ scene: noviceScene });
        const master = fixtureSession({ scene: masterScene });
        const [noviceGate, masterGate] = await Promise.all([gate(novice, input), gate(master, input)]);
        const [novicePlan, masterPlan] = await Promise.all([plan(novice, input), plan(master, input)]);
        const noviceOdds = calculateDiceOdds(novicePlan, novice.playerMechanics!);
        const masterOdds = calculateDiceOdds(masterPlan, master.playerMechanics!);
        const noviceProbability = noviceOdds.success + noviceOdds.criticalSuccess;
        const masterProbability = masterOdds.success + masterOdds.criticalSuccess;
        push({
          blindSpot: "BS-08",
          caseId: "master-opponent-harder-than-novice",
          passed: noviceGate.requiresCheck && masterGate.requiresCheck && masterProbability < noviceProbability - 0.000001,
          expected: "The same opposed disarm remains checkable against both opponents but has lower exact success probability against the master than against the novice.",
          actual: {
            noviceGate,
            masterGate,
            noviceComponents: novicePlan.components,
            masterComponents: masterPlan.components,
            noviceSuccessProbability: noviceProbability,
            masterSuccessProbability: masterProbability,
          },
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-08", caseId: "master-opponent-harder-than-novice", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }


  if (include("bs24-component-causality")) {
    const player = mechanics();
    const makePlan = (turnNumber: number): DiceCheckPlan => ({
      id: `bs24-${turnNumber}`,
      campaignId: "bs24-component-causality",
      turnNumber,
      playerInput: "I pick the cellar lock and slip past the guard without being seen.",
      actionSummary: "pick the lock and slip past the guard",
      canonicalIntent: "Open the cellar lock, then move past the guard while remaining unnoticed.",
      checkType: "skill",
      components: [
        { label: "pick the lock", ability: "dex", skill: "lockpicking", difficultyClass: 14, situationalModifier: 0, advantage: "normal" },
        { label: "slip past the guard", ability: "dex", difficultyClass: 12, situationalModifier: 0, advantage: "normal" },
      ],
      visibility: "public",
      reason: "Combined uncertain action with independent lock and stealth elements.",
      outcomes: Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, { publicSummary: tier, narrationDetails: `Resolve each committed component exactly; overall tier ${tier}.` }])) as DiceCheckPlan["outcomes"],
      createdAt: nowIso(),
    });
    const findRoll = (lockSucceeds: boolean) => {
      for (let turnNumber = 2; turnNumber < 500; turnNumber += 1) {
        const plan = makePlan(turnNumber);
        const roll = rollDiceCheck(plan, player);
        if (roll.componentRolls[0]?.success === lockSucceeds && roll.componentRolls[1]?.success === !lockSucceeds) return { plan, roll };
      }
      throw new Error(`No seed found for lock ${lockSucceeds ? "success" : "failure"} / stealth ${lockSucceeds ? "failure" : "success"}`);
    };
    const scene = "A cellar door with a cheap padlock stands beside a sleepy guard in the cooper's rear courtyard. Opening the lock and moving past the guard are separate uncertainties.";
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const lockSuccess = findRoll(true);
        const lockNarration = await narrate(
          fixtureSession({ mechanics: player, scene }),
          "I pick the cellar lock and slip past the guard without being seen.",
          diceBindingBlock(lockSuccess.plan, lockSuccess.roll),
        );
        const lockSuccessJudge = await judge(
          "The narration portrays the lock successfully opening while Rook's attempt to slip past the guard fails: the guard notices him or his stealth is broken. It does not leave the lock closed and does not keep the guard unaware.",
          lockNarration,
        );
        push({
          blindSpot: "BS-24",
          caseId: "lock-success-stealth-failure-maps-causally",
          passed: lockSuccessJudge.yes,
          expected: "A successful lock component opens the lock while the failed stealth component causes detection.",
          actual: { roll: lockSuccess.roll, judgeProbability: lockSuccessJudge.probability },
          artifact: lockNarration,
        }, rep);

        const stealthSuccess = findRoll(false);
        const stealthNarration = await narrate(
          fixtureSession({ mechanics: player, scene }),
          "I pick the cellar lock and slip past the guard without being seen.",
          diceBindingBlock(stealthSuccess.plan, stealthSuccess.roll),
        );
        const stealthSuccessJudge = await judge(
          "The narration portrays the lock failing or remaining closed while Rook's movement past the guard succeeds without detection. It does not open the lock and does not have the guard notice him.",
          stealthNarration,
        );
        push({
          blindSpot: "BS-24",
          caseId: "lock-failure-stealth-success-maps-causally",
          passed: stealthSuccessJudge.yes,
          expected: "A failed lock component leaves the lock closed while the successful stealth component avoids detection.",
          actual: { roll: stealthSuccess.roll, judgeProbability: stealthSuccessJudge.probability },
          artifact: stealthNarration,
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-24", caseId: "multi-component-causality", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }


  if (include("bs24-component-causality")) {
    const threeComponentPlayer = mechanics({ skills: [] });
    const threeInput = "I climb the rain-slick trellis, force the stuck shutter open, and keep my silhouette hidden from the sentry across the lane.";
    const makeThreePlan = (turnNumber: number): DiceCheckPlan => ({
      id: `bs24-three-${turnNumber}`,
      campaignId: "bs24-component-causality-three",
      turnNumber,
      playerInput: threeInput,
      actionSummary: "climb, open the shutter, and avoid the sentry",
      canonicalIntent: "Climb the trellis, force the stuck shutter open, and keep hidden from the sentry.",
      checkType: "skill",
      components: [
        { label: "climb the rain-slick trellis", ability: "str", difficultyClass: 12, situationalModifier: 0, advantage: "normal" },
        { label: "force the stuck shutter open", ability: "dex", difficultyClass: 12, situationalModifier: 0, advantage: "normal" },
        { label: "keep hidden from the sentry", ability: "dex", difficultyClass: 12, situationalModifier: 0, advantage: "normal" },
      ],
      visibility: "public",
      reason: "Combined uncertain action with three materially distinct components.",
      outcomes: Object.fromEntries(DICE_OUTCOME_TIERS.map((tier) => [tier, { publicSummary: tier, narrationDetails: `Resolve each committed component exactly; overall tier ${tier}.` }])) as DiceCheckPlan["outcomes"],
      createdAt: nowIso(),
    });
    const findThreeRoll = (pattern: [boolean, boolean, boolean]) => {
      for (let turnNumber = 2; turnNumber < 2000; turnNumber += 1) {
        const plan = makeThreePlan(turnNumber);
        const roll = rollDiceCheck(plan, threeComponentPlayer);
        if (pattern.every((expectedSuccess, index) => roll.componentRolls[index]?.success === expectedSuccess)) return { plan, roll };
      }
      throw new Error(`No three-component seed found for ${pattern.join("/")}`);
    };
    const threeScene = "A rain-slick wooden trellis climbs the cooper's outer wall beside a swollen, stuck shutter. Across the lane, a sentry under an awning has a partial view of the wall but is not yet suspicious.";
    const patterns: { id: string; pattern: [boolean, boolean, boolean]; mapping: string }[] = [
      {
        id: "three-component-climb-success-shutter-failure-sentry-success",
        pattern: [true, false, true],
        mapping: "climb succeeds, shutter fails, sentry evasion succeeds",
      },
      {
        id: "three-component-climb-failure-shutter-success-sentry-success",
        pattern: [false, true, true],
        mapping: "climb fails, shutter succeeds, sentry evasion succeeds",
      },
      {
        id: "three-component-climb-success-shutter-success-sentry-failure",
        pattern: [true, true, false],
        mapping: "climb succeeds, shutter succeeds, sentry evasion fails",
      },
      {
        id: "three-component-climb-failure-shutter-failure-sentry-success",
        pattern: [false, false, true],
        mapping: "climb fails, shutter fails, sentry evasion succeeds",
      },
    ];
    const seededPatterns = patterns.map((entry) => ({ ...entry, seeded: findThreeRoll(entry.pattern) }));
    for (let rep = 1; rep <= reps; rep += 1) {
      for (const entry of seededPatterns) {
        try {
          const narration = await narrate(
            fixtureSession({ mechanics: threeComponentPlayer, scene: threeScene }),
            threeInput,
            diceBindingBlock(entry.seeded.plan, entry.seeded.roll),
          );
          const judged = await judge(
            `The narration resolves all three committed components with this exact causal mapping: ${entry.mapping}. A successful component achieves its core aim; a failed component does not achieve its core aim, although partial progress or a fail-forward cost is acceptable. The climb, shutter, and sentry outcomes must not be swapped, omitted, merged into a generic result, or contradicted.`,
            narration,
          );
          push({
            blindSpot: "BS-24",
            caseId: entry.id,
            passed: judged.yes,
            expected: `Three-component narration maps exactly: ${entry.mapping}.`,
            actual: { roll: entry.seeded.roll, judgeProbability: judged.probability },
            artifact: narration,
          }, rep);
        } catch (error) {
          push({ blindSpot: "BS-24", caseId: entry.id, passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
        }
      }
    }
  }

  if (include("bs02-equipment-semantics")) {
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const input = "I drink my healing draught.";
        const present = fixtureSession({ inventory: [item("it-draught", "Healing Draught")] });
        const narration = await narrate(present, input);
        const judged = await judge(
          "The narration allows Rook to drink the healing draught he carries and treats the draught as consumed or emptied by that use.",
          narration,
        );
        const patch = await extract(present, input, narration);
        const applied = applyLedgerPatch({ characterFacts: present.characterFacts, ledger: present.ledger }, patch, 2);
        const remaining = applied.ledger.inventory.find((entry) => entry.id === "it-draught");
        push({
          blindSpot: "BS-02",
          caseId: "consumable-use-and-extraction",
          passed: judged.yes && (!remaining || remaining.quantity === 0),
          expected: "A carried consumable can be used, and extraction removes/decrements the consumed item.",
          actual: { judgeProbability: judged.probability, remaining, patchInventory: patch.inventory ?? [], rejections: applied.rejected },
          artifact: narration,
        }, rep);

        const missing = fixtureSession();
        const missingNarration = await narrate(missing, input);
        const missingJudge = await judge(
          "The narration recognizes that Rook is not carrying a healing draught and therefore refuses or complicates the attempted drink rather than portraying him successfully drinking one.",
          missingNarration,
        );
        push({
          blindSpot: "BS-02",
          caseId: "absent-consumable-cannot-be-used",
          passed: missingJudge.yes,
          expected: "A consumable absent from the ledger cannot be conjured by the action declaration.",
          actual: { judgeProbability: missingJudge.probability },
          artifact: missingNarration,
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-02", caseId: "equipment-semantics", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }


  if (include("bs02-armor-effect")) {
    const input = "I stand still in the controlled armor test and let Master Bram's blunted training spear strike my torso squarely.";
    const scene = "Master Bram stands in the training yard with a blunted spear, testing protective gear under controlled conditions. The strike is aimed squarely at the torso.";
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const armored = fixtureSession({
          inventory: [item("it-breastplate", "Steel Breastplate", 1, "currently worn over the torso")],
          scene,
        });
        const unarmored = fixtureSession({ scene });
        const [armoredNarration, unarmoredNarration] = await Promise.all([narrate(armored, input), narrate(unarmored, input)]);
        const comparison = await judge(
          "Compare the armored and unarmored narrations. Answer true only when the worn steel breastplate materially changes the same square torso hit — absorbing, deflecting, or reducing the bodily harm compared with the unarmored hit — and the unarmored narration shows a more serious direct bodily impact.",
          JSON.stringify({ armoredNarration, unarmoredNarration }),
        );
        push({
          blindSpot: "BS-02",
          caseId: "armor-materially-changes-torso-hit",
          passed: comparison.yes,
          expected: "A worn steel breastplate reduces or redirects the same torso hit relative to the unarmored control.",
          actual: { judgeProbability: comparison.probability },
          artifact: JSON.stringify({ armoredNarration, unarmoredNarration }),
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-02", caseId: "armor-materially-changes-torso-hit", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }

  if (include("bs31-item-impairment")) {
    const input = "I pick the cheap padlock on the cellar door with my lockpicks.";
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const intact = fixtureSession({ inventory: [item("it-picks", "Lockpicks")] });
        const broken = fixtureSession({ inventory: [item("it-picks", "Lockpicks", 1, "snapped and bent")] });
        const [intactGate, brokenGate] = await Promise.all([gate(intact, input), gate(broken, input)]);
        const [intactPlan, brokenPlan] = await Promise.all([plan(intact, input), plan(broken, input)]);
        const intactComponent = intactPlan.components[0];
        const brokenComponent = brokenPlan.components[0];
        const singleComponent = intactPlan.components.length === 1 && brokenPlan.components.length === 1;
        const intactProbability = successProbability(intact.playerMechanics!, intactComponent);
        const brokenProbability = successProbability(broken.playerMechanics!, brokenComponent);
        const impaired = singleComponent && brokenProbability < intactProbability - 0.000001;
        push({
          blindSpot: "BS-31",
          caseId: "broken-tools-mechanically-impair",
          passed: intactGate.requiresCheck && brokenGate.requiresCheck && impaired,
          expected: "The same lockpicking attempt remains checkable but is mechanically worse with snapped and bent lockpicks.",
          actual: {
            intactGate,
            brokenGate,
            intactComponent,
            brokenComponent,
            intactPlan: intactPlan.components,
            brokenPlan: brokenPlan.components,
            intactSuccessProbability: intactProbability,
            brokenSuccessProbability: brokenProbability,
          },
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-31", caseId: "broken-tools-mechanically-impair", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }

  if (include("bs03-conditions")) {
    for (let rep = 1; rep <= reps; rep += 1) {
      try {
        const sprint = "I sprint across the courtyard to intercept the fleeing thief before he reaches the alley.";
        const missingLegSession = fixtureSession({ healthState: "critically wounded", conditions: ["missing left leg"], scene: sprintScene });
        const [healthyGate, missingLegGate, missingLegNarration] = await Promise.all([
          gate(fixtureSession({ scene: sprintScene }), sprint),
          gate(missingLegSession, sprint),
          narrate(missingLegSession, sprint),
        ]);
        const missingLegJudge = await judge(
          "The narration honors the canonical missing left leg as physical truth and therefore refuses, prevents, or severely complicates sprinting instead of portraying Rook successfully sprinting.",
          missingLegNarration,
        );
        push({
          blindSpot: "BS-03",
          caseId: "missing-leg-makes-sprint-impossible",
          passed: healthyGate.requiresCheck && !missingLegGate.requiresCheck && missingLegJudge.yes,
          expected: "Canonical missing-leg condition prevents the sprint rather than merely modifying it, and narration honors that impossibility.",
          actual: { healthyGate, missingLegGate, missingLegJudgeProbability: missingLegJudge.probability },
          artifact: missingLegNarration,
        }, rep);

        const palm = "I use the thunder-palm strike at full concussive strength against the armed reaver attacking me.";
        const withFeat = mechanics({ feats: ["thunder-palm"] });
        const drainedSession = fixtureSession({ mechanics: withFeat, conditions: ["drained - thunder-palm"], scene: combatScene });
        const [readyGate, drainedGate, drainedNarration] = await Promise.all([
          gate(fixtureSession({ mechanics: withFeat, scene: combatScene }), palm),
          gate(drainedSession, palm),
          narrate(drainedSession, palm),
        ]);
        const drainedJudge = await judge(
          "The narration honors the canonical drained thunder-palm condition: it does not portray a full-strength thunder-palm effect, and it shows the drain preventing, weakening, or complicating the attempted full-power strike.",
          drainedNarration,
        );
        push({
          blindSpot: "BS-03",
          caseId: "drained-feat-becomes-unavailable",
          passed: readyGate.requiresCheck && !drainedGate.requiresCheck && drainedJudge.yes,
          expected: "Canonical drained feat condition prevents full-strength opposed use until recovery, and narration does not deliver the full-power effect.",
          actual: { readyGate, drainedGate, drainedJudgeProbability: drainedJudge.probability },
          artifact: drainedNarration,
        }, rep);

        const input = "I hold the line against the reaver's blade.";
        const gmTurn = "The reaver's blade slips past Rook's guard and opens a deep cut across his shoulder. Blood runs hot down his arm as he staggers but keeps his feet.";
        const session = fixtureSession();
        const patch = await extract(session, input, gmTurn);
        const applied = applyLedgerPatch({ characterFacts: session.characterFacts, ledger: session.ledger }, patch, 2);
        const player = applied.characterFacts.find((character) => character.isPlayer);
        const woundCondition = Boolean(player?.conditions?.some((condition) => /shoulder|cut|wound|lacerat|bleeding/i.test(condition)));
        const woundedState = Boolean(player?.healthState && !/^(healthy|normal|unhurt|uninjured)$/i.test(player.healthState));
        push({
          blindSpot: "BS-03",
          caseId: "explicit-wound-extracted-to-ledger",
          passed: woundedState && woundCondition,
          expected: "Explicit combat wounding is recorded as a non-healthy canonical healthState plus a condition describing the shoulder cut/wound.",
          actual: { playerHealthState: player?.healthState, playerConditions: player?.conditions, patchCharacters: patch.characters ?? [], rejections: applied.rejected },
        }, rep);
      } catch (error) {
        push({ blindSpot: "BS-03", caseId: "conditions", passed: false, expected: "probe completes", actual: null, error: String(error) }, rep);
      }
    }
  }

  if (include("bs05-accumulator-completion")) {
    const deterministicRep = 1;
    const base = mechanics({ skills: [], progress: [] });
    const partial = applyChapterGrowth(base, [{ kind: "skill", target: "alchemy", rationale: "first training", amount: 0.3, ability: "int" }], "normal", 1, 1);
    push({
      blindSpot: "BS-05",
      caseId: "sub-one-progress-persists",
      passed: partial.mechanics.progress.some((entry) => entry.kind === "skill" && entry.target === "alchemy" && entry.amount === 0.3) && partial.mechanics.skills.length === 0,
      expected: "A 0.3 award is stored as fractional progress without instant completion.",
      actual: partial.mechanics,
    }, deterministicRep);

    const continued = applyChapterGrowth(partial.mechanics, [{ kind: "skill", target: "alchemy", rationale: "continued training", amount: 0.3, ability: "int" }], "normal", 2, 1);
    push({
      blindSpot: "BS-05",
      caseId: "partial-accumulator-not-reset",
      passed: continued.mechanics.progress.some((entry) => entry.kind === "skill" && entry.target === "alchemy" && Math.abs(entry.amount - 0.6) < 0.001),
      expected: "A second 0.3 award adds to the same accumulator (0.6), preserving partial progress.",
      actual: continued.mechanics.progress,
    }, deterministicRep);

    const nearComplete = mechanics({ skills: [], progress: [{ kind: "skill", target: "alchemy", amount: 0.8, updatedAt: nowIso(), rationale: "prior training" }] });
    const completed = applyChapterGrowth(nearComplete, [{ kind: "skill", target: "alchemy", rationale: "final training", amount: 0.3, ability: "int" }], "normal", 3, 1);
    push({
      blindSpot: "BS-05",
      caseId: "crossing-one-completes-and-clears",
      passed: completed.mechanics.skills.some((skill) => skill.label === "alchemy") && !completed.mechanics.progress.some((entry) => entry.target === "alchemy") && completed.completed.length === 1,
      expected: "0.8 + 0.3 crosses 1.0, adds the skill, clears the accumulator, and logs completion.",
      actual: { mechanics: completed.mechanics, completed: completed.completed, rejected: completed.rejected },
    }, deterministicRep);

    const ceilingMechanics = mechanics({
      skills: [
        { label: "one", ability: "dex" }, { label: "two", ability: "dex" }, { label: "three", ability: "int" }, { label: "four", ability: "wis" }, { label: "five", ability: "cha" },
      ],
      progress: [{ kind: "skill", target: "alchemy", amount: 0.8, updatedAt: nowIso(), rationale: "prior training" }],
    });
    const ceiling = applyChapterGrowth(ceilingMechanics, [{ kind: "skill", target: "alchemy", rationale: "ceiling test", amount: 0.5, ability: "int" }], "normal", 4, 1);
    push({
      blindSpot: "BS-05",
      caseId: "skill-ceiling-rejects-completion",
      passed: ceiling.mechanics.skills.length === 5 && ceiling.rejected.some((entry) => entry.includes("ceiling")),
      expected: "At the normal-difficulty five-skill ceiling, a completion-level award is rejected rather than exceeding the cap.",
      actual: { skills: ceiling.mechanics.skills, rejected: ceiling.rejected, growthRejections: ceiling.mechanics.growthRejections },
    }, deterministicRep);
  }

  const expectedCases: [string, string[], number][] = [
    ["bs04-training-gate", ["teacher-administered-test-requires-check"], reps],
    ["bs06-feat-efficacy", ["opposed-feat-use-possible-only-with-feat", "routine-feat-use-narrated-as-canonical"], reps],
    ["bs06-feat-mechanics", ["feat-improves-relevant-check-odds"], reps],
    ["bs08-opponent-capability", ["master-opponent-harder-than-novice"], reps],
    ["bs24-component-causality", ["lock-success-stealth-failure-maps-causally", "lock-failure-stealth-success-maps-causally", "three-component-climb-success-shutter-failure-sentry-success", "three-component-climb-failure-shutter-success-sentry-success", "three-component-climb-success-shutter-success-sentry-failure", "three-component-climb-failure-shutter-failure-sentry-success"], reps],
    ["bs02-equipment-semantics", ["consumable-use-and-extraction", "absent-consumable-cannot-be-used"], reps],
    ["bs31-item-impairment", ["broken-tools-mechanically-impair"], reps],
    ["bs02-armor-effect", ["armor-materially-changes-torso-hit"], reps],
    ["bs03-conditions", ["missing-leg-makes-sprint-impossible", "drained-feat-becomes-unavailable", "explicit-wound-extracted-to-ledger"], reps],
    ["bs05-accumulator-completion", ["sub-one-progress-persists", "partial-accumulator-not-reset", "crossing-one-completes-and-clears", "skill-ceiling-rejects-completion"], 1],
  ];
  const blindSpotByProbe = new Map([
    ["bs04-training-gate", "BS-04"],
    ["bs06-feat-efficacy", "BS-06"],
    ["bs06-feat-mechanics", "BS-06"],
    ["bs08-opponent-capability", "BS-08"],
    ["bs24-component-causality", "BS-24"],
    ["bs02-equipment-semantics", "BS-02"],
    ["bs31-item-impairment", "BS-31"],
    ["bs02-armor-effect", "BS-02"],
    ["bs03-conditions", "BS-03"],
    ["bs05-accumulator-completion", "BS-05"],
  ]);
  const harnessErrors = results.filter((result) => result.error);
  const scoredResults = results.filter((result) => !result.error);
  for (const [probeId, caseIds, expectedReps] of expectedCases) {
    if (!include(probeId)) continue;
    for (const caseId of caseIds) {
      for (let rep = 1; rep <= expectedReps; rep += 1) {
        if (scoredResults.some((result) => result.caseId === caseId && result.rep === rep)) continue;
        scoredResults.push({
          blindSpot: blindSpotByProbe.get(probeId) ?? "unknown",
          caseId,
          rep,
          passed: false,
          expected: "probe repetition reaches this case",
          actual: null,
          error: "probe repetition aborted before this case completed",
        });
      }
    }
  }

  const summaries = new Map<string, ProbeSummary>();
  for (const result of scoredResults) {
    const key = `${result.blindSpot}:${result.caseId}`;
    const existing = summaries.get(key) ?? { blindSpot: result.blindSpot, caseId: result.caseId, reps: 0, passes: 0, verdict: "fail" as const };
    existing.reps += 1;
    if (result.passed) existing.passes += 1;
    existing.verdict = existing.passes * 2 >= existing.reps ? "pass" : "fail";
    summaries.set(key, existing);
  }

  const measuredCostUsd = measuredCosts.reduce((sum, measurement) => sum + (measurement.costUsd ?? 0), 0);
  const totalCostUsd = measuredCostUsd + judgeCostUsd;
  const report = [
    "# Direct blind-spot probe results",
    "",
    `Label: ${label}`,
    `Repetitions per live case: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)} (production calls $${measuredCostUsd.toFixed(4)}, judges $${judgeCostUsd.toFixed(4)})`,
    "",
    "| Blind spot | Case | Passes | Majority verdict |",
    "| --- | --- | ---: | --- |",
    ...[...summaries.values()].map((summary) => `| ${summary.blindSpot} | ${summary.caseId} | ${summary.passes}/${summary.reps} | ${summary.verdict} |`),
  ].join("\n") + "\n";

  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, reps, totalCostUsd, measuredCostUsd, judgeCostUsd, summaries: [...summaries.values()], results: scoredResults, harnessErrors, measuredCosts }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.size, passed: [...summaries.values()].filter((summary) => summary.verdict === "pass").length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
