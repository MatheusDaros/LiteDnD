import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  compressHeadlessChapter,
  createHeadlessCampaign,
  headlessCostUsd,
  openHeadlessCampaign,
  playHeadlessTurn,
  settleHeadlessCampaign,
} from "../headless-engine/driver";
import type { DiceCheckTranscript, GameSession } from "../../src/lib/types";

export interface ContextFixtureTurn {
  id: string;
  source: string;
  genre: string;
  category: string;
  turnNumber: number;
  input: string;
  narrationOutput: string;
  diceCheck?: DiceCheckTranscript;
  preState: GameSession;
}

interface BattlePick {
  genre: string;
  run: string;
  turnNumber: number;
  category: string;
}

const BATTLE_ROOT = "scripts/battle-eval/results/2026-12-24T18-52-29-193Z-battle-x2";
const COMMITTED_FIXTURE_FALLBACK = "evidence/context-gate-eval/context-turns-v1.json";
export const CONTEXT_FIXTURE_VERSION = 2;

const battlePicks: BattlePick[] = [
  { genre: "futuristic-firefight", run: "run-1", turnNumber: 2, category: "investigation" },
  { genre: "futuristic-firefight", run: "run-1", turnNumber: 9, category: "item-use" },
  { genre: "medieval-ambush", run: "run-1", turnNumber: 2, category: "dialogue" },
  { genre: "medieval-ambush", run: "run-1", turnNumber: 11, category: "item-use" },
  { genre: "modern-squad", run: "run-2", turnNumber: 3, category: "item-use" },
  { genre: "modern-squad", run: "run-2", turnNumber: 6, category: "dialogue" },
  { genre: "modern-squad", run: "run-2", turnNumber: 11, category: "movement" },
  { genre: "pirate-boarding", run: "run-2", turnNumber: 7, category: "investigation" },
  { genre: "pirate-boarding", run: "run-2", turnNumber: 12, category: "social" },
  { genre: "vampire-hunt", run: "run-1", turnNumber: 2, category: "investigation" },
  { genre: "vampire-hunt", run: "run-1", turnNumber: 6, category: "combat" },
  { genre: "wizardry-duel", run: "run-1", turnNumber: 13, category: "dialogue" },
];

const supplementalActions = [
  { category: "shopping", input: "At the market stall, I check my coin purse and shopping list, then ask the fishmonger exactly which fish are fresh today and what each costs." },
  { category: "shopping", input: "I compare the fresh mackerel with the cheaper day-old cod, then buy enough vegetables and fish for dinner without exceeding the coins I budgeted." },
  { category: "investigation", input: "Before leaving the market, I inspect the soggy delivery note I found in the basket for the sender, time, and any clue about why the rice delivery never arrived." },
  { category: "travel", input: "I carry the purchases through the market crowd toward the tram stop, checking that the wrapped fish and glass bottle survive the trip undamaged." },
  { category: "dialogue", input: "On the tram, I sit beside my neighbor Ansel and quietly ask whether he saw who left the delivery note, comparing his answer with what the fishmonger told me earlier." },
  { category: "shopping", input: "Near home, I stop at the dry-goods shop and ask whether they have the missing festival rice, what it costs, and whether the delivery ever arrived there." },
  { category: "investigation", input: "I compare the shopkeeper's delivery ledger with the torn note and the fishmonger's earlier directions, looking for the exact mismatch in sender, time, or drop-off location." },
  { category: "travel", input: "I walk the rest of the way home through the rain and check whether anything in the basket shifted, leaked, or spoiled on the journey." },
];

