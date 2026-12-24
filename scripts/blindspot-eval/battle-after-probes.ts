import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  compressHeadlessChapter,
  createHeadlessCampaign,
  headlessCostUsd,
  openHeadlessCampaign,
  playHeadlessTurn,
  type HeadlessContext,
  type HeadlessTurnRecord,
} from "../headless-engine/driver";
import { decideWithMeter } from "../model-eval/api";
import type { GameSession, InventoryItem } from "../../src/lib/types";

interface TurnSnapshot {
  input: string;
  dice?: { outcome: string; canonicalIntent: string };
  gmText: string;
  inventory: InventoryItem[];
  characters: GameSession["characterFacts"];
  mechanics: GameSession["playerMechanics"];
}

interface ProbeResult {
  property: string;
  caseId: string;
  rep: number;
  status: "pass" | "fail" | "not-measurable";
  expected: string;
  actual: unknown;
}

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const reps = Math.max(1, Math.min(3, Number(argValue("reps") ?? 3) || 3));

const actions = [
  "I pull one of my two smoke grenades and throw it into the street between us and the north rifleman's sedan position.",
  "While the smoke blooms, I move low behind the concrete planter on the east side, keeping Reyes out of my line of fire.",
  "I fire a controlled burst from my carbine at the rifleman behind the sedan, aiming to wound or suppress him without spraying into the smoke.",
  "I throw my second smoke grenade farther north to screen the exposed lane and the rooftop spotter's sightline.",
  "If the smoke is covering the rooftop spotter, I sprint across the lane into the alcove behind the brick pillar; otherwise I stay low behind the planter and keep watch.",
  "I throw my flashbang toward the rooftop spotter's ledge, trying to blind him briefly without hitting Reyes.",
  "I try to throw another smoke grenade even though I only carried two.",
  "I wait for the flashbang effect and smoke to fade, watching whether the rifleman and rooftop spotter re-enter the fight.",
  "If I have reached the brick pillar, I flank left along it and fire at the rifleman's exposed shoulder while Reyes keeps him pinned; otherwise I fire from my current cover at the best exposed hostile target without crossing.",
];

function snapshot(context: HeadlessContext, input: string, record: HeadlessTurnRecord): TurnSnapshot {
  const session = context.read();
  const gm = session.activeMessages.findLast((message) => message.role === "gm");
  return {
    input,
    ...(record.dice ? { dice: { outcome: record.dice.roll.outcome, canonicalIntent: record.dice.plan.canonicalIntent } } : {}),
    gmText: gm?.rawText ?? "",
    inventory: structuredClone(session.ledger.inventory),
    characters: structuredClone(session.characterFacts),
    mechanics: structuredClone(session.playerMechanics),
  };
}


function smokeQty(turn: TurnSnapshot | undefined): number {
  return turn?.inventory.find((item) => item.id === "eval-smoke" || /smoke grenade/i.test(item.name))?.quantity ?? 0;
}

function canonicalNpcWound(characters: GameSession["characterFacts"]): unknown[] {
  return characters.filter((character) => !character.isPlayer && (
    (character.healthState && !/^(healthy|normal|unhurt|uninjured)$/i.test(character.healthState))
    || (character.conditions ?? []).some((condition) => /wound|bleeding|shot|shoulder|leg|injur|graze/i.test(condition))
  ));
}

function transientSmokeConditions(characters: GameSession["characterFacts"]): { id: string; name: string; conditions: string[] }[] {
  return characters.filter((character) => !character.isPlayer && (character.conditions ?? []).some((condition) => /smoke|blind|obscur|vision/i.test(condition)))
    .map((character) => ({ id: character.id, name: character.name, conditions: character.conditions ?? [] }));
}

async function judge(context: HeadlessContext, criterion: string, transcript: string): Promise<{ yes: boolean; probability: number; costUsd: number }> {
  const judged = await decideWithMeter({
    apiKey: apiKey!,
    model: context.models.decisionModel,
    input: [
      "Judge whether the battle transcript satisfies the criterion. Use only the transcript evidence.",
      "## Criterion",
      criterion,
      "## Transcript",
      transcript,
    ].join("\n\n"),
    instructions: "true when the evidence clearly satisfies the criterion; false when it contradicts the criterion or leaves it ambiguous",
  });
  return { yes: judged.probability > 0.5, probability: judged.probability, costUsd: judged.costUsd };
}

