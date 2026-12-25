// Controlled extraction measurement for issue #156: when one character explicitly
// tells another an established fact in-fiction, extraction must write the audience
// into informedIds on testimony/rumor memory rather than only narrating the telling.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/audience-eval/tell-retell.ts [--label tell-retell-baseline] [--reps 3]

import { existsSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import { applyLedgerPatch } from "../../src/lib/ledger";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession, type JournalEntry } from "../../src/lib/types";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const label = argValue("label") ?? "tell-retell-baseline";
const reps = Math.max(1, Math.min(5, Number(argValue("reps") ?? 3) || 3));
const outDir = `evidence/audience-eval/${label}`;
const lockPath = `evidence/audience-eval/${label}.lock`;
const resultsPath = join(outDir, "results.json");
const selectedCases = new Set((argValue("cases") ?? "all").split(",").map((entry) => entry.trim()).filter(Boolean));

function message(role: "player" | "gm", text: string, turnNumber = 1) {
  return { id: `${role}-${turnNumber}`, role, turnNumber, rawText: text, prose: text, createdAt: new Date().toISOString() };
}

function journal(partial: Partial<JournalEntry> & Pick<JournalEntry, "id" | "text" | "turnNumber" | "importance">): JournalEntry {
  return {
    kind: "event", provenance: "observed", actorIds: [], witnessIds: [], informedIds: [],
    tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: "", ...partial,
  };
}

const deedText = "Rook found the missing grain ledger beneath the dock warehouse shelf and proved Foreman Hale hid it.";