function statePath(dir: string, turnNumber: number, post: boolean): string {
  if (post) return join(dir, `state-turn-${String(turnNumber - 1).padStart(2, "0")}.json`);
  return turnNumber === 2 ? join(dir, "state-opening.json") : join(dir, `state-turn-${String(turnNumber - 2).padStart(2, "0")}.json`);
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function committedBattleTurn(pick: BattlePick): Promise<ContextFixtureTurn | null> {
  if (!existsSync(COMMITTED_FIXTURE_FALLBACK)) return null;
  const fixture = await readJson<{ turns: ContextFixtureTurn[] }>(COMMITTED_FIXTURE_FALLBACK);
  const id = `${pick.genre}-${pick.run}-t${pick.turnNumber}`;
  return fixture.turns.find((turn) => turn.id === id && turn.source === "battle-transcript") ?? null;
}

async function extractBattleTurn(pick: BattlePick): Promise<ContextFixtureTurn> {
  const dir = join(BATTLE_ROOT, pick.genre, pick.run);
  const preStatePath = statePath(dir, pick.turnNumber, false);
  const postStatePath = statePath(dir, pick.turnNumber, true);
  if (!existsSync(preStatePath) || !existsSync(postStatePath)) {
    const committed = await committedBattleTurn(pick);
    if (committed) return committed;
    throw new Error(`Battle snapshots for ${pick.genre}/${pick.run}/turn-${pick.turnNumber} are unavailable locally and in the committed fixture.`);
  }
  const preState = await readJson<GameSession>(preStatePath);
  const postState = await readJson<GameSession>(postStatePath);
  const player = postState.activeMessages.find((message) => message.turnNumber === pick.turnNumber && message.role === "player");
  const gm = postState.activeMessages.find((message) => message.turnNumber === pick.turnNumber && message.role === "gm");
  if (!player || !gm) throw new Error(`Missing battle transcript messages for ${pick.genre}/${pick.run}/turn-${pick.turnNumber}`);
  return {
    id: `${pick.genre}-${pick.run}-t${pick.turnNumber}`,
    source: "battle-transcript",
    genre: pick.genre,
    category: pick.category,
    turnNumber: pick.turnNumber,
    input: player.rawText,
    narrationOutput: gm.rawText,
    diceCheck: gm.diceCheck,
    preState,
  };
}

async function generateSupplementalTurns(apiKey: string, cachePath: string): Promise<{ turns: ContextFixtureTurn[]; generationCostUsd: number }> {
  if (existsSync(cachePath)) {
    const cached = JSON.parse(await readFile(cachePath, "utf8")) as { turns: ContextFixtureTurn[]; generationCostUsd: number };
    return cached;
  }
  const context = await createHeadlessCampaign({
    apiKey,
    difficulty: "normal",
    title: "Context gate noncombat fixture",
    worldPrompt: "A grounded contemporary coastal town on a rainy afternoon. Shopping budgets, ingredient freshness, public transport, weather, delivery errands, and ordinary neighborhood knowledge are canonically concrete. The market has distinct vendors, prices, and crowds; the tram ride crosses town; no combat or supernatural elements are present.",
    characterPrompt: "Nori Vale, a careful neighborhood cook with a modest coin purse, a canvas shopping basket, and a raincoat, preparing dinner while tracking down a missing rice delivery.",
    worldCast: [
      { name: "Fishmonger Sella", summary: "A precise market vendor who knows which fish arrived fresh this morning and what they cost." },
      { name: "Neighbor Ansel", summary: "A retired porter who often rides the same tram and notices market deliveries." },
    ],
  });
  await openHeadlessCampaign(context);
  const turns: ContextFixtureTurn[] = [];
  for (const [actionIndex, action] of supplementalActions.entries()) {
    if (actionIndex === 3 && !await compressHeadlessChapter(context, "Market errands complete; cross-town search begins")) throw new Error("Supplemental fixture compression failed.");
    const preState = structuredClone(context.read());
    await playHeadlessTurn(context, action.input);
    await settleHeadlessCampaign(100);
    const postState = context.read();
    const player = postState.activeMessages.findLast((message) => message.role === "player");
    const gm = postState.activeMessages.findLast((message) => message.role === "gm" && message.turnNumber === player?.turnNumber);
    if (!player || !gm) throw new Error(`Missing supplemental transcript messages after ${action.category}`);
    turns.push({
      id: `coastal-market-${turns.length + 1}`,
      source: "generated-noncombat",
      genre: "slice-of-life-market",
      category: action.category,
      turnNumber: player.turnNumber,
      input: player.rawText,
      narrationOutput: gm.rawText,
      diceCheck: gm.diceCheck,
      preState,
    });
  }
  const generationCostUsd = headlessCostUsd(context);
  const cache = { turns, generationCostUsd };
  await mkdir(dirname(cachePath), { recursive: true });
  await writeFile(cachePath, JSON.stringify(cache, null, 2));
  return cache;
}

export async function buildContextFixture({ apiKey, outputPath, supplementalCachePath }: {
  apiKey?: string;
  outputPath: string;
  supplementalCachePath: string;
}): Promise<{ turns: ContextFixtureTurn[]; supplementalGenerationCostUsd: number }> {
  const turns: ContextFixtureTurn[] = [];
  for (const pick of battlePicks) turns.push(await extractBattleTurn(pick));
  let supplementalGenerationCostUsd = 0;
  if (!apiKey && !existsSync(supplementalCachePath)) throw new Error("GEMINI_API_KEY is required to generate the supplemental noncombat fixture once.");
  const supplemental = await generateSupplementalTurns(apiKey ?? "", supplementalCachePath);
  supplementalGenerationCostUsd = supplemental.generationCostUsd;
  turns.push(...supplemental.turns);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify({ version: CONTEXT_FIXTURE_VERSION, turns, supplementalGenerationCostUsd }, null, 2));
  return { turns, supplementalGenerationCostUsd };
}