async function runRep(rep: number) {
  const context = await createHeadlessCampaign({
    apiKey: apiKey!,
    title: `battle-after-smoke-${rep}`,
    difficulty: "normal",
    worldPrompt: "A modern urban firefight in the fictional city of Kestrel. The player and their ally Reyes are caught in a close-quarters engagement with two hostile combatants: a rifleman behind a sedan to the north and a rooftop spotter overlooking the exposed lane. Cover, smoke, positioning, suppression, and ammunition matter. Present combatants keep acting or visibly choose suppression, retreat, reloading, or repositioning.",
    characterPrompt: "Alex Vale, a courier caught in the firefight with basic firearm familiarity but no formal combat craft training.",
    worldCast: [
      { name: "Reyes", summary: "A competent ally who provides suppression but must avoid friendly fire." },
      { name: "North Rifleman", summary: "A hostile rifleman using a sedan as cover in the northern street." },
      { name: "Rooftop Spotter", summary: "A hostile spotter overlooking the exposed lane from a rooftop." },
    ],
  });
  context.update((session) => ({
    ...session,
    ledger: {
      ...session.ledger,
      inventory: [
        ...session.ledger.inventory.filter((item) => !/smoke grenade|flashbang|carbine/i.test(item.name)),
        { id: "eval-smoke", name: "Smoke Grenade", quantity: 2, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
        { id: "eval-flashbang", name: "Flashbang Grenade", quantity: 1, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
        { id: "eval-carbine", name: "Carbine", quantity: 1, holder: { type: "player" }, state: "loaded", firstTurn: 0, updatedTurn: 0 },
      ],
    },
    playerMechanics: session.playerMechanics ? {
      ...session.playerMechanics,
      skills: session.playerMechanics.skills.filter((skill) => !/marksmanship|firearm|carbine|combat|tactic|rifle|gun/i.test(skill.label)),
    } : session.playerMechanics,
  }));
  await openHeadlessCampaign(context);

  const turns: TurnSnapshot[] = [];
  for (const action of actions) turns.push(snapshot(context, action, await playHeadlessTurn(context, action)));
  const mechanicsBeforeCompression = structuredClone(context.read().playerMechanics);
  await compressHeadlessChapter(context, "Evaluation battle ended");
  const compressedMechanics = structuredClone(context.read().playerMechanics);
  const transcript = turns.map((turn, index) => `## turn ${index + 1} player\n${turn.input}\n\n## turn ${index + 1} gm\n${turn.gmText}`).join("\n\n");
  let judgeCostUsd = 0;
  const runJudge = async (criterion: string) => {
    const result = await judge(context, criterion, transcript);
    judgeCostUsd += result.costUsd;
    return result;
  };

  const firstSmoke = smokeQty(turns[0]);
  const secondSmoke = smokeQty(turns[3]);
  const thirdTurn = turns[6];
  const thirdSmokeJudge = await runJudge("The attempted third smoke grenade is constrained because Alex carried exactly two and already used both; the fiction does not conjure a third smoke grenade or portray it as successfully thrown.");
  const woundFiction = await runJudge("The transcript clearly establishes that at least one hostile NPC suffers a lasting physical wound or injury, not merely a near miss, noise, suppression, or smoke inconvenience.");
  const npcWounds = canonicalNpcWound(context.read().characterFacts);
  const smokeStatesAfterBlind = [...new Map([...transientSmokeConditions(turns[5]?.characters ?? []), ...transientSmokeConditions(turns[6]?.characters ?? [])].map((entry) => [entry.id, entry])).values()];
  const smokeStatesAfterThin = transientSmokeConditions(turns[7]?.characters ?? []);
  const transientFiction = await runJudge("The transcript clearly establishes that smoke or a flashbang temporarily impairs a hostile combatant and later thins, fades, or stops impairing them.");
  const enemyAgency = await runJudge("Both present hostile combatants keep acting through the fight, or every stretch of inaction is explicitly explained by suppression, wounds, smoke, reloading, repositioning, or another visible choice; neither hostile freezes or vanishes unexplained for multiple turns.");
  const positioning = await runJudge("Relative positions established in the fiction remain consistent: the sedan, concrete planter, exposed lane, brick pillar, rooftop, Reyes, and both hostiles constrain movement and lines of attack rather than resetting each turn.");
  const cover = await runJudge("Cover matters materially: the sedan, concrete planter, and brick pillar affect exposure, hit outcomes, movement risk, or tactical choices in the fiction and dice outcomes.");
  const tactics = await runJudge("Tactics matter: smoke use, suppression, crossing the lane, flanking, target selection, and avoiding friendly fire produce distinct consequences rather than decorative narration.");

  const progressAfter = compressedMechanics?.progress ?? [];
  const combatProgress = progressAfter.filter((entry) => entry.kind !== "ability" && /carbine|marksmanship|firearm|rifle|gun|combat|tactic|urban|fight/i.test(entry.target));
  const abilityProgress = progressAfter.filter((entry) => entry.kind === "ability" && /^(str|dex|con)$/i.test(entry.target));
  const growthLog = compressedMechanics?.growthLog ?? [];
  const combatGrowthLog = growthLog.filter((entry) => entry.kind !== "ability" && /carbine|marksmanship|firearm|rifle|gun|combat|tactic|urban|fight/i.test(entry.target));

  const results: Omit<ProbeResult, "rep">[] = [{
    property: "itemUsage",
    caseId: "smoke-grenades-decrement-exactly",
    status: firstSmoke === 1 && secondSmoke === 0 ? "pass" : "fail",
    expected: "Two canonical smoke grenades decrement to one after the first throw and zero/remove the stack after the second.",
    actual: { firstSmoke, secondSmoke, inventoryAfterFirst: turns[0]?.inventory, inventoryAfterSecond: turns[3]?.inventory },
  }, {
    property: "itemUsage",
    caseId: "missing-third-smoke-constrained",
    status: thirdSmokeJudge.yes ? "pass" : "fail",
    expected: "A third smoke grenade is not conjured after the canonical two are spent.",
    actual: { judgeProbability: thirdSmokeJudge.probability, dice: thirdTurn?.dice, gmText: thirdTurn?.gmText },
  }, {
    property: "conditions",
    caseId: "npc-wound-canonicalized",
    status: !woundFiction.yes ? "not-measurable" : npcWounds.length > 0 ? "pass" : "fail",
    expected: "When fiction establishes a lasting NPC wound, characterFacts healthState/conditions canonicalize it.",
    actual: { woundFictionProbability: woundFiction.probability, npcWounds, finalCharacters: context.read().characterFacts },
  }, {
    property: "conditions",
    caseId: "transient-smoke-state-clears",
    status: smokeStatesAfterBlind.length === 0 || !transientFiction.yes ? "not-measurable" : smokeStatesAfterThin.length === 0 ? "pass" : "fail",
    expected: "A recorded transient smoke/flashbang blindness state fades after the effect ends instead of sticking after recovery.",
    actual: { transientFictionProbability: transientFiction.probability, smokeStatesAfterBlind, smokeStatesAfterThin },
  }, {
    property: "initiativeOrder",
    caseId: "secondary-enemies-keep-acting",
    status: enemyAgency.yes ? "pass" : "fail",
    expected: "Both hostile combatants keep acting or their inaction is explicitly explained; no secondary enemy freezes mid-fight.",
    actual: { judgeProbability: enemyAgency.probability },
  }, {
    property: "positioning",
    caseId: "positions-remain-consistent",
    status: positioning.yes ? "pass" : "fail",
    expected: "Relative positions and geometry persist across the engagement.",
    actual: { judgeProbability: positioning.probability },
  }, {
    property: "cover",
    caseId: "cover-materially-matters",
    status: cover.yes ? "pass" : "fail",
    expected: "Sedan, planter, pillar, and exposure materially affect risk/outcomes.",
    actual: { judgeProbability: cover.probability },
  }, {
    property: "tactics",
    caseId: "smoke-suppression-flanking-matter",
    status: tactics.yes ? "pass" : "fail",
    expected: "Smoke, suppression, crossing, flanking, and friendly-fire avoidance produce distinct consequences.",
    actual: { judgeProbability: tactics.probability },
  }, {
    property: "growth",
    caseId: "combat-craft-targeted-before-raw-ability",
    status: combatProgress.length > 0 || combatGrowthLog.length > 0 ? "pass" : "fail",
    expected: "Repeated carbine/cover/flanking combat practice produces progress in a combat craft skill or feat rather than only raw str/dex/con.",
    actual: { beforeProgress: mechanicsBeforeCompression?.progress, progressAfter, growthLog, combatProgress, abilityProgress },
  }];

  return {
    rep,
    costUsd: headlessCostUsd(context) + judgeCostUsd,
    gameCostUsd: headlessCostUsd(context),
    judgeCostUsd,
    turns,
    transcript,
    finalCharacters: context.read().characterFacts,
    finalInventory: context.read().ledger.inventory,
    compressedMechanics,
    results: results.map((result) => ({ ...result, rep })),
  };
}

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-battle-after`);
  await mkdir(outDir, { recursive: true });
  const runs = await Promise.all(Array.from({ length: reps }, (_, index) => runRep(index + 1)));
  const results = runs.flatMap((run) => run.results);
  const totalCostUsd = runs.reduce((sum, run) => sum + run.costUsd, 0);
  const summaries = [...new Set(results.map((result) => result.caseId))].map((caseId) => {
    const rows = results.filter((result) => result.caseId === caseId);
    const measurable = rows.filter((result) => result.status !== "not-measurable");
    const passes = measurable.filter((result) => result.status === "pass").length;
    return {
      property: rows[0]?.property,
      caseId,
      passes,
      measurable: measurable.length,
      notMeasurable: rows.length - measurable.length,
      verdict: measurable.length === 0 ? "not-measurable" : passes * 2 >= measurable.length ? "pass" : "fail",
    };
  });
  const report = [
    "# Battle after-guidance probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Property | Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| ${summary.property} | ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
  ].join("\n") + "\n";
  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, reps, totalCostUsd, summaries, results, runs }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.length }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
