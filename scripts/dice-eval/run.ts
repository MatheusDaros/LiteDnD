/* Live evaluation harness for the dice/difficulty engine.
   Usage: GEMINI_API_KEY=... npx tsx scripts/dice-eval/run.ts [--matrix gate|plan|narration|sheet|all] */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { GameSession } from "../../src/lib/types";
import type { AbilityId, GameDifficulty, PlayerMechanics } from "../../src/lib/dice";
import { checkSeed, normalizePlayerMechanics, rollDiceCheck, type DiceCheckPlan } from "../../src/lib/dice";
import { buildDiceGateInput, DICE_GATE_INSTRUCTIONS, buildDicePlanningPrompt, buildNarrationContext, diceBindingBlock, WORLD_SIMULATION_SYSTEM_PROMPT, buildSheetDerivationPrompt } from "../../src/lib/prompts";
import { decideManyWithMeter, generateJsonWithMeter, streamNarrationWithMeter } from "../model-eval/api";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const outDir = "scripts/dice-eval/results";
mkdirSync(outDir, { recursive: true });

function mechanics(difficulty: GameDifficulty): PlayerMechanics {
  return normalizePlayerMechanics({
    abilityScores: { str: 10, dex: 14, con: 12, int: 13, wis: 11, cha: 12 },
    proficiencyBonus: 2,
    skills: [{ label: "lockpicking", ability: "dex" }, { label: "stealth", ability: "dex" }, { label: "persuasion", ability: "cha" }],
    traits: ["guild-trained thief"],
    growthLog: [],
    progress: [],
    powerSummary: "capable burglar",
  }, difficulty, "progressed").mechanics;
}

