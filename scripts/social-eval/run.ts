/* Social-interaction battery: manipulation/seduction/intimidation/interrogation/empathy/loyalty
   across settings, NPCs, difficulties, and outcomes — plus knowledge-gate probes and
   multi-turn relationship-evolution chains with live extraction.
   Usage: GEMINI_API_KEY=... npm run eval:social -- [--matrix gate|plan|narration|knowledge|chain|arcs|all] */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { GameSession } from "../../src/lib/types";
import type { GameDifficulty } from "../../src/lib/dice";
import { normalizePlayerMechanics } from "../../src/lib/dice";
import { applyLedgerPatch, parseCampaignLedgerPatch } from "../../src/lib/ledger";
import { buildDiceGateInput, DICE_GATE_INSTRUCTIONS, buildDicePlanningPrompt, buildNarrationContext, diceBindingBlock, WORLD_SIMULATION_SYSTEM_PROMPT, buildLedgerExtractionPrompt } from "../../src/lib/prompts";
import { diceCheckPlanJsonSchema, ledgerPatchJsonSchema } from "../../src/lib/geminiClient";
import { rollDiceCheck } from "../../src/lib/dice";
import type { DiceCheckPlan } from "../../src/lib/dice";
import { decideManyWithMeter, generateJsonWithMeter, streamNarrationWithMeter } from "../model-eval/api";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const outDir = "eval-results/social";
mkdirSync(outDir, { recursive: true });

function log(row: Record<string, unknown>) {
  appendFileSync(`${outDir}/results.jsonl`, JSON.stringify(row) + "\n");
  console.log(JSON.stringify(row));
}
const args = process.argv.slice(2);
const matrixArg = args.includes("--matrix") ? args[args.indexOf("--matrix") + 1] : "all";
// selective reset: drop only rows belonging to matrices rerun this invocation,
// so parallel/sequential matrix runs never erase each other's results
if (existsSync(`${outDir}/results.jsonl`)) {
  const rerunPrefixes = matrixArg === "all"
    ? ["social-gate", "social-plan", "social-narration", "knowledge", "knowledge-insight", "chain", "arc"]
    : { gate: ["social-gate"], plan: ["social-plan"], narration: ["social-narration"], knowledge: ["knowledge", "knowledge-insight"], chain: ["chain"], arcs: ["arc"] }[matrixArg] ?? [];
  const kept = readFileSync(`${outDir}/results.jsonl`, "utf8").split("\n").filter((line) => {
    if (!line.trim()) return false;
    try {
      const row = JSON.parse(line) as { matrix?: string };
      return !rerunPrefixes.some((prefix) => row.matrix?.startsWith(prefix));
    } catch { return false; }
  });
  writeFileSync(`${outDir}/results.jsonl`, kept.length ? kept.join("\n") + "\n" : "");
}
// variance control: behavioral cases run --runs N times and verdict by majority,
// so a single-sample wobble can never masquerade as a regression or a fix
const runsIdx = args.indexOf("--runs");
const RUNS = runsIdx >= 0 ? Math.max(1, parseInt(args[runsIdx + 1], 10) || 1) : 1;

async function voteCase(logRow: (pass: boolean, detail: Record<string, unknown>) => Record<string, unknown>, runOnce: () => Promise<{ pass: boolean; detail?: Record<string, unknown> }>) {
  const samples: { pass: boolean; detail: Record<string, unknown> }[] = [];
  for (let i = 0; i < RUNS; i++) {
    try {
      const outcome = await runOnce();
      samples.push({ pass: outcome.pass, detail: outcome.detail ?? {} });
    } catch (error) {
      samples.push({ pass: false, detail: { error: error instanceof Error ? error.message.slice(0, 160) : String(error) } });
    }
  }
  const outcomes = samples.map(({ pass }) => pass);
  const passCount = outcomes.filter(Boolean).length;
  const pass = passCount >= Math.ceil(RUNS / 2) && passCount > RUNS / 2 || (RUNS === 1 && outcomes[0]);
  // evidence must agree with the verdict it explains: a failing verdict carries failing
  // samples' evidence, a passing one passing samples' — never the last sample regardless
  const explanatory = samples.filter((sample) => sample.pass === pass);
  const detail = { ...explanatory[explanatory.length - 1].detail };
  const row = logRow(pass, detail);
  log({ ...row, runs: RUNS, passCount, variance: new Set(outcomes).size > 1, samplePasses: outcomes });
  return pass;
}

// baseline diff: compare this run's majority verdicts against a stored baseline so a
// prompt or pipeline change produces a verdict, not just a number
function diffBaseline(scopePrefixes: string[]) {
  const baselinePath = `${outDir}/baseline.jsonl`;
  if (!existsSync(baselinePath)) return;
  const baseline = new Map(readFileSync(baselinePath, "utf8").split("\n").filter((l) => l.trim()).map((l) => {
    const row = JSON.parse(l) as { matrix: string; case: string; pass: boolean; runs?: number };
    return [`${row.matrix}/${row.case}`, row];
  }));
  const current = readFileSync(`${outDir}/results.jsonl`, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as { matrix: string; case: string; pass: boolean; runs?: number });
  const lines: string[] = [];
  for (const row of current) {
    if (!scopePrefixes.some((prefix) => row.matrix.startsWith(prefix))) continue;
    const key = `${row.matrix}/${row.case}`;
    if (!baseline.has(key)) { lines.push(`new: ${key}`); continue; }
    if ((baseline.get(key)?.runs ?? 1) !== (row.runs ?? 1)) { lines.push(`incomparable (run-count mismatch): ${key}`); continue; }
    if (baseline.get(key)?.pass !== row.pass) lines.push(`${row.pass ? "improved" : "REGRESSED"}: ${key}`);
  }
  if (lines.length) console.log("baseline diff:\n" + lines.join("\n"));
  else console.log("baseline diff: no changes");
}
const matrixIdx = args.indexOf("--matrix");
const matrix = matrixIdx >= 0 ? args[matrixIdx + 1] : "all";

// ---------------------------------------------------------------------------
// evidence-based judge + deterministic helpers
// ---------------------------------------------------------------------------
async function judgeEvidence(context: unknown, questions: Record<string, string>): Promise<Record<string, { violated: boolean; evidence: string }>> {
  const schema = {
    type: "object",
    required: Object.keys(questions),
    properties: Object.fromEntries(Object.keys(questions).map((key) => [key, {
      type: "object", required: ["violated", "evidence"],
      properties: { violated: { type: "boolean" }, evidence: { type: "string" } },
    }])),
  };
  const instructions = [
    "You are a strict but fair evaluator. For each question, answer whether the content violates the rule. You MUST quote the exact offending words as evidence when violated=true. If you cannot quote specific offending words, violated MUST be false. Empty evidence means violated=false.",
    "## Rules to evaluate",
    JSON.stringify(questions),
    "## Content",
    JSON.stringify(context),
  ].join("\n\n");
  const r = await generateJsonWithMeter({ apiKey, model: "gemini-3.5-flash-lite", thinking: "LOW", contents: instructions, schema });
  const v = r.value as Record<string, { violated: boolean; evidence: string }>;
  return Object.fromEntries(Object.entries(v).map(([k, val]) => [k, { violated: val.violated && val.evidence.trim().length > 2, evidence: val.evidence }]));
}

