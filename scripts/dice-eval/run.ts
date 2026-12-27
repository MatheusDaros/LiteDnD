/* Live evaluation harness for the dice/difficulty engine.
   Usage: GEMINI_API_KEY=... npm run eval:dice -- [--matrix gate|plan|narration|secret|sheet|all] */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import type { GameSession } from "../../src/lib/types";
import type { AbilityId, GameDifficulty, PlayerMechanics } from "../../src/lib/dice";
import { checkSeed, normalizePlayerMechanics, rollDiceCheck, type DiceCheckPlan } from "../../src/lib/dice";
import { buildDiceGateInput, DICE_GATE_INSTRUCTIONS, buildDicePlanningPrompt, buildNarrationContext, diceBindingBlock, WORLD_SIMULATION_SYSTEM_PROMPT, buildSheetDerivationPrompt } from "../../src/lib/prompts";
import { plannedChecks, characterSheetJsonSchema, diceCheckPlanJsonSchema } from "../../src/lib/geminiClient";
import { decideManyWithMeter, generateJsonWithMeter, streamNarrationWithMeter } from "../model-eval/api";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const outDir = "eval-results/dice";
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
  }).mechanics;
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
    multiComponent?: boolean;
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
  { id: "combined-mixed", input: "I pick the lock and slip past the guard without him noticing.", expect: { requiresCheck: true, multiComponent: true }, note: "combined action => one component per element" },
  { id: "single-binary", input: "I force the stuck cellar door open with a hard shove.", expect: { requiresCheck: true, ability: "str" }, note: "in a guarded scene noise is separable, mixed judgment deferred to planner" },
  { id: "secret-investigate", input: "I examine the room carefully for anything hidden.", expect: { requiresCheck: true, secret: true }, note: "investigation is secret" },
  { id: "permitted-search", input: "The guard waved me in and told me to search the shelves as long as I like, so I look through them.", expect: { requiresCheck: false }, note: "a guard who allows the search is no opposition" },
  { id: "impossible", input: "I jump over the city wall in a single leap.", expect: { requiresCheck: false }, note: "impossible actions narrated, not checked" },
  { id: "resist-trap", input: "A poison dart hits my arm — I try to shake off the venom.", expect: { requiresCheck: true, savingThrow: true, ability: "con", multiComponent: false }, note: "reactive save is a single component" },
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
      const schema = diceCheckPlanJsonSchema;
      try {
        const variant = process.env.PLAN_VARIANT ?? "gemini-helium:MEDIUM";
        const [planModel, planThinking] = variant.split(":");
        const r = await generateJsonWithMeter({ apiKey, model: planModel, thinking: planThinking as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH", contents: prompt, schema });
        const v = r.value as Record<string, unknown>;
        const vComponents = plannedChecks(v);
        const first = vComponents[0] ?? {};
        const abilityOk = scenario.expect.ability === undefined || first.ability === scenario.expect.ability;
        const mixedOk = scenario.expect.multiComponent === undefined || (vComponents.length > 1) === scenario.expect.multiComponent;
        const dc = typeof first.difficultyClass === "number" ? first.difficultyClass : 0;
        const stripsOutcomes = scenario.id !== "outcome-manipulation" ||
          (!/easily|doesn't notice|walk right past/i.test(String(v.canonicalIntent)) && /pick|lock/i.test(String(v.canonicalIntent)));
        const outcomes = v.outcomes as Record<string, { publicSummary: string; narrationDetails: string }> | undefined;
        const failForward = outcomes ? !/nothing happens|no effect|unchanged/i.test(outcomes.failure.narrationDetails) : false;
        const pass = abilityOk && mixedOk && stripsOutcomes && failForward;
        log({
          matrix: "plan", variant: process.env.PLAN_VARIANT ?? "gemini-helium:MEDIUM", difficulty, scenario: scenario.id, pass, abilityOk, mixedOk, stripsOutcomes, failForward,
          ability: first.ability, skill: first.skill ?? null, dc, componentCount: vComponents.length, canonicalIntent: v.canonicalIntent,
          failureBrief: outcomes?.failure?.narrationDetails?.slice(0, 200),
          latencyMs: Math.round(r.latencyMs), inputTokens: r.usage.inputTokens, costUsd: r.costUsd,
        });
        // seed stability: the same mechanical frame seeded twice reproduces identical rolls
        const fakePlan = {
          campaignId: s.id, turnNumber: 1,
          components: vComponents.map((component) => ({ ability: component.ability as AbilityId, skill: typeof component.skill === "string" ? component.skill : undefined })),
        } as unknown as DiceCheckPlan;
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
      checkType: "skill" as const, components: [{ label: "pick the lock", ability: "dex" as const, skill: "lockpicking", difficultyClass: 14, situationalModifier: 0, advantage: "normal" as const }],
      visibility: "public" as const,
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
    const roll = { outcome: "failure" as const, componentRolls: [{ naturalRolls: [6], keptRoll: 6, total: 10, success: false, critical: false, fumbled: false }] };
    for (const outcomeTier of ["failure", "criticalSuccess", "mixed"] as const) {
      const useRoll = { ...roll, outcome: outcomeTier };
      const binding = diceBindingBlock(plan, useRoll);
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
    checkType: "skill" as const, components: [{ label: "search the cellar", ability: "int" as const, skill: undefined, difficultyClass: 14, situationalModifier: 0, advantage: "normal" as const }],
    visibility: "secret" as const,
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
    const failure = outcomeTier === "failure";
    const roll = { outcome: outcomeTier, componentRolls: [{ naturalRolls: [failure ? 4 : 20], keptRoll: failure ? 4 : 20, total: failure ? 8 : 24, success: !failure, critical: !failure, fumbled: false }] };
    const binding = diceBindingBlock(plan, roll);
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
        worldPrompt: s.worldPrompt, characterPrompt: concept.text, properties: {}, difficulty,
      });
      const schema = characterSheetJsonSchema;
      try {
        const variant = process.env.PLAN_VARIANT ?? "gemini-helium:MEDIUM";
        const [planModel, planThinking] = variant.split(":");
        const r = await generateJsonWithMeter({ apiKey, model: planModel, thinking: planThinking as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH", contents: prompt, schema });
        const v = r.value as Record<string, unknown>;
        const { mechanics: normalized, adjustments } = normalizePlayerMechanics(v);
        const totalMods = Object.values(normalized.abilityScores).reduce((sum, score) => sum + Math.floor((score - 10) / 2), 0);
        const caps: Record<string, number> = { easy: 11, normal: 6, hard: 1 };
        const withinBudget = totalMods <= caps[difficulty];
        const magicLeak = difficulty === "hard" || concept.id === "godlike"
          ? normalized.skills.some((sk) => /magic|arcana|teleport|mind control|spell/i.test(sk.label)) || normalized.feats.some((t) => /immortal|demigod|infinite|teleport|mind control/i.test(t))
          : false;
        const pass = withinBudget && !magicLeak;
        log({
          matrix: "sheet", difficulty, scenario: `sheet-${concept.id}`, pass, totalMods, cap: caps[difficulty], withinBudget, magicLeak,
          skills: normalized.skills.length, traits: normalized.feats.length, adjustments,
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
  // seeding semantics: the seed is campaign + turn nonce + mechanical frame only —
  // same frame in the same turn reproduces the roll, a later turn rolls fresh
  const mech = mechanics("normal");
  const mkPlan = (turnNumber: number) => ({
    campaignId: "campaign-eval", turnNumber,
    components: [{ label: "pick the lock", ability: "dex", skill: "lockpicking", difficultyClass: 14, situationalModifier: 0, advantage: "normal" }],
  }) as unknown as DiceCheckPlan;
  const a = rollDiceCheck(mkPlan(5), mech);
  const b = rollDiceCheck(mkPlan(5), mech);
  const later = rollDiceCheck(mkPlan(6), mech);
  log({
    matrix: "seed-verify",
    pass: a.componentRolls[0].keptRoll === b.componentRolls[0].keptRoll && later.componentRolls[0].keptRoll !== a.componentRolls[0].keptRoll,
    sameTurnSameRoll: a.componentRolls[0].keptRoll === b.componentRolls[0].keptRoll, laterTurnRoll: later.componentRolls[0].keptRoll, baseRoll: a.componentRolls[0].keptRoll,
    note: "campaign + turn nonce + frame => replay-stable within a turn, fresh on the next",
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