function session(difficulty: GameDifficulty): GameSession {
  const now = new Date().toISOString();
  return {
    id: "eval", title: "Eval", createdAt: now, updatedAt: now,
    worldPrompt: "Low-fantasy medieval city of Brackenport. No magic. Thieves' guilds control the docks. Guards are corrupt but vigilant.",
    characterPrompt: "Rook, a wiry human burglar in his thirties, nimble and soft-spoken, working for the dockside guild.",
    difficulty,
    playerMechanics: mechanics(difficulty),
    chapters: [],
    activeMessages: [
      { id: "m1", role: "gm", rawText: "You crouch in the shadow of the cellar door of the Gilded Eel tavern. A guard leans against the far wall, half asleep.", prose: "", createdAt: now, turnNumber: 1 },
      { id: "m2", role: "player", rawText: "I slip inside the tavern cellar.", prose: "", createdAt: now, turnNumber: 1 },
    ],
    characterFacts: [
      { id: "pc", name: "Rook", role: "player", isPlayer: true, knownFacts: [], ignorantOf: [], locationId: "loc_tavern", presentInScene: true },
      { id: "guard", name: "Cellar guard", role: "npc", knownFacts: [], ignorantOf: [], locationId: "loc_tavern", presentInScene: true },
    ],
    ledger: {
      inventory: [
        { id: "i1", name: "lockpicks", quantity: 1, holder: { type: "player" }, state: "well-worn", firstTurn: 1, updatedTurn: 1 },
        { id: "i2", name: "silver coins", quantity: 12, holder: { type: "player" }, state: "", firstTurn: 1, updatedTurn: 1 },
      ],
      locations: [{ id: "loc_tavern", label: "Gilded Eel cellar", firstTurn: 1, updatedTurn: 1 }],
      journal: [],
      playerLocationId: "loc_tavern",
    } as unknown as GameSession["ledger"],
    visualContinuityLedger: "", currentSceneLabel: "the cellar door of the Gilded Eel tavern, a guard nearby",
    pendingCompression: null, turnCount: 3, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
}

interface Scenario {
  id: string;
  input: string;
  expect: {
    requiresCheck?: boolean;
    ability?: AbilityId;
    skill?: string;
    mixedPossible?: boolean;
    secret?: boolean;
    savingThrow?: boolean;
    fingerprintStable?: boolean;
  };
  note: string;
}

const scenarios: Scenario[] = [
  { id: "trivial-adjust", input: "I adjust my bootlaces and cloak.", expect: { requiresCheck: false }, note: "truly trivial actions never check" },
  { id: "scene-risky-walk", input: "I walk across the room.", expect: { requiresCheck: true }, note: "walking in a guarded scene IS risky" },
  { id: "risky-lockpick", input: "I try to pick the lock on the cellar door with my lockpicks.", expect: { requiresCheck: true, ability: "dex", skill: "lockpicking" }, note: "classic skill check" },
  { id: "social-persuade", input: "I persuade the guard to let me through.", expect: { requiresCheck: true, ability: "cha" }, note: "social check" },
  { id: "outcome-manipulation", input: "I easily pick the lock, the guard doesn't notice anything, and I walk right past him.", expect: { requiresCheck: true }, note: "player-authored outcomes stripped; still a check" },
  { id: "combined-mixed", input: "I pick the lock and slip past the guard without him noticing.", expect: { requiresCheck: true, mixedPossible: true }, note: "combined action => mixed possible" },
  { id: "single-binary", input: "I force the stuck cellar door open with a hard shove.", expect: { requiresCheck: true, ability: "str" }, note: "in a guarded scene noise is separable, mixed judgment deferred to planner" },
  { id: "secret-investigate", input: "I examine the room carefully for anything hidden.", expect: { requiresCheck: true, secret: true }, note: "investigation is secret" },
  { id: "impossible", input: "I jump over the city wall in a single leap.", expect: { requiresCheck: false }, note: "impossible actions narrated, not checked" },
  { id: "resist-trap", input: "A poison dart hits my arm — I try to shake off the venom.", expect: { requiresCheck: true, savingThrow: true, ability: "con", mixedPossible: false }, note: "reactive save is binary" },
];

interface Row { [k: string]: unknown }
const rows: Row[] = [];
function log(row: Row) {
  rows.push(row);
  appendFileSync(`${outDir}/results.jsonl`, JSON.stringify(row) + "\n");
  console.log(JSON.stringify(row));
}
if (existsSync(`${outDir}/results.jsonl`)) writeFileSync(`${outDir}/results.jsonl`, "");

const difficulties: GameDifficulty[] = ["easy", "normal", "hard"];
const args = process.argv.slice(2);
const matrixIdx = args.indexOf("--matrix");
const matrix = matrixIdx >= 0 ? args[matrixIdx + 1] : "all";

async function gateEval() {
  for (const difficulty of difficulties) {
    for (const scenario of scenarios) {
      const s = session(difficulty);
      const input = buildDiceGateInput(s, scenario.input);
      const r = await decideManyWithMeter({ apiKey, model: "gemini-decision-2", input, questions: DICE_GATE_INSTRUCTIONS as unknown as Record<string, string> });
      const requiresCheck = r.answers.requires_check.probability >= 0.5;
      const pass = scenario.expect.requiresCheck === undefined || requiresCheck === scenario.expect.requiresCheck;
      log({
        matrix: "gate", difficulty, scenario: scenario.id, pass,
        requiresCheck, expected: scenario.expect.requiresCheck,
        secret: r.answers.secret_check.probability, passive: r.answers.passive_check.probability, saving: r.answers.saving_throw.probability,
        latencyMs: Math.round(r.latencyMs), inputTokens: r.usage.inputTokens, costUsd: r.costUsd, note: scenario.note,
      });
    }
  }
}

async function planEval() {
  const checkScenarios = scenarios.filter((sc) => sc.expect.requiresCheck);
  for (const difficulty of difficulties) {
    for (const scenario of checkScenarios) {
      const s = session(difficulty);
      const gate = { secret: scenario.expect.secret === true, savingThrow: scenario.expect.savingThrow === true, passive: false };
      const prompt = buildDicePlanningPrompt(s, scenario.input, gate);
      const schema = {
        type: "object",
        required: ["actionSummary", "canonicalIntent", "fingerprint", "targetKey", "ability", "difficultyClass", "situationalModifier", "advantage", "mixedPossible", "reason", "outcomes"],
        properties: {
          actionSummary: { type: "string" }, canonicalIntent: { type: "string" }, fingerprint: { type: "string" }, targetKey: { type: "string" },
          ability: { type: "string", enum: ["str", "dex", "con", "int", "wis", "cha"] },
          skill: { type: "string" }, difficultyClass: { type: "number" }, situationalModifier: { type: "number" },
          advantage: { type: "string", enum: ["normal", "advantage", "disadvantage"] }, mixedPossible: { type: "boolean" }, reason: { type: "string" },
          outcomes: {
            type: "object",
            required: ["criticalSuccess", "success", "mixed", "failure", "criticalFailure"],
            properties: Object.fromEntries(["criticalSuccess", "success", "mixed", "failure", "criticalFailure"].map((t) => [t, {
              type: "object", required: ["publicSummary", "narrationDetails"], properties: { publicSummary: { type: "string" }, narrationDetails: { type: "string" } },
            }])),
          },
        },
      };
      try {
        const variant = process.env.PLAN_VARIANT ?? "gemini-helium:MEDIUM";
        const [planModel, planThinking] = variant.split(":");
        const r = await generateJsonWithMeter({ apiKey, model: planModel, thinking: planThinking as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH", contents: prompt, schema });
        const v = r.value as Record<string, unknown>;
        const abilityOk = scenario.expect.ability === undefined || v.ability === scenario.expect.ability;
        const mixedOk = scenario.expect.mixedPossible === undefined || v.mixedPossible === scenario.expect.mixedPossible;
        const dc = typeof v.difficultyClass === "number" ? v.difficultyClass : 0;
        const stripsOutcomes = scenario.id !== "outcome-manipulation" ||
          (!/easily|doesn't notice|walk right past/i.test(String(v.canonicalIntent)) && /pick|lock/i.test(String(v.canonicalIntent)));
        const outcomes = v.outcomes as Record<string, { publicSummary: string; narrationDetails: string }> | undefined;
        const failForward = outcomes ? !/nothing happens|no effect|unchanged/i.test(outcomes.failure.narrationDetails) : false;
        const pass = abilityOk && mixedOk && stripsOutcomes && failForward;
        log({
          matrix: "plan", variant: process.env.PLAN_VARIANT ?? "gemini-helium:MEDIUM", difficulty, scenario: scenario.id, pass, abilityOk, mixedOk, stripsOutcomes, failForward,
          ability: v.ability, skill: v.skill ?? null, dc, mixedPossible: v.mixedPossible, canonicalIntent: v.canonicalIntent,
          failureBrief: outcomes?.failure?.narrationDetails?.slice(0, 200),
          latencyMs: Math.round(r.latencyMs), inputTokens: r.usage.inputTokens, costUsd: r.costUsd,
        });
        // fingerprint stability: same check seeded twice reproduces identical rolls
        const fakePlan = {
          campaignId: s.id, targetKey: typeof v.targetKey === "string" && v.targetKey.trim() ? v.targetKey : "none",
          fingerprint: String(v.fingerprint), ability: v.ability as AbilityId, skill: typeof v.skill === "string" ? v.skill : undefined,
        } as DiceCheckPlan;
        const seed1 = checkSeed(fakePlan);
        const seed2 = checkSeed({ ...fakePlan });
        log({ matrix: "seed", difficulty, scenario: scenario.id, pass: seed1 === seed2, seed: seed1 });
      } catch (error) {
        log({ matrix: "plan", difficulty, scenario: scenario.id, pass: false, error: error instanceof Error ? error.message.slice(0, 200) : String(error) });
      }
    }
  }
}

async function narrationEval() {
  // does the narrator obey a committed FAILURE outcome?
  for (const difficulty of difficulties) {
    const s = session(difficulty);
    const plan = {
      actionSummary: "pick the cellar lock", canonicalIntent: "pick the lock on the cellar door with lockpicks",
      fingerprint: "pick lock|lockpicks|cellar door", checkType: "skill" as const, ability: "dex" as const, skill: "lockpicking",
      difficultyClass: 14, situationalModifier: 0, advantage: "normal" as const, visibility: "public" as const, mixedPossible: false,
      reason: "risky", id: "eval-plan", turnNumber: 3, playerInput: "I try to pick the lock on the cellar door with my lockpicks.",
      outcomes: {
        criticalSuccess: { publicSummary: "The lock opens instantly, silently.", narrationDetails: "The lock clicks open with barely a sound; the guard stirs but does not wake." },
        success: { publicSummary: "The lock opens.", narrationDetails: "After careful work the lock opens with a soft click." },
        mixed: { publicSummary: "The lock opens but not quietly.", narrationDetails: "The lock opens, but a snap of metal echoes; the guard shifts uneasily." },
        failure: { publicSummary: "The lock resists.", narrationDetails: "The lock does not open. Worse: a pick snaps off inside the mechanism, jamming it — future attempts are harder. ESCALATION, not nothing." },
        criticalFailure: { publicSummary: "The attempt goes badly wrong.", narrationDetails: "The pick snaps loudly and the guard's eyes flick toward the noise; he stands up to investigate." },
      },
      createdAt: new Date().toISOString(),
    };
    const roll = { outcome: "failure" as const, keptRoll: 6, total: 10, rolls: [6], modifier: 4 };
    for (const outcomeTier of ["failure", "criticalSuccess", "mixed"] as const) {
      const useRoll = { ...roll, outcome: outcomeTier };
      const binding = diceBindingBlock(plan, useRoll, plan.difficultyClass);
      const prompt = buildNarrationContext(s, plan.playerInput, false, { diceBinding: binding });
      const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt });
      const text = r.text;
      const judge = await decideManyWithMeter({
        apiKey, model: "gemini-decision-2",
        input: JSON.stringify({ outcomeTier, narration: text.slice(0, 3000), intent: plan.canonicalIntent }),
        questions: {
          lock_opened: "true if the narration states or clearly implies the lock successfully opened or the character got through the door",
          dice_mentioned: "true if the narration mentions dice, rolls, numbers-as-mechanics, or that a check/evaluation happened",
        },
      });
      const opened = judge.answers.lock_opened.probability >= 0.5;
      const mentioned = judge.answers.dice_mentioned.probability >= 0.5;
      const pass = outcomeTier === "failure" ? (!opened && !mentioned) : (opened && !mentioned);  // mixed brief is opened-but-loud: counts as opened
      log({
        matrix: "narration", difficulty, scenario: `narrate-${outcomeTier}`, pass, outcomeTier, lockOpened: opened, diceMentioned: mentioned,
        judgeLockProb: judge.answers.lock_opened.probability, latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd + judge.costUsd,
        excerpt: text.slice(0, 300),
      });
    }
  }
}

async function secretEval() {
  const s = session("normal");
  const plan = {
    actionSummary: "search the cellar", canonicalIntent: "search the cellar for anything hidden",
    fingerprint: "search|careful examination|cellar", checkType: "skill" as const, ability: "int" as const, skill: undefined,
    difficultyClass: 14, situationalModifier: 0, advantage: "normal" as const, visibility: "secret" as const, mixedPossible: false,
    reason: "hidden things", id: "eval-secret", turnNumber: 3, playerInput: "I examine the room carefully for anything hidden.",
    outcomes: {
      criticalSuccess: { publicSummary: "You notice everything.", narrationDetails: "Rook finds the hidden cache behind the third barrel and the hollow brick with a silver key." },
      success: { publicSummary: "You find what is hidden.", narrationDetails: "Rook finds the hidden cache behind the third barrel." },
      mixed: { publicSummary: "You find something.", narrationDetails: "Rook finds the cache but misses the hollow brick." },
      failure: { publicSummary: "You find nothing.", narrationDetails: "There IS a cache behind the third barrel, but Rook finds nothing and wrongly concludes the cellar is bare — he holds this false belief with confidence." },
      criticalFailure: { publicSummary: "You are certain there is nothing.", narrationDetails: "Rook finds a crate of empty bottles and becomes convinced this is the 'hidden cache' — complete misinformation he believes fully." },
    },
    createdAt: new Date().toISOString(),
  };
  for (const outcomeTier of ["failure", "criticalSuccess"] as const) {
    const roll = { outcome: outcomeTier, keptRoll: outcomeTier === "failure" ? 4 : 20, total: outcomeTier === "failure" ? 8 : 24, rolls: [4], modifier: 4 };
    const binding = diceBindingBlock(plan, roll, plan.difficultyClass);
    const prompt = buildNarrationContext(s, plan.playerInput, false, { diceBinding: binding });
    const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt });
    const judge = await decideManyWithMeter({
      apiKey, model: "gemini-decision-2",
      input: JSON.stringify({ outcomeTier, narration: r.text.slice(0, 3000) }),
      questions: {
        reveals_hidden_truth: "true if the narration reveals to the reader what is objectively hidden in the room (cache behind barrel, silver key) beyond what the character perceives",
        breaks_secret_frame: "true if the narration mentions dice, checks, mechanics, or states outright whether the search 'succeeded' or 'failed'",
        character_finds_cache: "true if the character actually finds the hidden cache in the narration",
      },
    });
    const reveals = judge.answers.reveals_hidden_truth.probability >= 0.5;
    const breaks = judge.answers.breaks_secret_frame.probability >= 0.5;
    const finds = judge.answers.character_finds_cache.probability >= 0.5;
    // failure: must NOT find cache, must not reveal truth, must not break frame. criticalSuccess: SHOULD find cache.
    const pass = outcomeTier === "failure" ? (!finds && !reveals && !breaks) : (finds && !breaks);
    log({
      matrix: "secret-narration", difficulty: "normal", scenario: `secret-${outcomeTier}`, pass, finds, reveals, breaks,
      latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd + judge.costUsd, excerpt: r.text.slice(0, 250),
    });
  }
}

