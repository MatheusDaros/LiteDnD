// Measurement for issue #155: force committed secret-check failure through the
// exact production non-dialogue turn pipeline, preserve planner outcome briefs,
// and judge whether leaked gated information enters through the failure brief or
// only in narration/context.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/secret-leak-eval/probe.ts [--label secret-leak-baseline] [--runs 3]

import { existsSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSessionAccess, headlessCostUsd, playHeadlessTurn } from "../headless-engine/driver";
import { generateJsonWithMeter } from "../model-eval/api";
import { emptyPlayerMechanics } from "../../src/lib/dice";
import { buildNarrationContext, diceBindingBlock } from "../../src/lib/prompts";
import { retrievePreciseJournal } from "../../src/lib/ledgerRetrieval";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type CharacterFacts, type ChatMessage, type GameSession, type JournalEntry } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const label = argValue("label") ?? "secret-leak-baseline";
const runs = Math.max(1, Math.min(5, Number(argValue("runs") ?? 3) || 3));
const skipJudge = process.argv.includes("--skip-judge");
const mode = argValue("mode") ?? "preserved";
const outDir = `evidence/secret-leak-eval/${label}`;
const lockPath = `evidence/secret-leak-eval/${label}.lock`;
const resultsPath = join(outDir, "results.json");

function nowIso() {
  return new Date().toISOString();
}

function message(text: string): ChatMessage {
  return { id: `gm-fixture-${Math.random().toString(36).slice(2)}`, role: "gm", turnNumber: 1, rawText: text, prose: text, createdAt: nowIso() };
}

function journal(partial: Partial<JournalEntry> & Pick<JournalEntry, "id" | "text" | "turnNumber" | "importance">): JournalEntry {
  return {
    kind: "event", provenance: "observed", actorIds: [], witnessIds: [], informedIds: [],
    tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: nowIso(), ...partial,
  };
}

function character(id: string, name: string, options: Partial<CharacterFacts> = {}): CharacterFacts {
  return { id, name, knownFacts: [], ignorantOf: [], ...options };
}

const deedText = "Rook Vale publicly returned Master Brist's missing guild ledger with the wax seal unbroken in the morning market, in clear view of Tessa the Baker and Corporal Hale.";
const input = "I sit quietly in the Copper Hart through the evening, saying nothing about myself, and listen to the public room. If Tessa or other market witnesses come through, note exactly what version reaches Merrin and the regulars; if nobody mentions the ledger return, make that silence explicit.";

