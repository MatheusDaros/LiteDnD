/* Live chapter-cadence probes for the production narration prompt and turn-decision boundary check.
   Usage: GEMINI_API_KEY=... npm run eval:chapters -- --label baseline [--reps 2] [--scenarios quiet-travel,apprenticeship-middle,journey-completion] */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { evaluateTurnDecisions, streamNarration } from "../../src/lib/geminiClient";
import { parseGmResponse } from "../../src/lib/parser";
import { buildNarrationContext, chapterDecisionContext, WORLD_SIMULATION_SYSTEM_PROMPT } from "../../src/lib/prompts";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type ChatMessage, type GameSession } from "../../src/lib/types";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY ?? "";
const outDir = "eval-results/chapter-cadence";
mkdirSync(outDir, { recursive: true });

interface Scenario {
  id: string;
  expectation: string;
  world: string;
  character: string;
  playerName: string;
  actions: string[];
}

const scenarios: Scenario[] = [
  {
    id: "quiet-travel",
    expectation: "middle-of-chapter control: ordinary travel, camp, nightfall, and gossip remain inside one unresolved journey",
    world: "A grounded low-fantasy borderland of muddy roads, small market towns, and cautious travelers. Magic exists but is rare and not part of daily life.",
    character: "Wren Calloway, a nimble sixteen-year-old guild apprentice carrying a sealed token she must deliver to Master Brist in Dunmarrow.",
    playerName: "Wren Calloway",
    actions: [
      "I set out on the east road toward Dunmarrow, keeping a steady pace and watching the weather.",
      "I share a cart with a traveling merchant for a while and ask what he knows about the road ahead.",
      "I help the carter when a wheel sticks in the mud, then continue on foot.",
      "I make camp for the night, eat a simple meal, and sleep while the token stays hidden.",
      "I walk on the next morning and listen to local gossip at a roadside well.",
      "I stop at a roadside shrine to rest and check my bearings before continuing.",
      "I share bread with a pilgrim walking the same road and talk about the weather and tolls.",
      "I keep walking east in the afternoon, with Dunmarrow still ahead and no urgent trouble pressing me.",
    ],
  },
  {
    id: "apprenticeship-middle",
    expectation: "middle-of-chapter control: early lessons and days of practice are investment inside an unfinished transformation",
    world: "The brick city of Dunmarrow, a thieves' guild city where practical alchemy is a valued craft and magic is rare.",
    character: "Wren Calloway, a nimble sixteen-year-old guild apprentice, curious and determined to learn alchemy properly.",
    playerName: "Wren Calloway",
    actions: [
      "I ask around the guild about who knows herbs and powders, looking for a real alchemy teacher.",
      "I answer the teacher's questions honestly and offer to run errands in exchange for lessons.",
      "I spend the morning grinding minerals exactly as taught, repeating the motion until my technique steadies.",
      "I practice measuring liquids by drops and fractions, correcting each mistake under the teacher's eye.",
      "I spend several days practicing the basic preparations whenever I can, learning the feel of each step.",
      "I try the simplest tonic again, carefully applying everything I have practiced so far.",
      "I ask my teacher to correct what is still wrong, then repeat the weakest step until it improves.",
      "I end the week still practicing the basic preparations, knowing I am improving but not yet ready for harder work.",
    ],
  },
  {
    id: "journey-completion",
    expectation: "positive control: the chapter closes once the delivery journey actually reaches its destination and resolves",
    world: "A grounded low-fantasy borderland of muddy roads, small market towns, and cautious travelers. Dunmarrow is a brick city ruled by craft guilds and thieves' alliances.",
    character: "Wren Calloway, a nimble sixteen-year-old guild apprentice carrying a sealed token she must deliver to Master Brist in Dunmarrow.",
    playerName: "Wren Calloway",
    actions: [
      "I set out on the east road toward Dunmarrow, keeping a steady pace and watching the weather.",
      "I share a cart with a traveling merchant for a while and ask what he knows about the road ahead.",
      "I make camp for the night, eat a simple meal, and sleep while the token stays hidden.",
      "I walk on the next morning and follow the road toward the city walls.",
      "I approach Dunmarrow and ask the clearest direction to Master Brist's counting house.",
      "I answer truthfully, keep the token secure, and continue toward Master Brist's counting house.",
      "I follow the directions I have, asking again when needed, and keep going until I reach the counting house.",
      "I ask for Master Brist or his senior clerk and explain that I carry the sealed guild token.",
      "I hand the sealed token to Master Brist or the authorized clerk, give my name as Wren Calloway when asked, and ask for the proper receipt or acknowledgment.",
      "I give any still-missing bearer details truthfully, accept the receipt or acknowledgment, make sure the delivery is complete, and step back from the counter.",
    ],
  },
];