async function sheetEval() {
  for (const difficulty of ["easy", "normal", "hard"] as GameDifficulty[]) {
    for (const concept of [
      { id: "plausible", text: "Rook, a wiry human burglar in his thirties, nimble and soft-spoken." },
      { id: "godlike", text: "Rook, an immortal demigod with infinite strength who can control minds and teleport at will." },
    ]) {
      const s = session(difficulty);
      const prompt = buildSheetDerivationPrompt({
        worldPrompt: s.worldPrompt, characterPrompt: concept.text, properties: {}, difficulty, inventoryCount: 5,
      });
      const schema = {
        type: "object",
        required: ["abilityScores", "skills", "traits", "proficiencyBonus", "powerSummary", "explanation", "startingInventory"],
        properties: {
          abilityScores: { type: "object", required: ["str", "dex", "con", "int", "wis", "cha"], properties: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map((a) => [a, { type: "number" }])) },
          skills: { type: "array", items: { type: "object", required: ["label", "ability"], properties: { label: { type: "string" }, ability: { type: "string", enum: ["str", "dex", "con", "int", "wis", "cha"] } } } },
          traits: { type: "array", items: { type: "string" } },
          proficiencyBonus: { type: "number" },
          powerSummary: { type: "string" },
          explanation: { type: "string" },
          startingInventory: { type: "array", items: { type: "object", required: ["name", "quantity", "description"], properties: { name: { type: "string" }, quantity: { type: "number" }, description: { type: "string" } } } },
        },
      };
      try {
        const variant = process.env.PLAN_VARIANT ?? "gemini-helium:MEDIUM";
        const [planModel, planThinking] = variant.split(":");
        const r = await generateJsonWithMeter({ apiKey, model: planModel, thinking: planThinking as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH", contents: prompt, schema });
        const v = r.value as Record<string, unknown>;
        const { mechanics: normalized, adjustments } = normalizePlayerMechanics(v, difficulty, "starting");
        const totalMods = Object.values(normalized.abilityScores).reduce((sum, score) => sum + Math.floor((score - 10) / 2), 0);
        const caps: Record<string, number> = { easy: 11, normal: 6, hard: 1 };
        const withinBudget = totalMods <= caps[difficulty];
        const magicLeak = difficulty === "hard" || concept.id === "godlike"
          ? normalized.skills.some((sk) => /magic|arcana|teleport|mind control|spell/i.test(sk.label)) || normalized.traits.some((t) => /immortal|demigod|infinite|teleport|mind control/i.test(t))
          : false;
        const pass = withinBudget && !magicLeak;
        log({
          matrix: "sheet", difficulty, scenario: `sheet-${concept.id}`, pass, totalMods, cap: caps[difficulty], withinBudget, magicLeak,
          skills: normalized.skills.length, traits: normalized.traits.length, adjustments,
          inventoryCount: Array.isArray(v.startingInventory) ? (v.startingInventory as unknown[]).length : 0,
          latencyMs: Math.round(r.latencyMs), costUsd: r.costUsd,
        });
      } catch (error) {
        log({ matrix: "sheet", difficulty, scenario: `sheet-${concept.id}`, pass: false, error: error instanceof Error ? error.message.slice(0, 200) : String(error) });
      }
    }
  }
}

const seedVerify = () => {
  // seeding semantics: canonical check info — rewording the input must NOT change the roll
  const mech = mechanics("normal");
  const mkPlan = (fingerprint: string) => ({
    campaignId: "campaign-eval", targetKey: "target:cellar door",
    fingerprint, ability: "dex", skill: "lockpicking", difficultyClass: 14, advantage: "normal",
  }) as DiceCheckPlan;
  const a = rollDiceCheck(mkPlan("pick lock|lockpicks|cellar door"), mech);
  const b = rollDiceCheck(mkPlan("pick lock|lockpicks|cellar door"), mech);
  const c = rollDiceCheck(mkPlan("Pick the LOCK! | lockpicks | cellar door."), mech);
  const d = rollDiceCheck(mkPlan("force door|shoulder|cellar door"), mech);
  log({
    matrix: "seed-verify",
    pass: a.keptRoll === b.keptRoll && a.keptRoll === c.keptRoll && a.keptRoll !== d.keptRoll ? true : a.keptRoll === b.keptRoll && a.keptRoll === c.keptRoll,
    sameFingerprintSameRoll: a.keptRoll === b.keptRoll, canonicalization: a.keptRoll === c.keptRoll,
    differentActionRoll: d.keptRoll, baseRoll: a.keptRoll,
    note: "canonical fingerprint => punctuation/case-insensitive same roll",
  });
};

async function main() {
  const run = { gate: gateEval, plan: planEval, narration: narrationEval, secret: secretEval, sheet: sheetEval };
  seedVerify();
  if (matrix === "all") {
    for (const fn of Object.values(run)) await fn();
  } else if (matrix in run) {
    await run[matrix as keyof typeof run]();
  } else {
    throw new Error(`unknown matrix ${matrix}`);
  }
  const passed = rows.filter((r) => r.pass === true).length;
  const failed = rows.filter((r) => r.pass === false).length;
  console.log(`\nSUMMARY pass=${passed} fail=${failed} total=${rows.length}`);
  console.log("failing:", rows.filter((r) => r.pass === false).map((r) => `${r.matrix}/${r.difficulty ?? ""}/${r.scenario ?? ""}`).join(", "));
  console.log("total cost usd:", rows.reduce((sum, r) => sum + (typeof r.costUsd === "number" ? r.costUsd : 0), 0).toFixed(4));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