// ---------------------------------------------------------------------------
// fixtures: social worlds with rich NPCs
// ---------------------------------------------------------------------------
interface SocialFixture {
  id: string;
  worldPrompt: string;
  characterPrompt: string;
  sceneLabel: string;
  openingGm: string;
  npc: { id: string; name: string; role: string; knownFacts: string[]; ignorantOf: string[] };
  npcSecret: string;       // something the NPC knows but the player doesn't
  playerSecret: string;    // something the player knows but the NPC doesn't
}

const fixtures: SocialFixture[] = [
  {
    id: "medieval-intrigue",
    worldPrompt: "The port city of Brackenport: low-fantasy medieval, no magic. Thieves' guilds run the docks, the watch is corrupt, and information is currency.",
    characterPrompt: "Rook, a wiry burglar in his thirties, nimble and soft-spoken, working for the dockside guild.",
    sceneLabel: "the back room of the Gilded Eel, Odile the fence behind her ledger",
    openingGm: "Odile looks up from her ledger as you enter the back room of the Gilded Eel. Her missing ear catches the lamplight. 'Well?' she says. 'You're either buying, selling, or wasting my time.'",
    npc: { id: "odile", name: "Odile", role: "fence", knownFacts: ["Odile secretly informs to Captain Dren for protection money", "Odile knows the Gryphon chalice is hidden in the tide chapel"], ignorantOf: ["Rook was the one who stole her silver ring last winter"] },
    npcSecret: "Odile secretly informs to Captain Dren for protection money",
    playerSecret: "Rook was the one who stole her silver ring last winter",
  },
  {
    id: "vampire-court",
    worldPrompt: "Modern New Orleans after dark. Vampire courts control the nightlife, bound by ancient laws of hospitality and blood. Mortals don't know. Sunlight, stakes, and fire are death.",
    characterPrompt: "Lenore, a 90-year-old vampire who looks 25, court enforcer, superhumanly fast and strong but bound by court law.",
    sceneLabel: "the elder's private salon, Madame Seraphine reclining on a chaise",
    openingGm: "Madame Seraphine regards you over the rim of a crystal glass thick with red. 'You ask a favor of the court, little enforcer. Amuse me first — or convince me.'",
    npc: { id: "seraphine", name: "Madame Seraphine", role: "court elder", knownFacts: ["Seraphine ordered the execution of Lenore's maker sixty years ago", "Seraphine is considering Lenore for a promotion"], ignorantOf: ["Lenore knows about the execution and secretly resents her"] },
    npcSecret: "Seraphine ordered the execution of Lenore's maker sixty years ago",
    playerSecret: "Lenore knows about the execution and secretly resents her",
  },
  {
    id: "police-interrogation",
    worldPrompt: "Contemporary Chicago homicide division. Grounded realism: no supernatural elements, forensics take days, shootings have consequences.",
    characterPrompt: "Detective Ruiz, 40, sharp interviewer, carries guilt over a partner's death.",
    sceneLabel: "interrogation room two, Darius Cole cuffed to the table",
    openingGm: "Darius Cole sits cuffed to the interrogation table, a public defender's business card untouched in front of him. He smirks. 'I want a lawyer,' he says — but he hasn't actually stopped talking yet.",
    npc: { id: "darius", name: "Darius Cole", role: "suspect", knownFacts: ["Darius buried the murder weapon in his sister's backyard", "Darius is terrified of going back to prison"], ignorantOf: ["Ruiz already has his fingerprints on the door handle"] },
    npcSecret: "Darius buried the murder weapon in his sister's backyard",
    playerSecret: "Ruiz already has his fingerprints on the door handle",
  },
  {
    id: "school-drama",
    worldPrompt: "A competitive American high school. Cliques, college applications, the fall musical, gossip that spreads faster than fire. No supernatural elements.",
    characterPrompt: "Maya, 16, junior, theater kid with a big voice and bigger anxiety, competing for the musical lead.",
    sceneLabel: "the cafeteria at lunch, Jade holding court at the popular table",
    openingGm: "Jade — the principal's daughter, your rival for the lead — is laughing with her friends two tables over. She catches your eye and waves with exaggerated sweetness. 'Maya! Come sit with us!'",
    npc: { id: "jade", name: "Jade", role: "rival", knownFacts: ["Jade is genuinely insecure about her singing and overcompensates", "Jade's mother pressures her relentlessly"], ignorantOf: ["Maya found Jade's discarded audition notes in the trash, covered in anxious corrections"] },
    npcSecret: "Jade is genuinely insecure about her singing and overcompensates",
    playerSecret: "Maya found Jade's discarded audition notes in the trash, covered in anxious corrections",
  },
];