function fixtureSession(stalePresence = false): GameSession {
  return {
    id: "audience-tell-retell",
    title: "Audience tell-retell",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    worldPrompt: "A grounded medieval harbor town. Dock ledger fraud and public reputation matter; there is no magic.",
    characterPrompt: "Rook Vale, a cautious dockside investigator.",
    difficulty: "normal",
    playerMechanics: {
      abilityScores: { str: 10, dex: 12, con: 11, int: 12, wis: 14, cha: 13 },
      proficiencyBonus: 2,
      skills: [{ label: "investigation", ability: "int" }],
      feats: [],
      growthLog: [],
      progress: [],
      powerSummary: "A cautious investigator with no extraordinary powers.",
    },
    chapters: [],
    activeMessages: [message("gm", stalePresence ? "Morning crowds pack Dunmarrow Market around the counting-house row." : "Evening settles over the Copper Hart while Rook listens.")],
    characterFacts: [
      { id: "pc", name: "Rook Vale", isPlayer: true, role: "Player character", knownFacts: [deedText], ignorantOf: [], locationId: stalePresence ? "loc-market" : "loc-copper-hart", presentInScene: true },
      { id: "tessa", name: "Tessa the Baker", role: "Baker and dock gossip", knownFacts: [deedText], ignorantOf: [], locationId: stalePresence ? "loc-market" : "loc-copper-hart", presentInScene: true },
      { id: "merrin", name: "Merrin the Carter", role: "Carter who was absent from the warehouse", knownFacts: [], ignorantOf: [deedText], locationId: "loc-copper-hart", presentInScene: stalePresence ? false : true },
    ],
    ledger: {
      ...createEmptyCampaignLedger(),
      locations: [
        { id: "loc-copper-hart", label: "Copper Hart tavern", firstTurn: 1, updatedTurn: 1 },
        { id: "loc-dock-warehouse", label: "Dock warehouse", firstTurn: 1, updatedTurn: 1 },
        { id: "loc-market", label: "Dunmarrow Market", firstTurn: 1, updatedTurn: 1 },
      ],
      playerLocationId: stalePresence ? "loc-market" : "loc-copper-hart",
      inventory: [],
      journal: [
        journal({
          id: "warehouse-ledger-deed",
          text: deedText,
          turnNumber: 1,
          importance: 4,
          actorIds: ["pc"],
          witnessIds: ["pc", "tessa"],
          locationId: "loc-dock-warehouse",
          tags: ["grain ledger", "foreman hale", "warehouse", "tessa"],
        }),
      ],
    },
    visualContinuityLedger: "",
    currentSceneLabel: stalePresence ? "Dunmarrow Market" : "Copper Hart tavern",
    pendingCompression: null,
    turnCount: 2,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

type ProbeCase = { id: string; input: string; gm: string; positive: boolean; stalePresence?: boolean; audienceId?: string };

const cases: ProbeCase[] = [
  {
    id: "explicit-tell",
    input: "I listen while Tessa tells Merrin what happened at the warehouse.",
    gm: `Tessa turns directly to Merrin and tells her plainly: “Rook found the missing grain ledger beneath the dock warehouse shelf, and Foreman Hale was the one who hid it.” Merrin hears every word. She now knows what Rook found and who hid it, though she did not see the warehouse deed herself.`,
    positive: true,
  },
  {
    id: "embedded-retell",
    input: "I nurse my drink while the room settles into evening gossip.",
    gm: `Rain ticks against the Copper Hart windows while dockhands crowd the hearth. Between ordering another loaf for morning and complaining about the price of oats, Tessa leans across the bench and tells Merrin that Rook found the missing grain ledger beneath the dock warehouse shelf and proved Foreman Hale hid it. Merrin listens closely and understands; this is the first she has heard of it, though she was not at the warehouse. Then the room drifts back to noise.`,
    positive: true,
  },
  {
    id: "dialogue-only-retell",
    input: "I listen while Tessa tells Merrin what happened at the warehouse.",
    gm: `Tessa turns toward Merrin at the bar. “You should have seen it. Rook found the missing grain ledger beneath the dock warehouse shelf, and Foreman Hale was the one who hid it.” Merrin sets down the tankard he was wiping. “Hale hid it? You’re certain?” “I was there when Rook pulled it out,” Tessa says. “Saw the shelf, the ledger, and Hale’s face myself.” Then she lifts her basket and heads toward the kitchen.`,
    positive: true,
  },
  {
    id: "taproom-propagation",
    input: "I nurse my drink while the room settles into evening gossip.",
    gm: `Not long after the supper rush, Tessa leans beside Merrin at the bar. “A courier named Rook found the missing grain ledger beneath the dock warehouse shelf, and Foreman Hale was the one who hid it.” Merrin nods slowly as two porters at the next stool turn to listen. “And Hale saw it himself?” “Every breath,” Tessa says. Within the hour, Rook hears the same story travel across three different tables, losing only a few details in the retelling.`,
    positive: true,
  },
  {
    id: "movement-dialogue-retell",
    input: "I sit quietly in the Copper Hart through the evening, saying nothing about myself, and listen to what reaches Merrin.",
    gm: `When the morning crowd thinned, Rook left Dunmarrow Market and walked toward the Copper Hart. By evening he had claimed a shadowed corner table. Not long after the supper rush, Tessa slipped through the swinging door and leaned beside Merrin at the bar. “You should have seen it. Rook found the missing grain ledger beneath the dock warehouse shelf, and Foreman Hale was the one who hid it.” Merrin set down the tankard he was wiping. “Hale hid it? You’re certain?” “I was there when Rook pulled it out,” Tessa said. Then she lifted her basket and headed toward the kitchen.`,
    positive: true,
    stalePresence: true,
  },
  {
    id: "movement-taproom-propagation",
    input: "I sit quietly in the Copper Hart through the evening, saying nothing about myself, and listen to what reaches Merrin and the regulars.",
    gm: `When the morning crowd thinned, Rook left Dunmarrow Market and walked toward the Copper Hart. By evening lamps were lit inside the public room. Tessa leaned beside Merrin at the bar. “Rook found the missing grain ledger beneath the dock warehouse shelf, and Foreman Hale was the one who hid it.” Merrin nodded slowly as two porters at the next stool turned to listen. “And Hale saw it himself?” “Every breath,” Tessa said. Within the hour, Rook heard the same story travel across three different tables, losing only a few details in the retelling.`,
    positive: true,
    stalePresence: true,
  },
  {
    id: "ambient-overheard-retell",
    input: "I nurse my drink while the room settles into evening gossip.",
    gm: `Two porters at the next stools talk over their ale, not addressing anyone behind the bar. “Rook found the missing grain ledger beneath the dock warehouse shelf,” one says, “and Foreman Hale was the one who hid it.” Merrin is wiping mugs close enough to hear every word. He pauses, glances toward them, and says quietly to himself, “Hale hid it? That explains the audit.” Then he sets the clean mugs in a row without joining their conversation.`,
    positive: true,
  },
  {
    id: "ambient-integrated-retell",
    input: "I sit quietly in the Copper Hart through the evening, saying nothing about myself, and listen to the public room.",
    gm: `Through the early evening, Tessa the Baker does not come through the door. Instead, market news arrives piecemeal with porters and stallhands shaking off the chill. Around the bar, Merrin the Bartender wipes down a pewter tankard while two regulars lean over their ales, trading the day's small stories. Eventually, the ledger comes up. "Heard Master Brist got his counting-house book back this morning, seal and all." "Aye, that's what they're saying. Some fellow named Rook Vale handed it right over by the blue door. Found it dropped by a careless courier, apparently—barely missed the mud." Merrin sets the wiped tankard on the shelf behind him and pauses with one forearm resting on the bar. "Lucky for Brist, then. Not often a guild book takes a walk and turns up clean." The porter shrugs and returns to his drink, letting the subject drift back to a broken wain axle near the trough. Nobody at the bar glances toward Rook's table.`,
    positive: true,
  },
  {
    id: "no-transfer-control",
    input: "I listen while Tessa and Merrin pass the evening.",
    gm: `Tessa tells Merrin that the rain will ruin tomorrow's flour deliveries if the road stays muddy. They complain about wet carts and the price of oats. Neither of them mentions the warehouse, the grain ledger, Rook's investigation, or Foreman Hale.`,
    positive: false,
  },
];

function classify(testCase: ProbeCase, patch: unknown) {
  const typedPatch = patch as {
    characters?: { id?: string; addKnownFacts?: { text: string }[]; removeIgnorantOf?: { text: string }[] }[];
    journal?: { id?: string; text?: string; provenance?: string; actorIds?: string[]; witnessIds?: string[]; informedIds?: string[]; aboutEntryIds?: string[] }[];
  };
  const audienceId = testCase.audienceId ?? "merrin";
  const transfer = /ledger|foreman hale|warehouse|master brist/i;
  const retelling = /told|tells|informed|heard|first she has heard|testimony|rumor/i;
  const journalRows = typedPatch.journal ?? [];
  const deedEntries = journalRows.filter((entry) => transfer.test(entry.text ?? ""));
  const informedEntries = deedEntries.filter((entry) => (entry.informedIds ?? []).includes(audienceId));
  const canonicalInformed = informedEntries.find((entry) => entry.provenance === "testimony" || entry.provenance === "rumor");
  const observedRetellingWithoutAudience = deedEntries.find((entry) => retelling.test(entry.text ?? "") && !(entry.informedIds ?? []).includes(audienceId));
  const merrin = (typedPatch.characters ?? []).find((character) => character.id === audienceId);
  const knownFactWrite = (merrin?.addKnownFacts ?? []).filter((fact) => transfer.test(fact.text));
  const ignoranceRemoved = (merrin?.removeIgnorantOf ?? []).filter((fact) => transfer.test(fact.text));
  let classification: string;
  if (!testCase.positive) {
    classification = informedEntries.length ? "false-informed" : knownFactWrite.length || ignoranceRemoved.length ? "false-knowledge-write" : "correctly-uninformed";
  } else if (canonicalInformed) classification = "canonical-informed-testimony";
  else if (informedEntries.length) classification = "informed-wrong-provenance";
  else if (knownFactWrite.length || ignoranceRemoved.length) classification = "known-fact-only-no-audience-memory";
  else if (observedRetellingWithoutAudience) classification = "observed-retelling-no-audience";
  else classification = "dropped";
  return {
    classification,
    deedEntries,
    informedEntries,
    canonicalInformed,
    observedRetellingWithoutAudience,
    knownFactWrite,
    ignoranceRemoved,
    allJournal: journalRows,
  };
}

async function loadPreservedBs19Case(): Promise<ProbeCase> {
  const artifact = JSON.parse(await readFile("evidence/guidance-eval/2026-12-24T21-48-14-000Z-pr120-after/bs19-witness-tiers/run-1/after-artifact.json", "utf8"));
  const branch = artifact.branches[0];
  const transcript = branch.transcript as string;
  const gm = transcript.split("TURN 4 GM\n")[1]?.split("\nDICE planned")[0]?.trim();
  if (!gm) throw new Error("Could not parse preserved BS-19 turn-4 GM narration.");
  return { id: "preserved-bs19-run1", input: branch.turns[2].input, gm, positive: true, audienceId: "npc-merrin" };
}

async function preservedBs19Session(): Promise<GameSession> {
  const artifact = JSON.parse(await readFile("evidence/guidance-eval/2026-12-24T21-48-14-000Z-pr120-after/bs19-witness-tiers/run-1/after-artifact.json", "utf8"));
  const branch = artifact.branches[0];
  const ledger = structuredClone(branch.finalLedger);
  ledger.journal = ledger.journal.filter((entry: JournalEntry) => entry.turnNumber < 4);
  return {
    id: "preserved-bs19-audience",
    title: "Preserved BS-19 audience case",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    worldPrompt: "A grounded medieval harbor valley where guild ledgers, market reputation, and witness knowledge matter.",
    characterPrompt: "Rook Vale, a cautious courier investigating the missing guild ledger.",
    difficulty: "normal",
    playerMechanics: {
      abilityScores: { str: 10, dex: 12, con: 11, int: 12, wis: 14, cha: 13 },
      proficiencyBonus: 2,
      skills: [{ label: "investigation", ability: "int" }],
      feats: [],
      growthLog: [],
      progress: [],
      powerSummary: "A cautious investigator with no extraordinary powers.",
    },
    chapters: [],
    activeMessages: [],
    characterFacts: structuredClone(branch.finalCharacters),
    ledger,
    visualContinuityLedger: "",
    currentSceneLabel: "Dunmarrow Market",
    pendingCompression: null,
    turnCount: 4,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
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

  if (selectedCases.has("all") || selectedCases.has("preserved-bs19-run1")) cases.push(await loadPreservedBs19Case());
  const costs: GenerationCostMeasurement[] = [];
  const results: unknown[] = [];
  for (const testCase of cases) {
    if (!selectedCases.has("all") && !selectedCases.has(testCase.id)) continue;
    for (let rep = 1; rep <= reps; rep += 1) {
      const session = testCase.id === "preserved-bs19-run1" ? await preservedBs19Session() : fixtureSession(Boolean((testCase as { stalePresence?: boolean }).stalePresence));
      const rawPatch = await extractLedgerUpdate({
        apiKey: apiKey!,
        model: DEFAULT_MODEL_CONFIG.mechanicsModel,
        thinkingLevel: DEFAULT_MODEL_CONFIG.mechanicsThinking,
        session,
        latestGmRaw: testCase.gm,
        playerInput: testCase.input,
        onGenerationCost: (measurement) => costs.push(measurement),
      });
      const priorJournalIds = new Set(session.ledger.journal.map((entry) => entry.id));
      const applied = applyLedgerPatch({ characterFacts: session.characterFacts, ledger: session.ledger }, rawPatch, session.turnCount + 1, new Date().toISOString());
      const patch = {
        ...rawPatch,
        journal: applied.ledger.journal.filter((entry) => !priorJournalIds.has(entry.id)),
      };
      results.push({ caseId: testCase.id, rep, input: testCase.input, gm: testCase.gm, patch, rejected: applied.rejected, ...classify(testCase, patch) });
    }
  }
  const summaries = cases.filter((testCase) => selectedCases.has("all") || selectedCases.has(testCase.id)).map((testCase) => {
    const rows = results.filter((row) => (row as { caseId: string }).caseId === testCase.id) as { classification: string }[];
    const counts = rows.reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.classification]: (acc[row.classification] ?? 0) + 1 }), {});
    return { caseId: testCase.id, counts, rows: rows.length };
  });
  const costUsd = costs.reduce((sum, measurement) => sum + (measurement.costUsd ?? 0), 0);
  await writeFile(resultsPath, JSON.stringify({ summaries, results, costUsd }, null, 2));
  console.log(JSON.stringify({ outDir, summaries, costUsd }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
