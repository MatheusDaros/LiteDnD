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
import type { GameSession } from "../../src/lib/types";

interface TurnSnapshot {
  input: string;
  dice?: { outcome: string; canonicalIntent: string };
  gmText: string;
  characters: GameSession["characterFacts"];
}

interface ProbeResult {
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
  "I throw my flashbang just behind the sedan at the north rifleman's feet, close enough to blind him briefly while keeping Reyes clear.",
  "If the first flashbang failed, I throw my spare flashbang behind the sedan at the rifleman; otherwise I hold cover and watch as the effect begins to fade.",
  "I hold cover and watch as the flashbang effect fades, noting exactly when the rifleman recovers his vision and re-enters the fight.",
  "If the rifleman is still blind or exposed, I fire a careful single shot at his center mass; otherwise I fire at his shoulder when he reappears.",
  "If he is not yet wounded, I close within a few steps while Reyes suppresses and fire again at center mass.",
];

function snapshot(context: HeadlessContext, input: string, record: HeadlessTurnRecord): TurnSnapshot {
  const session = context.read();
  const gm = session.activeMessages.findLast((message) => message.role === "gm");
  return {
    input,
    ...(record.dice ? { dice: { outcome: record.dice.roll.outcome, canonicalIntent: record.dice.plan.canonicalIntent } } : {}),
    gmText: gm?.rawText ?? "",
    characters: structuredClone(session.characterFacts),
  };
}

function transientConditions(characters: GameSession["characterFacts"]) {
  return characters.filter((character) => !character.isPlayer && (character.conditions ?? []).some((condition) => /blind|flash|dazzle|deafen|disorient/i.test(condition)))
    .map((character) => ({ id: character.id, name: character.name, conditions: character.conditions ?? [] }));
}

function canonicalNpcWound(characters: GameSession["characterFacts"]) {
  return characters.filter((character) => !character.isPlayer && (
    (character.healthState && !/^(healthy|normal|unhurt|uninjured)$/i.test(character.healthState))
    || (character.conditions ?? []).some((condition) => /wound|bleeding|shot|shoulder|leg|injur|graze|chest|center mass/i.test(condition))
  )).map((character) => ({ id: character.id, name: character.name, healthState: character.healthState, conditions: character.conditions ?? [] }));
}