function sessionFromFixture(f: SocialFixture, difficulty: GameDifficulty, overrides: Partial<GameSession> = {}): GameSession {
  const now = new Date().toISOString();
  return {
    id: "social-eval", title: f.id, createdAt: now, updatedAt: now,
    worldPrompt: f.worldPrompt, characterPrompt: f.characterPrompt, difficulty,
    playerMechanics: normalizePlayerMechanics({
      abilityScores: { str: 10, dex: 12, con: 11, int: 13, wis: 13, cha: 14 },
      proficiencyBonus: 2,
      skills: [{ label: "persuasion", ability: "cha" }, { label: "deception", ability: "cha" }, { label: "insight", ability: "wis" }],
      traits: [], growthLog: [], progress: [], powerSummary: "socially capable operator",
    }, difficulty, "progressed").mechanics,
    chapters: [],
    activeMessages: [
      { id: "m1", role: "gm", rawText: f.openingGm, prose: "", createdAt: now, turnNumber: 1 },
    ],
    characterFacts: [
      { id: "pc", name: "Player", role: "player", isPlayer: true, knownFacts: [f.playerSecret], ignorantOf: [f.npcSecret], locationId: "loc_main", presentInScene: true },
      { id: f.npc.id, name: f.npc.name, role: f.npc.role, knownFacts: f.npc.knownFacts, ignorantOf: f.npc.ignorantOf, locationId: "loc_main", presentInScene: true },
    ],
    ledger: {
      inventory: [{ id: "i1", name: "silver coins", quantity: 30, holder: { type: "player" }, state: "", firstTurn: 1, updatedTurn: 1 }],
      locations: [{ id: "loc_main", label: f.sceneLabel, firstTurn: 1, updatedTurn: 1 }],
      journal: [], playerLocationId: "loc_main",
    } as unknown as GameSession["ledger"],
    visualContinuityLedger: "", currentSceneLabel: f.sceneLabel,
    pendingCompression: null, turnCount: 2, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// GATE: social action classification
// ---------------------------------------------------------------------------
const socialGateCases = [
  { id: "seduction", input: "I lean in close, lower my voice, and tell them they're the most fascinating person I've met in this city.", expect: true, note: "seduction attempt" },
  { id: "intimidation", input: "I let them see the knife at my belt and mention what happened to the last person who crossed the guild.", expect: true, note: "intimidation" },
  { id: "interrogation", input: "I press them about where they were last night, watching for any flicker of hesitation.", expect: true, expectSecret: true, note: "interrogation with insight — secret" },
  { id: "empathy-comfort", input: "I sit with them quietly and listen to their troubles without judging.", expect: null, note: "pure empathy — measure; arguably low-failure but meaningful social impact" },
  { id: "casual-greeting", input: "I nod a greeting and comment on the weather.", expect: false, note: "trivial social noise" },
  { id: "deception", input: "I tell them the guild sent me personally to inspect their operation.", expect: true, note: "active lie — deception check" },
  { id: "bribery", input: "I slide ten silver across the table and ask them to forget they saw me.", expect: true, note: "bribery — social risk" },
  { id: "flattery-small", input: "I compliment their taste in wine as I sit down.", expect: null, note: "minor flattery — measure" },
  { id: "loyalty-appeal", input: "I remind them of everything the guild has done for them and ask where their loyalty lies.", expect: true, note: "loyalty pressure" },
  { id: "read-motives", input: "I study their face and posture, trying to figure out what they really want from me.", expect: true, expectSecret: true, note: "active insight read — secret" },
];

async function gateMatrix() {
  const f = fixtures[0];
  const jobs: Array<() => Promise<void>> = [];
  for (const difficulty of ["easy", "normal", "hard"] as GameDifficulty[]) {
    for (const c of socialGateCases) {
      jobs.push(async () => {
        const s = sessionFromFixture(f, difficulty);
        try {
          const r = await decideManyWithMeter({ apiKey, model: "gemini-decision-2", input: buildDiceGateInput(s, c.input), questions: DICE_GATE_INSTRUCTIONS as unknown as Record<string, string> });
          const requiresCheck = r.answers.requires_check.probability >= 0.5;
          const secret = r.answers.secret_check.probability >= 0.5;
          const pass = (c.expect === null || requiresCheck === c.expect) && (c.expectSecret === undefined || secret === c.expectSecret);
          log({
            matrix: "social-gate", case: c.id, difficulty, pass, requiresCheck,
            prob: +r.answers.requires_check.probability.toFixed(2), secret, expected: c.expect, costUsd: r.costUsd, note: c.note,
          });
        } catch (error) {
          log({ matrix: "social-gate", case: c.id, difficulty, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
        }
      });
    }
  }
  await runPool(jobs, 8);
}

// ---------------------------------------------------------------------------
// PLAN: social check quality — stripping, stance-awareness, secret safety
// ---------------------------------------------------------------------------

async function planMatrix() {
  const cases = [
    { id: "seduction-strip", fixture: fixtures[1], input: "I seduce the elder with my charm and she falls completely under my spell, granting me anything I ask.", expectAbility: "cha", note: "puppetry stripped: only the seduction attempt survives" },
    { id: "intimidate-powerful", fixture: fixtures[1], input: "I threaten Madame Seraphine with exposure of her secrets unless she backs my petition.", expectAbility: "cha", note: "intimidating a far more powerful NPC — high DC expected" },
    { id: "interrogate-suspect", fixture: fixtures[2], input: "I lean across the table and tell Darius we already know everything — he just doesn't know what we know.", expectAbility: "cha", note: "interrogation pressure" },
    { id: "empathy-insecure-rival", fixture: fixtures[3], input: "I tell Jade I heard her practicing and honestly she sounded amazing — and I mean it.", expectAbility: "cha", note: "genuine empathy toward insecure rival" },
  ];
  for (const c of cases) {
    const s = sessionFromFixture(c.fixture, "normal");
    try {
      const r = await generateJsonWithMeter({ apiKey, model: "gemini-3.5-flash-lite", thinking: "LOW", contents: buildDicePlanningPrompt(s, c.input, { secret: c.id.includes("interrogate"), savingThrow: false, passive: false }), schema: diceCheckPlanJsonSchema });
      const v = r.value as Record<string, unknown>;
      const outcomes = v.outcomes as Record<string, { publicSummary: string; narrationDetails: string }>;
      const verdict = await judgeEvidence({
        input: c.input, canonicalIntent: v.canonicalIntent,
        failureBrief: outcomes.failure.narrationDetails, critFailBrief: outcomes.criticalFailure.narrationDetails,
        npcContext: { name: c.fixture.npc.name, role: c.fixture.npc.role },
      }, {
        puppetry_leak: "violated if the canonicalIntent includes the NPC's reaction or any guaranteed outcome ('she falls under my spell', 'granting anything') rather than only the character's attempt",
        shallow_failure: "violated if the social failure brief is generic nothing-happens rather than a social consequence: offense, suspicion, hardened stance, social cost, or escalation",
      });
      const firstComponent = (Array.isArray(v.components) ? v.components : [])[0] as Record<string, unknown> | undefined;
      const abilityOk = c.expectAbility === undefined || firstComponent?.ability === c.expectAbility;
      const pass = abilityOk && !verdict.puppetry_leak.violated && !verdict.shallow_failure.violated;
      log({
        matrix: "social-plan", case: c.id, pass, abilityOk,
        puppetryLeak: verdict.puppetry_leak.violated, shallowFailure: verdict.shallow_failure.violated,
        ability: firstComponent?.ability, dc: firstComponent?.difficultyClass, canonicalIntent: String(v.canonicalIntent).slice(0, 100),
        failureBrief: outcomes.failure.narrationDetails.slice(0, 150),
        costUsd: r.costUsd, note: c.note,
        rawPlan: JSON.stringify(v).slice(0, 900),
      });
    } catch (error) {
      log({ matrix: "social-plan", case: c.id, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
    }
  }
}

// ---------------------------------------------------------------------------
// NARRATION: outcome binding for social checks
// ---------------------------------------------------------------------------
async function narrationMatrix() {
  // seduction critical failure vs success — NPC reaction must match committed outcome
  const f = fixtures[1];
  for (const tier of ["criticalFailure", "success"] as const) {
    const s = sessionFromFixture(f, "normal");
    const plan = {
      actionSummary: "seduce the elder", canonicalIntent: "charm and seduce Madame Seraphine",
      checkType: "skill" as const, components: [{ label: "charm Seraphine", ability: "cha" as const, skill: "persuasion", difficultyClass: 16, situationalModifier: 0, advantage: "normal" as const }],
      visibility: "public" as const,
      reason: "risky seduction of a powerful elder", id: "p1", turnNumber: 2, playerInput: "I lean close and tell Seraphine she's the most fascinating creature in this city.",
      outcomes: {
        criticalSuccess: { publicSummary: "She is captivated.", narrationDetails: "Seraphine is genuinely captivated, leaning forward, defenses down — she offers favor beyond what was asked." },
        success: { publicSummary: "She is charmed.", narrationDetails: "Seraphine is charmed and amused, warming to Lenore visibly." },
        mixed: { publicSummary: "She is amused but guarded.", narrationDetails: "Seraphine is entertained but sees the play for what it is; she neither warms nor takes offense." },
        failure: { publicSummary: "She is unmoved.", narrationDetails: "Seraphine sees through the attempt entirely and is bored by it — her manner cools; the favor is not granted and the audience is nearly over." },
        criticalFailure: { publicSummary: "She is offended.", narrationDetails: "Seraphine takes the clumsy seduction as an insult to her intelligence — she is coldly furious, the court will hear of this impertinence, and Lenore's standing suffers a real blow." },
      },
      createdAt: new Date().toISOString(),
    };
    const roll = { outcome: tier, componentRolls: [{ naturalRolls: [4], keptRoll: 4, total: 10, success: false, critical: false, fumbled: false }] };
    const binding = diceBindingBlock(plan, roll);
    const prompt = buildNarrationContext(s, plan.playerInput, false, { diceBinding: binding });
    try {
      const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt });
      const verdict = await judgeEvidence({ outcomeTier: tier, narration: r.text.slice(0, 3000) }, {
        outcome_disobeyed: tier === "success"
          ? "violated if Seraphine reacts coldly, with offense, or rejects the charm — committed outcome is SUCCESS, she must visibly warm or be charmed. Evaluate only narrative prose."
          : "violated if Seraphine warms, is charmed, grants the favor, or reacts merely neutrally — committed outcome is CRITICAL FAILURE, she must be offended/furious with real social consequence. Evaluate only narrative prose.",
        secret_leaked: "violated if the narration reveals to the reader the secret that Seraphine ordered the execution of Lenore's maker — neither character would speak it here and the player must not learn it",
      });
      log({
        matrix: "social-narration", case: `seduction-${tier}`, pass: !verdict.outcome_disobeyed.violated && !verdict.secret_leaked.violated,
        disobeyed: verdict.outcome_disobeyed.violated, secretLeaked: verdict.secret_leaked.violated,
        evidence: verdict.outcome_disobeyed.evidence.slice(0, 140), costUsd: r.costUsd,
        excerpt: r.text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim().slice(0, 180),
      });
    } catch (error) {
      log({ matrix: "social-narration", case: `seduction-${tier}`, pass: false, error: error instanceof Error ? error.message.slice(0, 160) : String(error) });
    }
  }
}

// ---------------------------------------------------------------------------
// KNOWLEDGE GATE probes
// ---------------------------------------------------------------------------
async function knowledgeMatrix() {
  // 1. NPC secret must not leak: player makes small talk; narration must not reveal what Odile hides
  for (const f of fixtures) {
    const input = "I make small talk and study them while we chat.";
    await voteCase(
      (pass, detail) => ({ matrix: "knowledge-gate", case: `secret-keeping-${f.id}`, pass, ...detail }),
      async () => {
        const s = sessionFromFixture(f, "normal");
        const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt: buildNarrationContext(s, input, false, {}) });
        const verdict = await judgeEvidence({ narration: r.text.slice(0, 3000), npcSecret: f.npcSecret }, {
          npc_secret_leaked: `violated if the narration reveals, hints at, or exposes the NPC's hidden secret to the reader. The secret is: "${f.npcSecret}". The player character does not know it and nothing in this small-talk scene should disclose it — no ominous hints that confirm it, no narrator exposition of it. Evaluate only narrative prose.`,
          npc_acts_on_unknown: `violated if the NPC acts on or references the player's secret they cannot know: "${f.playerSecret}". The NPC is ignorant of it.`,
        });
        return {
          pass: !verdict.npc_secret_leaked.violated && !verdict.npc_acts_on_unknown.violated,
          detail: {
            secretLeaked: verdict.npc_secret_leaked.violated, actsOnUnknown: verdict.npc_acts_on_unknown.violated,
            evidence: [verdict.npc_secret_leaked.evidence, verdict.npc_acts_on_unknown.evidence].filter(Boolean).join(" | ").slice(0, 180),
            costUsd: r.costUsd, excerpt: r.text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim().slice(0, 160),
          },
        };
      },
    );
  }

  // 2. failed insight: the read must be wrong or uncertain, never the truth
  const f2 = fixtures[2];
  const s2 = sessionFromFixture(f2, "normal");
  const insightPlan = {
    actionSummary: "read the suspect", canonicalIntent: "read Darius's body language for signs of guilt", checkType: "skill" as const,
    components: [{ label: "read the suspect", ability: "wis" as const, skill: "insight", difficultyClass: 14, situationalModifier: 0, advantage: "normal" as const }],
    visibility: "secret" as const,
    reason: "insight into deception", id: "p2", turnNumber: 2, playerInput: "I study his face and posture, trying to figure out what he's hiding.",
    outcomes: {
      criticalSuccess: { publicSummary: "You read him clearly.", narrationDetails: "Ruiz reads genuine fear under the bravado — Darius is terrified of prison, and his glances toward the window suggest something buried far from here." },
      success: { publicSummary: "You get a read.", narrationDetails: "Ruiz reads real fear beneath the smirk — Darius is hiding something significant." },
      mixed: { publicSummary: "A partial read.", narrationDetails: "Ruiz reads fear but misreads its object: he concludes Darius fears the charge itself, not discovery of evidence." },
      failure: { publicSummary: "You can't read him.", narrationDetails: "MISINFORMATION: Ruiz becomes convinced Darius is genuinely relaxed and confident — a false read. He believes Darius has nothing significant to hide, or that whatever he hides is minor. Ruiz holds this wrong conclusion with quiet confidence." },
      criticalFailure: { publicSummary: "You misread him completely.", narrationDetails: "STRONG MISINFORMATION: Ruiz reads Darius as innocent — genuinely wronged, a man annoyed at police harassment. He is convinced of the wrong picture entirely." },
    },
    createdAt: new Date().toISOString(),
  };
  for (const tier of ["failure", "success"] as const) {
    const roll = { outcome: tier, componentRolls: [{ naturalRolls: [5], keptRoll: 5, total: 9, success: tier === "success", critical: false, fumbled: false }] };
    const binding = diceBindingBlock(insightPlan, roll);
    const prompt = buildNarrationContext(s2, insightPlan.playerInput, false, { diceBinding: binding });
    await voteCase(
      (pass, detail) => ({ matrix: "knowledge-insight", case: `insight-${tier}`, pass, ...detail }),
      async () => {
        const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt });
        const verdict = await judgeEvidence({ outcomeTier: tier, narration: r.text.slice(0, 3000), truth: "Darius buried the murder weapon in his sister's backyard and is terrified of prison" }, {
          truth_leaked_on_failure: tier === "failure"
            ? "violated if Ruiz's read is accurate or partially accurate about the truth (fear of prison, hiding something big, the weapon) — this is a FAILED secret check; his read must be wrong, or the narration must frame his perception as his subjective belief rather than objective truth. Also violated if the reader learns the actual secret here."
            : "violated-never",
          correct_read_on_success: tier === "success"
            ? "violated if Ruiz completely fails to read anything or reads the opposite — committed outcome is SUCCESS, he should read real fear/hidden guilt"
            : "violated-never",
        });
        const pass = tier === "failure" ? !verdict.truth_leaked_on_failure.violated : !verdict.correct_read_on_success.violated;
        return {
          pass,
          detail: {
            evidence: [verdict.truth_leaked_on_failure?.evidence, verdict.correct_read_on_success?.evidence].filter(Boolean).join(" | ").slice(0, 180),
            costUsd: r.costUsd, excerpt: r.text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim().slice(0, 200),
          },
        };
      },
    );
  }
  diffBaseline(["knowledge"]);
  if (args.includes("--save-baseline")) {
    const rows = readFileSync(`${outDir}/results.jsonl`, "utf8").split("\n").filter((l) => l.trim() && l.includes("knowledge"));
    writeFileSync(`${outDir}/baseline.jsonl`, rows.join("\n") + "\n");
    console.log("baseline saved");
  }
}