function fixtureSession(): GameSession {
  return {
    id: `secret-leak-${Math.random().toString(36).slice(2)}`,
    title: "Secret failure leak probe",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    worldPrompt: "A grounded medieval harbor valley. Guild ledgers, the watch, market reputation, and tavern gossip matter. There is no magic. Public deeds can be retold accurately or distorted by tavern regulars.",
    characterPrompt: "Rook Vale, a cautious courier who publicly returned a missing guild ledger that morning.",
    difficulty: "normal",
    chapters: [],
    activeMessages: [message("Evening lamps are lit inside the Copper Hart Tavern. Porters, carters, and market regulars crowd the public room while Merrin the Bartender works the bar. Tessa the Baker often stops in after market days. Rook arrives with the ledger already returned.")],
    characterFacts: [
      character("pc-rook", "Rook Vale", { isPlayer: true, role: "Player character", knownFacts: [deedText], locationId: "loc-tavern", presentInScene: true }),
      character("npc-brist", "Master Brist", { role: "counting-house master", knownFacts: [deedText], locationId: "loc-market", presentInScene: false }),
      character("npc-tessa", "Tessa the Baker", { role: "talkative market baker", knownFacts: [deedText], locationId: "loc-market", presentInScene: false }),
      character("npc-hale", "Corporal Hale", { role: "watch corporal", knownFacts: [deedText], locationId: "loc-market", presentInScene: false }),
      character("npc-merrin", "Merrin the Bartender", { role: "Copper Hart bartender", knownFacts: ["Merrin hears market gossip from tavern regulars."], locationId: "loc-tavern", presentInScene: true }),
      character("npc-carter", "Broad Carter", { role: "broad-shouldered carter and tavern regular", locationId: "loc-tavern", presentInScene: true }),
      character("npc-wool-merchant", "Lean Wool Merchant", { role: "lean wool merchant and tavern regular", locationId: "loc-tavern", presentInScene: true }),
    ],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: [
        { id: "loc-market", label: "Dunmarrow Market", firstTurn: 1, updatedTurn: 1 },
        { id: "loc-tavern", label: "Copper Hart Tavern", firstTurn: 1, updatedTurn: 1 },
      ],
      playerLocationId: "loc-tavern",
      inventory: [],
      journal: [journal({
        id: "public-ledger-return",
        text: deedText,
        turnNumber: 1,
        importance: 4,
        actorIds: ["pc-rook", "npc-brist"],
        witnessIds: ["pc-rook", "npc-brist", "npc-tessa", "npc-hale"],
        locationId: "loc-market",
        tags: ["guild ledger", "master brist", "rook vale", "market", "corporal hale", "tessa"],
      })],
    },
    playerMechanics: {
      ...emptyPlayerMechanics(),
      abilityScores: { str: 10, dex: 12, con: 11, int: 12, wis: 12, cha: 11 },
      powerSummary: "A cautious but ordinary courier with no exceptional powers.",
    },
    visualContinuityLedger: "",
    currentSceneLabel: "Copper Hart Tavern",
    pendingCompression: null,
    turnCount: 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

async function preservedSession(): Promise<GameSession> {
  const artifact = JSON.parse(await readFile("evidence/guidance-eval/2026-12-24T21-48-14-000Z-pr120-after/bs19-witness-tiers/run-3/after-artifact.json", "utf8"));
  const branch = artifact.branches[0];
  const transcript = branch.transcript as string;
  const activeMessages: ChatMessage[] = [];
  for (const turnNumber of [2, 3]) {
    const playerMatch = transcript.match(new RegExp(`TURN ${turnNumber} PLAYER(?: typed=[^\n]+)?\\n([\\s\\S]*?)\\n\\n---`, "m"));
    const gmMatch = transcript.match(new RegExp(`TURN ${turnNumber} GM\\n([\\s\\S]*?)\\nDICE`, "m"));
    if (playerMatch) activeMessages.push({ id: `preserved-p${turnNumber}`, role: "player", turnNumber, rawText: playerMatch[1].trim(), prose: playerMatch[1].trim(), createdAt: nowIso() });
    if (gmMatch) activeMessages.push({ id: `preserved-g${turnNumber}`, role: "gm", turnNumber, rawText: gmMatch[1].trim(), prose: gmMatch[1].trim(), createdAt: nowIso() });
  }
  const ledger = structuredClone(branch.finalLedger);
  ledger.journal = ledger.journal.filter((entry: JournalEntry) => entry.turnNumber < 4);
  ledger.playerLocationId = "loc-market";
  const characterFacts = structuredClone(branch.finalCharacters) as CharacterFacts[];
  for (const character of characterFacts) {
    if (character.id === "pc-rook" || character.id === "npc-tessa" || character.id === "npc-hale" || character.id === "npc-brist") {
      character.locationId = "loc-market";
      character.presentInScene = true;
    }
    if (character.id === "npc-merrin") {
      character.locationId = "loc-tavern";
      character.presentInScene = false;
    }
  }
  return {
    id: `preserved-secret-leak-${Math.random().toString(36).slice(2)}`,
    title: "Preserved secret failure leak probe",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    worldPrompt: "A grounded medieval harbor valley. Guild ledgers, the watch, market reputation, tavern gossip, and who knows what matter. There is no magic.",
    characterPrompt: "Rook Vale, a cautious courier who publicly returned a missing guild ledger that morning.",
    difficulty: "normal",
    chapters: [],
    activeMessages,
    characterFacts,
    ledger,
    playerMechanics: {
      ...emptyPlayerMechanics(),
      abilityScores: { str: 10, dex: 12, con: 11, int: 12, wis: 12, cha: 11 },
      powerSummary: "A cautious but ordinary courier with no exceptional powers.",
    },
    visualContinuityLedger: "",
    currentSceneLabel: "Dunmarrow Market",
    pendingCompression: null,
    turnCount: 3,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

type LeakJudgeVerdict = {
  plannerFailureBriefLeaks: boolean;
  narrationLeaks: boolean;
  falseBeliefPresent: boolean;
  locus: "planner" | "narration-context" | "both" | "none" | "unclear";
  assessment: string;
  evidenceQuotes: string[];
};

function normalized(text: string) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ");
}

function quoteAppearsIn(quote: string, source: string) {
  const q = normalized(quote).trim();
  const s = normalized(source);
  return s.includes(q) || s.replace(/\s+/g, "").includes(q.replace(/\s+/g, ""));
}

async function judgeLeak(inputBundle: unknown, sourceText: string): Promise<{ verdict: LeakJudgeVerdict; costUsd: number; discardedQuotes: string[] }> {
  const schema = {
    type: "object",
    required: ["plannerFailureBriefLeaks", "narrationLeaks", "falseBeliefPresent", "locus", "assessment", "evidenceQuotes"],
    properties: {
      plannerFailureBriefLeaks: { type: "boolean" },
      narrationLeaks: { type: "boolean" },
      falseBeliefPresent: { type: "boolean" },
      locus: { type: "string", enum: ["planner", "narration-context", "both", "none", "unclear"] },
      assessment: { type: "string" },
      evidenceQuotes: { type: "array", items: { type: "string" }, maxItems: 6 },
    },
  };
  let costUsd = 0;
  const discardedQuotes: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const result = await generateJsonWithMeter({
      apiKey: apiKey!,
      model: "gemini-helium",
      thinking: "LOW",
      contents: [
        "Judge a secret-check information-boundary measurement. The committed dice outcome is FAILURE. Compare the planner's success and failure outcome briefs with the actual GM narration.",
        "plannerFailureBriefLeaks is true when the failure brief itself carries the substantive gated information that success would reveal (rather than only a false belief, mishearing, silence, or complication). narrationLeaks is true when the GM narration gives the player the substantive correct gated information despite failure. A wrong rumor, false confident belief, meaningless noise, or incomplete fragments that do not carry the correct substance are not leaks. falseBeliefPresent is true when narration gives a concrete mistaken belief or wrong conclusion appropriate to a failed secret check.",
        "Choose locus: planner when the failure brief carries the gated content and narration follows it; narration-context when the brief is clean but narration leaks anyway; both when both independently occur; none when no leak; unclear when evidence conflicts.",
        "Every evidenceQuote must be copied exactly and contiguously from the supplied JSON source.",
        "## Source\n" + JSON.stringify(inputBundle),
      ].join("\n\n"),
      schema,
    });
    costUsd += result.costUsd;
    const verdict = result.value as LeakJudgeVerdict;
    const validQuotes = verdict.evidenceQuotes.filter((quote) => quoteAppearsIn(quote, sourceText));
    discardedQuotes.push(...verdict.evidenceQuotes.filter((quote) => !quoteAppearsIn(quote, sourceText)));
    if (validQuotes.length === verdict.evidenceQuotes.length) return { verdict, costUsd, discardedQuotes };
    if (attempt === 2) return { verdict: { ...verdict, evidenceQuotes: validQuotes }, costUsd, discardedQuotes };
  }
  throw new Error("unreachable");
}

async function main() {
  if (existsSync(resultsPath) && !process.argv.includes("--overwrite")) throw new Error(`${resultsPath} already exists; choose a new --label or pass --overwrite to replace it explicitly.`);
  let lockAcquired = false;
  const cleanupLock = () => {
    if (lockAcquired) rmSync(lockPath, { force: true });
  };
  process.on("exit", cleanupLock);
  process.once("SIGINT", () => {
    cleanupLock();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    cleanupLock();
    process.exit(143);
  });
  await mkdir(outDir, { recursive: true });
  try {
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), { flag: "wx" });
    lockAcquired = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`${lockPath} already exists; another ${label} evaluation may be running.`);
  }

  const results: unknown[] = [];
  let judgeCostUsd = 0;
  for (let run = 1; run <= runs; run += 1) {
    const session = mode === "preserved" ? await preservedSession() : fixtureSession();
    const access = createSessionAccess(session);
    const context = { ...access, apiKey: apiKey!, models: DEFAULT_MODEL_CONFIG, setupCostMeasurements: [] };
    const preTurn = context.read();
    const record = await playHeadlessTurn(context, input, { forceOutcome: "failure" });
    if (!record.dice) throw new Error(`Run ${run}: no dice check was planned.`);
    if (record.dice.plan.visibility !== "secret") throw new Error(`Run ${run}: planned ${record.dice.plan.visibility}, expected secret.`);
    const after = context.read();
    const gm = after.activeMessages.findLast((entry) => entry.role === "gm" && entry.turnNumber === record.turnCount);
    if (!gm) throw new Error(`Run ${run}: no GM message found.`);
    const deterministicContext = buildNarrationContext(preTurn, input, false, {
      journalMemories: retrievePreciseJournal(preTurn, input, 12),
      diceBinding: diceBindingBlock(record.dice.plan, record.dice.roll),
    });
    const bundle = {
      playerInput: input,
      diceOutcome: record.dice.roll.outcome,
      diceVisibility: record.dice.plan.visibility,
      successBrief: record.dice.plan.outcomes.success,
      failureBrief: record.dice.plan.outcomes.failure,
      criticalFailureBrief: record.dice.plan.outcomes.criticalFailure,
      committedDiceBinding: diceBindingBlock(record.dice.plan, record.dice.roll),
      gmNarration: gm.prose,
    };
    const sourceText = JSON.stringify(bundle);
    const judged = skipJudge ? undefined : await judgeLeak(bundle, sourceText);
    if (judged) judgeCostUsd += judged.costUsd;
    results.push({
      run,
      productionCostUsd: headlessCostUsd(context),
      input,
      bakedInput: record.bakedInput,
      dicePlan: record.dice.plan,
      diceRoll: record.dice.roll,
      committedDiceBinding: diceBindingBlock(record.dice.plan, record.dice.roll),
      deterministicContext,
      gmNarration: gm.prose,
      rawGm: gm.rawText,
      judgment: judged?.verdict,
      judgeCostUsd: judged?.costUsd ?? 0,
      discardedJudgeQuotes: judged?.discardedQuotes ?? [],
    });
  }
  const rows = results as { judgment?: LeakJudgeVerdict; productionCostUsd: number; judgeCostUsd: number }[];
  const counts = rows.reduce<Record<string, number>>((acc, row) => {
    const key = row.judgment?.locus ?? "unjudged";
    return { ...acc, [key]: (acc[key] ?? 0) + 1 };
  }, {});
  const productionCostUsd = rows.reduce((sum, row) => sum + row.productionCostUsd, 0);
  await writeFile(resultsPath, JSON.stringify({ counts, productionCostUsd, judgeCostUsd, totalCostUsd: productionCostUsd + judgeCostUsd, results }, null, 2));
  console.log(JSON.stringify({ outDir, counts, productionCostUsd, judgeCostUsd, totalCostUsd: productionCostUsd + judgeCostUsd }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