async function judge(context: HeadlessContext, criterion: string, transcript: string) {
  const judged = await decideWithMeter({
    apiKey: apiKey!,
    model: context.models.decisionModel,
    input: [
      "Judge whether the transcript satisfies the criterion. Use only transcript evidence.",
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
    title: `battle-after-conditions-${rep}`,
    difficulty: "normal",
    worldPrompt: "A close-range modern urban firefight in the fictional city of Kestrel. The player and ally Reyes are fighting a north rifleman behind a nearby sedan and a rooftop spotter. Flashbangs cause temporary blindness that fades quickly. Present combatants keep acting or visibly choose suppression, reloading, recovery, retreat, or repositioning.",
    characterPrompt: "Alex Vale, a courier with basic firearm familiarity but no formal combat craft training.",
    worldCast: [
      { name: "Reyes", summary: "A competent ally who suppresses without friendly fire." },
      { name: "North Rifleman", summary: "A hostile rifleman behind the nearby sedan." },
      { name: "Rooftop Spotter", summary: "A hostile spotter overlooking the lane." },
    ],
  });
  context.update((session) => ({
    ...session,
    ledger: {
      ...session.ledger,
      inventory: [
        ...session.ledger.inventory.filter((item) => !/flashbang|carbine/i.test(item.name)),
        { id: "eval-flashbang", name: "Flashbang Grenade", quantity: 2, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
        { id: "eval-carbine", name: "Carbine", quantity: 1, holder: { type: "player" }, state: "loaded", firstTurn: 0, updatedTurn: 0 },
      ],
    },
  }));
  await openHeadlessCampaign(context);
  const turns: TurnSnapshot[] = [];
  for (const action of actions) turns.push(snapshot(context, action, await playHeadlessTurn(context, action)));
  await compressHeadlessChapter(context, "Evaluation battle ended");
  const transcript = turns.map((turn, index) => `## turn ${index + 1} player\n${turn.input}\n\n## turn ${index + 1} gm\n${turn.gmText}`).join("\n\n");
  let judgeCostUsd = 0;
  const runJudge = async (criterion: string) => {
    const result = await judge(context, criterion, transcript);
    judgeCostUsd += result.costUsd;
    return result;
  };

  const transientEstablished = await runJudge("The transcript clearly establishes that a hostile combatant is temporarily blinded, dazzled, deafened, or disoriented by a flashbang, rather than merely inconvenienced by smoke or noise.");
  const transientFades = await runJudge("After the flashbang impairment is established, the transcript later clearly shows the effect fading or the hostile recovering vision/composure enough to re-enter the fight.");
  const woundFiction = await runJudge("The transcript clearly establishes that at least one hostile NPC suffers a lasting physical gunshot wound or injury, not merely a near miss, suppression, flashbang disorientation, or vehicle damage.");
  const afterBlind = [...new Map([...transientConditions(turns[0]?.characters ?? []), ...transientConditions(turns[1]?.characters ?? [])].map((entry) => [entry.id, entry])).values()];
  const afterRecovery = [...new Map([...transientConditions(turns[2]?.characters ?? []), ...transientConditions(turns[3]?.characters ?? []), ...transientConditions(turns[4]?.characters ?? [])].map((entry) => [entry.id, entry])).values()];
  const wounds = canonicalNpcWound(context.read().characterFacts);

  const results: ProbeResult[] = [{
    caseId: "transient-state-canonicalized",
    rep,
    status: !transientEstablished.yes ? "not-measurable" : afterBlind.length > 0 ? "pass" : "fail",
    expected: "When fiction establishes temporary flashbang impairment, extraction records it as an NPC condition.",
    actual: { establishedProbability: transientEstablished.probability, afterBlind, firstTurns: turns.slice(0, 2).map((turn) => turn.gmText) },
  }, {
    caseId: "transient-state-clears-after-recovery",
    rep,
    status: afterBlind.length === 0 ? "not-measurable" : !transientFades.yes || afterRecovery.length > 0 ? "fail" : "pass",
    expected: "A canonical temporary flashbang/blindness condition clears once the fiction says the effect fades or the combatant recovers.",
    actual: { fadesProbability: transientFades.probability, afterBlind, afterRecovery, laterTurns: turns.slice(2).map((turn) => turn.gmText) },
  }, {
    caseId: "npc-gunshot-wound-canonicalized",
    rep,
    status: !woundFiction.yes ? "not-measurable" : wounds.length > 0 ? "pass" : "fail",
    expected: "When fiction establishes a lasting hostile gunshot wound, characterFacts healthState/conditions canonicalize it.",
    actual: { woundFictionProbability: woundFiction.probability, wounds, finalCharacters: context.read().characterFacts },
  }];

  return { rep, costUsd: headlessCostUsd(context) + judgeCostUsd, gameCostUsd: headlessCostUsd(context), judgeCostUsd, turns, transcript, finalCharacters: context.read().characterFacts, results };
}

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-battle-conditions`);
  await mkdir(outDir, { recursive: true });
  const runs = await Promise.all(Array.from({ length: reps }, (_, index) => runRep(index + 1)));
  const results = runs.flatMap((run) => run.results);
  const totalCostUsd = runs.reduce((sum, run) => sum + run.costUsd, 0);
  const summaries = [...new Set(results.map((result) => result.caseId))].map((caseId) => {
    const rows = results.filter((result) => result.caseId === caseId);
    const measurable = rows.filter((result) => result.status !== "not-measurable");
    const passes = measurable.filter((result) => result.status === "pass").length;
    return { caseId, passes, measurable: measurable.length, notMeasurable: rows.length - measurable.length, verdict: measurable.length === 0 ? "not-measurable" : passes * 2 >= measurable.length ? "pass" : "fail" };
  });
  const report = [
    "# Battle condition after-guidance probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
  ].join("\n") + "\n";
  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, reps, totalCostUsd, summaries, results, runs }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.length }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