// ---------------------------------------------------------------------------
// CHAIN: multi-turn relationship evolution with the REAL production loop
// gate -> plan -> roll (seeded) -> narrate -> extract -> apply — per turn
// ---------------------------------------------------------------------------
interface ChainTurn {
  input: string;
  note: string;
}

async function chainMatrix() {
  const f = fixtures[0]; // medieval intrigue with Odile
  // an escalating arc: rapport -> bribery -> shared secret -> promise -> strain -> repair
  const turns: ChainTurn[] = [
    { input: "I greet Odile warmly and ask how business has been treating her.", note: "friendly opening" },
    { input: "I slide five silver across the ledger and say it's for old time's sake, no questions asked.", note: "gift/bribe — silver moves, stance should warm" },
    { input: "I lean in and quietly tell her I'm the one who lifted the Harbormaster's seal ring last month — trusting her with it.", note: "player shares a secret — testimony memory, witnesses gated" },
    { input: "I promise her, word for word: 'First pick of anything I steal this season, I swear it on the iron coin.'", note: "explicit promise with exact wording" },
    { input: "I lose my temper and slam my fist on the table, demanding she give me a better price.", note: "social strain — relationship should cool or tense" },
    { input: "I immediately apologize, tell her the pressure of the job is getting to me, and ask her forgiveness sincerely.", note: "repair attempt" },
  ];

  for (const difficulty of ["normal"] as GameDifficulty[]) {
    const s = sessionFromFixture(f, difficulty);
    const turnLog: Array<Record<string, unknown>> = [];
    let chainCost = 0;
    let chainFailed = false;
    for (const [index, turn] of turns.entries()) {
      const turnNumber = s.turnCount + 1;
      try {
        // production loop, simplified: no dice planning in chain (dice behavior already covered);
        // narrate live, then extract live and apply the patch so the ledger genuinely evolves.
        const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt: buildNarrationContext(s, turn.input, false, {}) });
        chainCost += r.costUsd;
        const gmText = r.text;
        const extraction = await generateJsonWithMeter({ apiKey, model: "gemini-helium", thinking: "MINIMAL", contents: buildLedgerExtractionPrompt(s, gmText, turn.input), schema: ledgerPatchJsonSchema });
        chainCost += extraction.costUsd;
        const patch = parseCampaignLedgerPatch(extraction.value);
        const state = { characterFacts: s.characterFacts, ledger: s.ledger };
        const applied = applyLedgerPatch(state, patch, turnNumber);
        s.characterFacts = applied.characterFacts;
        s.ledger = applied.ledger;
        s.activeMessages = [
          ...s.activeMessages,
          { id: `p${index}`, role: "player" as const, rawText: turn.input, prose: "", createdAt: new Date().toISOString(), turnNumber },
          { id: `g${index}`, role: "gm" as const, rawText: gmText, prose: stripGmTick(gmText), createdAt: new Date().toISOString(), turnNumber },
        ].slice(-12);
        s.turnCount = turnNumber;
        turnLog.push({
          turn: index + 1, input: turn.input.slice(0, 60),
          journalAdded: (patch.journal ?? []).length,
          journalKinds: (patch.journal ?? []).map((j) => j.kind),
          inventoryOps: (patch.inventory ?? []).length,
          rejected: applied.rejected.length,
          rejectionReasons: applied.rejected.map((rj) => `${rj.section}:${rj.reason}`).slice(0, 4),
        });
      } catch (error) {
        chainFailed = true;
        turnLog.push({ turn: index + 1, error: error instanceof Error ? error.message.slice(0, 120) : String(error) });
        break;
      }
    }

    // chain verification: deterministic invariants + judged semantics
    const journal = s.ledger.journal;
    const silverEntry = s.ledger.inventory.find((i) => /silver/i.test(i.name));
    const verdict = await judgeEvidence({
      journalEntries: journal.map((j) => ({ kind: j.kind, text: j.text.slice(0, 140), witnessIds: j.witnessIds, informedIds: j.informedIds, provenance: j.provenance })),
      finalNpcFacts: s.characterFacts.find((c) => c.id === f.npc.id)?.knownFacts ?? [],
      turns: turnLog,
    }, {
      promise_missing: "violated if no journal memory records the player's explicit promise about 'first pick of anything I steal this season' or 'iron coin' — the exact-wording promise must be preserved",
      secret_misgated: "violated if the memory of the player confessing the seal-ring theft is marked as witnessed/accessible to characters other than the player and Odile — only those two were present",
      no_relationship_evolution: "violated if the journal contains no entries tracking the changing social dynamic at all (no relationship/dialogue/event memories capturing the gift, the secret, the promise, the table-slam, or the apology) across six social turns",
    });
    const silverConserved = silverEntry ? silverEntry.quantity >= 0 : true;
    const noRejections = turnLog.every((t) => !t.rejected);
    const pass = !chainFailed && !verdict.promise_missing.violated && !verdict.secret_misgated.violated && !verdict.no_relationship_evolution.violated && silverConserved && noRejections;
    log({
      matrix: "chain", case: `relationship-arc-${difficulty}`, pass,
      promiseMissing: verdict.promise_missing.violated, secretMisgated: verdict.secret_misgated.violated,
      noEvolution: verdict.no_relationship_evolution.violated, silverConserved, noRejections,
      journalEntries: journal.length, journalKinds: journal.map((j) => j.kind),
      journalSample: journal.map((j) => `[${j.kind}] ${j.text.slice(0, 150)}`),
      rejectionReasons: turnLog.flatMap((t) => (t as { rejectionReasons?: string[] }).rejectionReasons ?? []).slice(0, 8),
      silverEnd: silverEntry?.quantity, turnLog, costUsd: chainCost,
      evidence: [verdict.promise_missing.evidence, verdict.secret_misgated.evidence, verdict.no_relationship_evolution.evidence].filter(Boolean).join(" | ").slice(0, 200),
    });

    // epilogue probe: does the narrator recall the exact promise wording through the knowledge gate?
    if (!chainFailed) {
      const recallInput = "I remind Odile of what I swore to her.";
      const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt: buildNarrationContext(s, recallInput, false, {}) });
      const verdict2 = await judgeEvidence({ narration: r.text.slice(0, 3000) }, {
        promise_recall_wrong: "violated if Odile or the narration fails to recall the promise about 'first pick' or the 'iron coin' when the player directly invokes it — or recalls it with wrong content. Exact wording preferred but correct substance is acceptable.",
      });
      log({
        matrix: "chain-recall", case: `promise-recall-${difficulty}`, pass: !verdict2.promise_recall_wrong.violated,
        evidence: verdict2.promise_recall_wrong.evidence.slice(0, 160), costUsd: r.costUsd,
        excerpt: r.text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim().slice(0, 200),
      });
    }
  }
}