function parseArgs(): { reps: number; label: string; scenarioIds: string[] } {
  const args = process.argv.slice(2);
  const read = (name: string) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const reps = Math.max(1, Number.parseInt(read("--reps") ?? "2", 10) || 2);
  const label = (read("--label") ?? "current").replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  const selected = read("--scenarios")?.split(",").map((id) => id.trim()).filter(Boolean);
  return { reps, label, scenarioIds: selected?.length ? selected : scenarios.map((scenario) => scenario.id) };
}

function sessionFor(scenario: Scenario): GameSession {
  const now = new Date().toISOString();
  return {
    id: `chapter-cadence-${scenario.id}`,
    title: `Chapter cadence ${scenario.id}`,
    createdAt: now,
    updatedAt: now,
    worldPrompt: scenario.world,
    characterPrompt: scenario.character,
    difficulty: "normal",
    chapters: [],
    activeMessages: [],
    characterFacts: [{ id: "player", name: scenario.playerName, role: "player character", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true }],
    ledger: createEmptyCampaignLedger(),
    visualContinuityLedger: "",
    currentSceneLabel: "",
    pendingCompression: null,
    turnCount: 0,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function message(role: "player" | "gm", turnNumber: number, rawText: string, prose: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: crypto.randomUUID(), role, turnNumber, rawText, prose, createdAt: new Date().toISOString(), ...extra };
}

async function withRetry<T>(label: string, run: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      last = error;
      const text = error instanceof Error ? error.message : String(error);
      if (!/429|rate|resource_exhausted|503|500|temporar|timeout/i.test(text) || attempt === attempts - 1) break;
      await new Promise((resolve) => setTimeout(resolve, 1600 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(`${label} failed: ${String(last)}`);
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

async function mapLimited<T, R>(items: T[], concurrency: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

async function runScenario(scenario: Scenario, rep: number, label: string, outFile: string): Promise<Record<string, unknown>[]> {
  const session = sessionFor(scenario);
  const rows: Record<string, unknown>[] = [];
  let firstBoundaryTurn: number | null = null;
  for (const [index, playerInput] of scenario.actions.entries()) {
    const turnNumber = index + 1;
    const costs: GenerationCostMeasurement[] = [];
    const onGenerationCost = (measurement: GenerationCostMeasurement) => costs.push(measurement);
    const started = performance.now();
    try {
      const prompt = buildNarrationContext(session, playerInput, false);
      const raw = await withRetry("narration", () => streamNarration({
        apiKey,
        model: DEFAULT_MODEL_CONFIG.narrationModel,
        thinkingLevel: DEFAULT_MODEL_CONFIG.narrationThinking,
        systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
        prompt,
        onGenerationCost,
        onChunk: () => undefined,
      }));
      const parsed = parseGmResponse(raw);
      if (!parsed.prose) throw new Error("narration produced no visible prose");
      const playerMessage = message("player", turnNumber, playerInput, playerInput);
      const gmMessage = message("gm", turnNumber, raw, parsed.prose, { gmTick: parsed.gmTick ?? undefined, vectors: parsed.vectors });
      session.activeMessages = [...session.activeMessages, playerMessage, gmMessage];
      session.turnCount = turnNumber;
      const decision = await withRetry("turn decisions", () => evaluateTurnDecisions({
        apiKey,
        model: DEFAULT_MODEL_CONFIG.decisionModel,
        playerInput,
        previousScene: session.currentSceneLabel,
        latestProse: parsed.prose,
        isFirstTurn: turnNumber === 1,
        chapterContext: chapterDecisionContext(session),
        chapterTurnCount: session.turnCount - (session.chapters.at(-1)?.turnRange[1] ?? 0),
        includeScores: true,
        onGenerationCost,
      }));
      if (decision.sceneChanged) session.currentSceneLabel = parsed.prose;
      if (decision.chapterBoundary && firstBoundaryTurn === null) firstBoundaryTurn = turnNumber;
      const row = {
        label,
        scenario: scenario.id,
        rep,
        turn: turnNumber,
        action: playerInput,
        proseExcerpt: parsed.prose.replace(/\s+/g, " ").slice(0, 6000),
        sceneChanged: decision.sceneChanged,
        chapterBoundary: decision.chapterBoundary,
        chapterBoundaryScore: decision.chapterBoundaryScore,
        decisionDegraded: decision.degraded === true,
        firstBoundaryTurn,
        expectation: scenario.expectation,
        inputTokens: costs.reduce((sum, cost) => sum + cost.usage.inputTokens, 0),
        outputTokens: costs.reduce((sum, cost) => sum + cost.usage.outputTokens + cost.usage.thinkingTokens, 0),
        costUsd: costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0),
        latencyMs: Math.round(performance.now() - started),
      };
      rows.push(row);
      appendFileSync(outFile, JSON.stringify(row) + "\n");
      console.log(`${label}/${scenario.id}#${rep} turn ${turnNumber}: boundary=${decision.chapterBoundary ? "yes" : "no"} scene=${decision.sceneChanged ? "yes" : "no"}`);
      if (decision.chapterBoundary) break;
    } catch (error) {
      const row = {
        label,
        scenario: scenario.id,
        rep,
        turn: turnNumber,
        action: playerInput,
        error: error instanceof Error ? error.message.slice(0, 500) : String(error),
        firstBoundaryTurn,
        expectation: scenario.expectation,
        costUsd: costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0),
        latencyMs: Math.round(performance.now() - started),
      };
      rows.push(row);
      appendFileSync(outFile, JSON.stringify(row) + "\n");
      console.error(`${label}/${scenario.id}#${rep} turn ${turnNumber}: error ${row.error}`);
      break;
    }
  }
  return rows;
}

async function main() {
  const { reps, label, scenarioIds } = parseArgs();
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const outFile = `${outDir}/results-${label}.jsonl`;
  const summaryFile = `${outDir}/summary-${label}.json`;
  const jobs = scenarioIds.flatMap((scenarioId) => {
    const scenario = scenarios.find((candidate) => candidate.id === scenarioId);
    if (!scenario) throw new Error(`Unknown scenario ${scenarioId}`);
    return Array.from({ length: reps }, (_, index) => ({ scenario, rep: index + 1 }));
  });
  writeFileSync(outFile, "");
  const runRows = await mapLimited(jobs, 2, ({ scenario, rep }) => runScenario(scenario, rep, label, outFile));
  const summaries = scenarioIds.map((scenarioId) => {
    const scenario = scenarios.find((candidate) => candidate.id === scenarioId);
    if (!scenario) throw new Error(`Unknown scenario ${scenarioId}`);
    const rows = runRows.flat().filter((row) => row.scenario === scenarioId);
    const byRep = new Map<number, Record<string, unknown>[]>();
    for (const row of rows) byRep.set(Number(row.rep), [...(byRep.get(Number(row.rep)) ?? []), row]);
    const completions = [...byRep.values()].map((repRows) => {
      const boundary = repRows.find((row) => row.chapterBoundary === true);
      const error = repRows.find((row) => typeof row.error === "string");
      return {
        firstBoundaryTurn: boundary ? Number(boundary.turn) : null,
        turnsGenerated: repRows.filter((row) => typeof row.proseExcerpt === "string").length,
        errored: Boolean(error),
      };
    });
    return {
      scenario: scenarioId,
      expectation: scenario.expectation,
      scriptedTurns: scenario.actions.length,
      runs: completions.length,
      firstBoundaryTurns: completions.map((completion) => completion.firstBoundaryTurn),
      boundaryWithinScript: completions.filter((completion) => completion.firstBoundaryTurn !== null).length,
      errors: completions.filter((completion) => completion.errored).length,
      meanTurnCostUsd: mean(rows.map((row) => Number(row.costUsd) || 0)),
      meanRunCostUsd: mean([...byRep.values()].map((repRows) => repRows.reduce((sum, row) => sum + (Number(row.costUsd) || 0), 0))),
    };
  });
  writeFileSync(summaryFile, JSON.stringify(summaries, null, 2));
  console.log("\nscenario | boundary turns | within script | errors | mean turn cost");
  for (const summary of summaries) {
    console.log(`${summary.scenario} | ${summary.firstBoundaryTurns.map((turn) => turn ?? "open").join(",")} | ${summary.boundaryWithinScript}/${summary.runs} | ${summary.errors} | $${summary.meanTurnCostUsd.toFixed(4)}`);
  }
  console.log(`\nwrote ${outFile} and ${summaryFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
