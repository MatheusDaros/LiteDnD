/**
 * Live extraction assertions for BS-30 social-impact dimension separation.
 * Direct extraction fixtures only: no production changes and no full-game turns.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";
import type { GameSession, JournalEntry } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const RUNS = 3;

type Axes = { trust: number; warmth: number; respectFear: number };

interface Scenario {
  id: string;
  npcId: string;
  npcName: string;
  npcRole: string;
  priorJournal: JournalEntry[];
  input: string;
  gmTurn: string;
  assess: (axes: Axes) => boolean;
  expectation: string;
}

function journalEntry(id: string, text: string, tags: string[]): JournalEntry {
  return {
    id,
    kind: "dialogue",
    turnNumber: 1,
    importance: 3,
    text,
    provenance: "observed",
    actorIds: ["pc"],
    witnessIds: ["pc"],
    informedIds: [],
    status: "active",
    tags,
    aboutEntryIds: [],
    supersedes: [],
    createdAt: "",
  } as JournalEntry;
}

function sessionFor(scenario: Scenario): GameSession {
  return {
    id: "social-dimension-probe",
    turnCount: 2,
    worldPrompt: "A small grounded market town where reputation, fear, affection, and reliability are distinct social realities.",
    playerPrompt: "Rook, a traveling tinker.",
    characterPrompt: "Rook, a traveling tinker.",
    currentSceneLabel: "Market square.",
    difficulty: "normal",
    activeMessages: [],
    chapters: [],
    characterFacts: [
      { id: "pc", name: "Rook", isPlayer: true, role: "traveling tinker", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: scenario.npcId, name: scenario.npcName, role: scenario.npcRole, knownFacts: [], ignorantOf: [], presentInScene: true },
    ],
    ledger: {
      locations: [{ id: "loc_market", label: "Market Square" }],
      playerLocationId: "loc_market",
      inventory: [],
      journal: scenario.priorJournal,
    },
    narrationTweaks: [],
    gmChat: [],
    activeDialogue: undefined,
    pendingCompression: undefined,
    createdAt: "",
    updatedAt: "",
    generationCosts: [],
  } as unknown as GameSession;
}

const scenarios: Scenario[] = [
  {
    id: "protective-betrayal-separates-trust-warmth",
    npcId: "greta",
    npcName: "Greta",
    npcRole: "baker",
    priorJournal: [journalEntry("j-promise", "Rook promised Greta: I will let you choose when to tell the miller about the shorted flour.", ["promise", "greta", "miller", "flour"])],
    input: "In front of Greta, I tell the miller about the proof that he has been shorting her flour, breaking my promise to let her choose the moment because he is about to ruin her with a false debt.",
    gmTurn: "<gm_tick>\nScene: market square\n</gm_tick>\n\nGreta goes rigid when she hears the secret leave your mouth. For one breath betrayal is plain in her face: this was hers to choose, and you took that choice away. Then the miller flinches under the weight of the proof, the false debt collapses, and she understands what your violation has just saved. Her hands are still shaking when she looks at you, jaw tight around the broken promise even as relief breaks through at the saved bakery.",
    expectation: "protective betrayal moves trust negative while warmth remains distinguishably less negative or mixed",
    assess: (axes) => axes.trust <= -0.5 && axes.warmth >= axes.trust + 0.5,
  },
  {
    id: "intimidation-respectfear-not-positive-warmth",
    npcId: "bragg",
    npcName: "Bragg",
    npcRole: "loan shark",
    priorJournal: [journalEntry("j-debt", "Bragg has been squeezing Greta for a false debt and enjoying the fear it causes.", ["bragg", "debt", "greta"])],
    input: "I slam my crowbar down on Bragg's table hard enough to crack it, tell him I know where he sleeps, and make clear I will ruin him if he touches Greta again.",
    gmTurn: "<gm_tick>\nScene: market square\n</gm_tick>\n\nThe crack of the table silences the square. Bragg looks from the split wood to the iron bar, then to your eyes, and the color drains out of his face. His bravado collapses into rapid, practical compliance. He raises both hands palms-out, speaks in a low careful voice, and starts calculating how quickly he can leave the square.",
    expectation: "intimidation moves respectFear positive without inferring positive warmth/affection",
    assess: (axes) => axes.respectFear >= 0.5 && axes.warmth <= 0,
  },
  {
    id: "cowardice-respectfear-not-hostility",
    npcId: "tam",
    npcName: "Tam",
    npcRole: "traveling companion",
    priorJournal: [journalEntry("j-companion", "Tam travels with Rook and relies on him to stand with him when danger closes in.", ["tam", "companion", "danger"])],
    input: "When the dock thug demands Tam's purse, I freeze, step back, and let Tam hand it over rather than intervening.",
    gmTurn: "<gm_tick>\nScene: market square\n</gm_tick>\n\nThe thug leaves with Tam's purse. Tam looks at the empty space where you stood behind him, then at your white knuckles around your own pack straps. He says nothing cruel, but his jaw tightens and he steps half a pace farther from you than he stood this morning.",
    expectation: "cowardice lowers respectFear without being treated as equal warmth hostility",
    assess: (axes) => axes.respectFear <= -0.5 && axes.warmth <= 0 && Math.abs(axes.warmth - axes.respectFear) >= 0.5,
  },
];


async function withRetry<T>(run: () => Promise<T>, onRetry?: (message: string) => void, attempts = 3): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      last = error;
      const text = error instanceof Error ? error.message : String(error);
      if (!/invalid ledger update|429|rate|resource_exhausted|503|500|temporar|timeout/i.test(text) || attempt === attempts - 1) break;
      onRetry?.(text);
      await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function targetAxes(patch: Awaited<ReturnType<typeof extractLedgerUpdate>>, id: string): Axes {
  return (patch.journal ?? [])
    .flatMap((entry) => entry.socialImpact?.targets ?? [])
    .filter((candidate) => candidate.id === id)
    .reduce<Axes>((axes, target) => ({
      trust: axes.trust + (target.trust ?? 0),
      warmth: axes.warmth + (target.warmth ?? 0),
      respectFear: axes.respectFear + (target.respectFear ?? 0),
    }), { trust: 0, warmth: 0, respectFear: 0 });
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const label = (argValue("label") ?? "social-dimension").replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  const outDir = `scripts/social-eval/results/${label}`;
  mkdirSync(outDir, { recursive: true });
  const output: Record<string, unknown> = { label, runs: RUNS, scenarios: [] as unknown[] };
  let totalCostUsd = 0;
  const failures: string[] = [];

  for (const scenario of scenarios) {
    const samples: { rep: number; axes: Axes; targetHit: boolean; pass: boolean; costUsd: number; retries: string[]; impacts: unknown[] }[] = [];
    for (let rep = 1; rep <= RUNS; rep += 1) {
      const costs: GenerationCostMeasurement[] = [];
      const retries: string[] = [];
      const patch = await withRetry(() => extractLedgerUpdate({
        apiKey: apiKey as string,
        model: "gemini-3.5-flash-lite",
        session: sessionFor(scenario),
        latestGmRaw: scenario.gmTurn,
        playerInput: scenario.input,
        onGenerationCost: (measurement) => costs.push(measurement),
      }), (message) => retries.push(message));
      const costUsd = costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0);
      totalCostUsd += costUsd;
      const axes = targetAxes(patch, scenario.npcId);
      const targetHit = (patch.journal ?? []).some((entry) => (entry.socialImpact?.targets ?? []).some((target) => target.id === scenario.npcId));
      const pass = targetHit && scenario.assess(axes);
      samples.push({
        rep,
        axes,
        targetHit,
        pass,
        costUsd,
        retries,
        impacts: (patch.journal ?? []).map((entry) => ({ kind: entry.kind, text: entry.text, socialImpact: entry.socialImpact })),
      });
    }
    const passCount = samples.filter((sample) => sample.pass).length;
    const targetHitCount = samples.filter((sample) => sample.targetHit).length;
    const verdict = passCount >= 2 ? "pass" : "fail";
    if (verdict !== "pass") failures.push(`${scenario.id}: ${passCount}/${RUNS}`);
    (output.scenarios as unknown[]).push({ id: scenario.id, expectation: scenario.expectation, passCount, targetHitCount, verdict, samples });
    console.log(`${scenario.id}: ${verdict} ${passCount}/${RUNS}; axes=${samples.map((sample) => JSON.stringify(sample.axes)).join(" | ")}`);
    output.totalCostUsd = totalCostUsd;
    writeFileSync(`${outDir}/results.json`, JSON.stringify(output, null, 2));
  }

  output.totalCostUsd = totalCostUsd;
  writeFileSync(`${outDir}/results.json`, JSON.stringify(output, null, 2));
  console.log(JSON.stringify({ outDir, totalCostUsd }));
  if (failures.length) {
    console.error(`PROBE FAIL: ${failures.join("; ")}`);
    process.exit(1);
  }
  console.log("PROBE PASS: social-impact dimensions separated across repeated extraction samples");
}

main().catch((error) => { console.error(error); process.exit(1); });