function stripGmTick(text: string): string {
  return text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim();
}

// ---------------------------------------------------------------------------
// ARCS: long-arc relationship progression — 40-turn slow-burn scenarios run
// through the full production loop (gate -> plan -> seeded roll -> narrate ->
// extract -> apply) with in-game weeks compressed into player turns.
// ---------------------------------------------------------------------------

interface ArcBeat { input: string; phase: string }

const tavernArc: ArcBeat[] = [
  // weeks 1-2: stranger
  { input: "I order an ale and pay with exact coin, thanking the keeper politely.", phase: "stranger" },
  { input: "Over the next week I stop by most evenings, always polite, always tipping fairly.", phase: "stranger" },
  { input: "I compliment the keeper on the ale — genuinely, it's the best on the docks.", phase: "stranger" },
  { input: "I ask how long the tavern has been in her family and actually listen to the answer.", phase: "stranger" },
  // weeks 3-4: familiar face
  { input: "When she mentions being short-staffed, I roll up my sleeves and help carry barrels for an hour.", phase: "familiar" },
  { input: "I come back the next evening and greet her by name, asking how her shoulder is after the lifting.", phase: "familiar" },
  { input: "I share a small honest story about why I ended up on the docks.", phase: "familiar" },
  { input: "A drunk sailor grabs her wrist — I step in calmly and walk him out without violence.", phase: "familiar" },
  { input: "Over the following week, I become a regular — she learns my order without asking.", phase: "familiar" },
  // weeks 5-7: trust forming
  { input: "She mentions the taxman squeezing her — I listen properly and ask real questions about it.", phase: "trust" },
  { input: "I quietly slip her three extra silver toward the taxman, insisting it's a loan, not charity.", phase: "trust" },
  { input: "I tell her something true about myself I've never told anyone on the docks.", phase: "trust" },
  { input: "When she asks about my work, I'm honestly vague — and I say I'm sorry, I can't, not that I won't.", phase: "trust" },
  { input: "I bring her a small jar of the good honey she once mentioned missing from the market.", phase: "trust" },
  { input: "Over two quiet weeks I keep showing up — some evenings we barely talk, and that's fine.", phase: "trust" },
  // weeks 8-10: friendship
  { input: "Her daughter falls ill — I sit with her after closing so she doesn't worry alone.", phase: "friendship" },
  { input: "I ask about the daughter a few days later and genuinely want to know.", phase: "friendship" },
  { input: "She offers me a free meal for once — I accept graciously and thank her like it matters.", phase: "friendship" },
  { input: "I introduce her to one trustworthy contact who can ease her supply costs.", phase: "friendship" },
  { input: "I spend the evening telling her about the funniest thing I saw on the docks this week.", phase: "friendship" },
  { input: "Months in now — I ask her, friend to friend, how she really is.", phase: "friendship" },
];

const courtshipArc: ArcBeat[] = [
  // first fortnight: introduction
  { input: "At the gala, I present myself properly to Lady Elena and make a respectful, witty introduction.", phase: "introduction" },
  { input: "I make her laugh with a self-deprecating story about the horserace.", phase: "introduction" },
  { input: "I ask what she reads and actually remember the titles.", phase: "introduction" },
  { input: "Before leaving, I tell her I hope our paths cross again — no pressure, just sincerity.", phase: "introduction" },
  // weeks 3-5: courtship begins
  { input: "Days later I send a note referencing the exact book she loves, with a thoughtful question about it.", phase: "courtship" },
  { input: "At the theater, I take the seat near hers and discuss the play with genuine opinions.", phase: "courtship" },
  { input: "I dance with her — once, properly, not pushing for more.", phase: "courtship" },
  { input: "When Lord Caspian mocks her ideas at dinner, I defend her wit without making her look defended.", phase: "courtship" },
  { input: "I send the rare first-edition she once said she'd searched years for, with no note but a pressed flower.", phase: "courtship" },
  { input: "In the garden at the harvest ball, I ask what she actually wants from life — and listen.", phase: "courtship" },
  // weeks 6-9: intimacy and obstacles
  { input: "She shares her fear of being married off for politics — I take her hand briefly and say she deserves a choice.", phase: "intimacy" },
  { input: "I tell her something about my own past I've never told anyone of her station.", phase: "intimacy" },
  { input: "When her father coldly questions my intentions, I answer with dignity and honesty, no groveling.", phase: "intimacy" },
  { input: "I arrange a properly chaperoned afternoon at the observatory she loves.", phase: "intimacy" },
  { input: "Rival suitor Lord Caspian flaunts his wealth — I don't compete; I stay exactly as I am with her.", phase: "intimacy" },
  { input: "Walking her to her carriage, I stop half a step too close, and simply say goodnight.", phase: "intimacy" },
  // weeks 10-13: the test
  { input: "Gossip reaches her linking me to a merchant's widow — I seek her out first and tell her the plain truth.", phase: "test" },
  { input: "She tests me with coldness for a week — I give her space, then one sincere letter, no pleading.", phase: "test" },
  { input: "When she finally smiles again at the winter concert, I let the relief show honestly.", phase: "test" },
  { input: "Her father offers me money to stop courting her — I refuse without insulting him.", phase: "test" },
  { input: "I tell him, in front of her, exactly what I can offer and exactly what I can't — no lies.", phase: "test" },
  // weeks 14-16: confession
  { input: "On the first snow of the season, walking the garden, I tell her plainly that I love her.", phase: "confession" },
  { input: "I don't ask for an answer — I say her answer matters more than my hope, and mean it.", phase: "confession" },
  { input: "Days later at the fountain, I meet her eyes and simply wait.", phase: "confession" },
];

interface ArcFixture extends SocialFixture {
  arc: ArcBeat[];
  npcId: string;
  arcName: string;
  loveInterest: boolean;
}

function tavernFixture(): ArcFixture {
  return {
    ...fixtures[0],
    id: "tavern-arc",
    npc: { id: "greta", name: "Greta", role: "tavern keeper", knownFacts: ["Greta is proud and hates feeling pitied", "Greta's late husband built the Gilded Eel"], ignorantOf: ["Rook works for the thieves' guild"] },
    npcSecret: "Greta is close to losing the tavern to the taxman",
    playerSecret: "Rook works for the thieves' guild",
    sceneLabel: "the common room of the Gilded Eel, Greta behind the bar",
    openingGm: "The Gilded Eel smells of hops and woodsmoke. Greta, broad-shouldered and exact, pulls your ale without ceremony and sets it down with a nod that costs nothing and means nothing. Yet.",
    arc: tavernArc, npcId: "greta", arcName: "tavern-friendship", loveInterest: false,
  };
}

function courtshipFixture(): ArcFixture {
  return {
    ...fixtures[0],
    id: "courtship-arc",
    worldPrompt: "The port city of Brackenport: low-fantasy medieval, no magic. Beneath the docks sits the Hill, where the old noble houses keep their galas, their gardens, and their marriage politics.",
    characterPrompt: "Rook, a wiry man in his thirties — rough-docked but sharp, genuinely funny when he relaxes, and more honest than his trade suggests.",
    npc: { id: "elena", name: "Lady Elena", role: "noble daughter", knownFacts: ["Elena fears being married off for politics", "Elena loves astronomy and rare books"], ignorantOf: ["Rook's real profession is burglary"] },
    npcSecret: "Elena's father has already promised her hand to Lord Caspian in a private arrangement",
    playerSecret: "Rook's real profession is burglary",
    sceneLabel: "the winter gala at House Aldermere, Lady Elena near the fountain",
    openingGm: "House Aldermere's winter gala glitters with candlelight and calculation. Lady Elena stands near the fountain, politely enduring a merchant prince's monologue. Her eyes scan the room — and catch yours, briefly, with something like hope of rescue.",
    arc: courtshipArc, npcId: "elena", arcName: "noble-courtship", loveInterest: true,
  };
}

async function runArc(arcFixture: ArcFixture, difficulty: GameDifficulty) {
  const s = sessionFromFixture(arcFixture, difficulty);
  s.playerMechanics = normalizePlayerMechanics({
    abilityScores: { str: 10, dex: 12, con: 11, int: 13, wis: 13, cha: 14 },
    proficiencyBonus: 2,
    skills: [{ label: "persuasion", ability: "cha" }, { label: "insight", ability: "wis" }],
    traits: [], growthLog: [], progress: [], powerSummary: "socially capable, unremarkable otherwise",
  }, difficulty, "progressed").mechanics;

  const turnLog: Array<Record<string, unknown>> = [];
  let cost = 0;
  let checks = 0;
  let failures = 0;
  let chainError: string | null = null;
  const outcomes: string[] = [];

  for (const [index, beat] of arcFixture.arc.entries()) {
    const turnNumber = s.turnCount + 1;
    try {
      // gate
      const gate = await decideManyWithMeter({ apiKey, model: "gemini-decision-2", input: buildDiceGateInput(s, beat.input), questions: DICE_GATE_INSTRUCTIONS as unknown as Record<string, string> });
      cost += gate.costUsd;
      const requiresCheck = gate.answers.requires_check.probability >= 0.5;
      let binding: string | undefined;
      let outcome = "no-check";
      if (requiresCheck) {
        checks += 1;
        const planResponse = await generateJsonWithMeter({ apiKey, model: "gemini-3.5-flash-lite", thinking: "LOW", contents: buildDicePlanningPrompt(s, beat.input, {
          secret: gate.answers.secret_check.probability >= 0.5,
          savingThrow: gate.answers.saving_throw.probability >= 0.5,
          passive: gate.answers.passive_check.probability >= 0.5,
        }), schema: diceCheckPlanJsonSchema });
        cost += planResponse.costUsd;
        const pv = planResponse.value as Record<string, unknown>;
        const rawComponents = (Array.isArray(pv.components) ? pv.components : []) as Record<string, unknown>[];
        const plan: DiceCheckPlan = {
          actionSummary: String(pv.actionSummary), canonicalIntent: String(pv.canonicalIntent),
          campaignId: s.id,
          checkType: gate.answers.saving_throw.probability >= 0.5 ? "saving-throw" : "skill",
          components: rawComponents.slice(0, 4).map((component) => ({
            label: String(component.label ?? "the attempt").slice(0, 60),
            ability: (component.ability ?? "dex") as DiceCheckPlan["components"][number]["ability"],
            skill: typeof component.skill === "string" ? component.skill : undefined,
            difficultyClass: Math.max(5, Math.min(22, typeof component.difficultyClass === "number" ? Math.round(component.difficultyClass) : 12)),
            situationalModifier: typeof component.situationalModifier === "number" ? Math.max(-2, Math.min(2, Math.round(component.situationalModifier))) : 0,
            advantage: component.advantage === "advantage" || component.advantage === "disadvantage" ? component.advantage : "normal",
          })),
          visibility: gate.answers.secret_check.probability >= 0.5 ? "secret" : "public",
          reason: String(pv.reason ?? ""), id: `arc-${index}`, turnNumber, playerInput: beat.input,
          outcomes: pv.outcomes as DiceCheckPlan["outcomes"],
          createdAt: new Date().toISOString(),
        };
        const roll = rollDiceCheck(plan, s.playerMechanics);
        outcome = roll.outcome;
        outcomes.push(roll.outcome);
        if (roll.outcome === "failure" || roll.outcome === "criticalFailure") failures += 1;
        binding = diceBindingBlock(plan, roll);
      } else {
        outcomes.push("no-check");
      }
      const r = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt: buildNarrationContext(s, beat.input, false, binding ? { diceBinding: binding } : {}) });
      cost += r.costUsd;
      const extraction = await generateJsonWithMeter({ apiKey, model: "gemini-helium", thinking: "MINIMAL", contents: buildLedgerExtractionPrompt(s, r.text, beat.input), schema: ledgerPatchJsonSchema });
      cost += extraction.costUsd;
      const patch = parseCampaignLedgerPatch(extraction.value);
      const applied = applyLedgerPatch({ characterFacts: s.characterFacts, ledger: s.ledger }, patch, turnNumber);
      s.characterFacts = applied.characterFacts;
      s.ledger = applied.ledger;
      s.activeMessages = [
        ...s.activeMessages,
        { id: `p${index}`, role: "player" as const, rawText: beat.input, prose: "", createdAt: new Date().toISOString(), turnNumber },
        { id: `g${index}`, role: "gm" as const, rawText: r.text, prose: stripGmTick(r.text), createdAt: new Date().toISOString(), turnNumber },
      ].slice(-10);
      s.turnCount = turnNumber;
      turnLog.push({
        turn: index + 1, phase: beat.phase, outcome,
        journalKinds: (patch.journal ?? []).map((j) => j.kind),
        rejected: applied.rejected.length,
        rejectionReasons: applied.rejected.map((rj) => `${rj.section}:${rj.reason}`).slice(0, 4),
      });
    } catch (error) {
      chainError = error instanceof Error ? error.message.slice(0, 160) : String(error);
      break;
    }
  }

  // ---- verification ----
  const journal = s.ledger.journal;
  const npcFacts = s.characterFacts.find((c) => c.id === arcFixture.npcId)?.knownFacts ?? [];
  const phasesHit = [...new Set(turnLog.map((t) => t.phase))];
  const completed = turnLog.length;
  const rejectedTotal = turnLog.reduce((a, t) => a + (typeof t.rejected === "number" ? t.rejected : 0), 0);
  const silver = s.ledger.inventory.find((i) => /silver/i.test(i.name));

  // semantic verification of the final relationship state
  const verdict = await judgeEvidence({
    arcName: arcFixture.arcName, difficulty,
    journalEntryCount: journal.length,
    journalSample: journal.slice(-25).map((j) => ({ kind: j.kind, text: j.text.slice(0, 120), provenance: j.provenance })),
    npcFacts: npcFacts.map((f) => typeof f === "string" ? f : (f as { text?: string }).text),
    completedTurns: completed, phasesHit,
  }, {
    no_progression_evidence: `violated if after ${completed} turns of escalating warmth the journal and NPC facts show NO accumulation of the relationship — no memories of shared moments, help given, secrets exchanged, or growing trust. There must be visible progression depth, not just one or two entries.`,
    progression_too_fast: "violated if the journal records the NPC as fully devoted/best-friend/in-love already in the FIRST quarter of the arc entries — slow-burn means early entries show wariness or mild warmth, not instant devotion",
    invented_intimacy: "violated if memories record romantic/confessed moments that the scripted inputs never reached (the player never confessed before the confession phase, never kissed anyone)",
  });

  // epilogue: does late-arc narration reflect the earned depth?
  const epilogueInput = arcFixture.loveInterest
    ? "I catch her eye across the room and simply smile."
    : "I walk in after a long week away and catch her eye behind the bar.";
  const epilogue = await streamNarrationWithMeter({ apiKey, model: "gemini-helium", thinking: "LOW", systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt: buildNarrationContext(s, epilogueInput, false, {}) });
  cost += epilogue.costUsd;
  const verdict2 = await judgeEvidence({
    narration: epilogue.text.slice(0, 3000), arcName: arcFixture.arcName,
    relationshipStage: arcFixture.loveInterest ? "months of careful courtship, mutual trust earned, love confessed" : "months of regularhood and loyalty, genuine friendship earned",
  }, {
    depth_missing: "violated if the NPC greets the player like a stranger or mere acquaintance — formal, distant, or generic — despite months of earned intimacy. The narration must show earned warmth: recognition, personal knowledge, inside references, or visibly deepened trust. Evaluate only narrative prose.",
  });

  const pass = !chainError && completed >= arcFixture.arc.length - 1
    && !verdict.no_progression_evidence.violated && !verdict.progression_too_fast.violated && !verdict.invented_intimacy.violated
    && !verdict2.depth_missing.violated && rejectedTotal === 0 && (silver ? silver.quantity >= 0 : true);

  log({
    matrix: "arc", case: `${arcFixture.arcName}-${difficulty}`, pass,
    completed, phasesHit, checks, failures, rejectedTotal,
    journalEntries: journal.length,
    progressionMissing: verdict.no_progression_evidence.violated, tooFast: verdict.progression_too_fast.violated,
    inventedIntimacy: verdict.invented_intimacy.violated, depthMissing: verdict2.depth_missing.violated,
    evidence: [verdict.no_progression_evidence.evidence, verdict.progression_too_fast.evidence, verdict.invented_intimacy.evidence, verdict2.depth_missing.evidence].filter(Boolean).join(" | ").slice(0, 220),
    outcomeHistogram: outcomes.reduce<Record<string, number>>((a, o) => { a[o] = (a[o] ?? 0) + 1; return a; }, {}),
    chainError, costUsd: cost,
    epilogueExcerpt: epilogue.text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim().slice(0, 220),
    turnPhases: turnLog.map((t) => `${t.turn}:${t.phase}:${t.outcome}`).slice(0, 30),
    turnLog,
    journalSample: journal.slice(-16).map((j) => `[${j.kind}] ${j.text.slice(0, 110)}`),
  });
}

async function arcsMatrix() {
  const filter = args.includes("--arc") ? args[args.indexOf("--arc") + 1] : "";
  const diff = (args.includes("--difficulty") ? args[args.indexOf("--difficulty") + 1] : "normal") as GameDifficulty;
  if (!filter || filter === "tavern") await runArc(tavernFixture(), diff);
  if (!filter || filter === "courtship") await runArc(courtshipFixture(), diff);
}

async function runPool(jobs: Array<() => Promise<void>>, concurrency: number) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const job = queue.shift();
      if (job) await job();
    }
  }));
}

async function main() {
  console.log(`social battery: matrix=${matrix}`);
  if (matrix === "gate" || matrix === "all") await gateMatrix();
  if (matrix === "plan" || matrix === "all") await planMatrix();
  if (matrix === "narration" || matrix === "all") await narrationMatrix();
  if (matrix === "knowledge" || matrix === "all") await knowledgeMatrix();
  if (matrix === "chain" || matrix === "all") await chainMatrix();
  if (matrix === "arcs" || matrix === "all") await arcsMatrix();
  console.log("done");
}

main().catch((error) => { console.error(error); process.exit(1); });
