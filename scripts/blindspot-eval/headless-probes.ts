import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  compressHeadlessChapter,
  createHeadlessCampaign,
  createSessionAccess,
  headlessCostUsd,
  openHeadlessCampaign,
  playHeadlessTurn,
  type HeadlessContext,
  type HeadlessTurnRecord,
} from "../headless-engine/driver";
import { decideWithMeter, generateJsonWithMeter } from "../model-eval/api";
import type { GameSession } from "../../src/lib/types";

interface TurnSnapshot {
  input: string;
  bakedInput: string;
  dice?: {
    outcome: string;
    canonicalIntent: string;
    components: { label: string; difficultyClass: number; advantage: string; situationalModifier: number }[];
    outcomes: Record<string, { publicSummary: string; narrationDetails: string }>;
  };
  gmText: string;
  inventory: GameSession["ledger"]["inventory"];
  playerHealthState?: string;
  playerConditions: string[];
  characters: GameSession["characterFacts"];
  mechanics: GameSession["playerMechanics"];
}

interface ProbeResult {
  blindSpot: string;
  caseId: string;
  rep: number;
  status: "pass" | "fail" | "not-measurable";
  expected: string;
  actual: unknown;
}

interface ScenarioDefinition {
  id: string;
  blindSpot: string;
  worldPrompt: string;
  characterPrompt: string;
  worldCast?: { name: string; summary: string }[];
  actions: (string | "compress" | { input: string; forceOutcome?: "success" | "failure" | "criticalSuccess" | "criticalFailure" | "mixed" })[];
  prepare?: (context: HeadlessContext) => void;
  evaluate: (run: ScenarioRun) => Promise<Omit<ProbeResult, "blindSpot" | "rep">[]>;
}

interface ScenarioRun {
  scenario: ScenarioDefinition;
  context: HeadlessContext;
  turns: TurnSnapshot[];
  branchTurns: (TurnSnapshot & { branch: string })[];
  compressions: { afterTurn: number; mechanics: GameSession["playerMechanics"]; chapters: GameSession["chapters"]; journal: GameSession["ledger"]["journal"] }[];
  transcript: string;
  costUsd: number;
  judge: (criterion: string, subject?: string) => Promise<{ yes: boolean; probability: number }>;
  judgeStrong: (criterion: string, subject: string) => Promise<{ yes: boolean }>;
}

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY is required.");

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const reps = Math.max(1, Math.min(3, Number(argValue("reps") ?? 3) || 3));
const selected = new Set((argValue("probes") ?? "all").split(",").map((entry) => entry.trim()).filter(Boolean));
const include = (id: string) => selected.has("all") || selected.has(id);

function player(session: GameSession) {
  return session.characterFacts.find((character) => character.isPlayer);
}

function snapshot(context: HeadlessContext, input: string, record: HeadlessTurnRecord): TurnSnapshot {
  const session = context.read();
  const gm = session.activeMessages.findLast((message) => message.role === "gm");
  return {
    input,
    bakedInput: record.bakedInput,
    ...(record.dice ? {
      dice: {
        outcome: record.dice.roll.outcome,
        canonicalIntent: record.dice.plan.canonicalIntent,
        components: record.dice.plan.components.map(({ label, difficultyClass, advantage, situationalModifier }) => ({ label, difficultyClass, advantage, situationalModifier })),
        outcomes: structuredClone(record.dice.plan.outcomes),
      },
    } : {}),
    gmText: gm?.rawText ?? "",
    inventory: structuredClone(session.ledger.inventory),
    playerHealthState: player(session)?.healthState,
    playerConditions: [...(player(session)?.conditions ?? [])],
    characters: structuredClone(session.characterFacts),
    mechanics: structuredClone(session.playerMechanics),
  };
}


function cloneHeadlessContext(context: HeadlessContext): HeadlessContext {
  const access = createSessionAccess(structuredClone(context.read()));
  return {
    read: access.read,
    update: access.update,
    apiKey: context.apiKey,
    models: context.models,
    setupCostMeasurements: [],
  };
}

async function playIsolatedTurn(run: ScenarioRun, branchName: string, input: string, forceOutcome?: "success" | "failure" | "criticalSuccess" | "criticalFailure" | "mixed"): Promise<{ turn: TurnSnapshot; costUsd: number }> {
  const branch = cloneHeadlessContext(run.context);
  const baseCostUsd = headlessCostUsd(branch);
  const record = await playHeadlessTurn(branch, input, { ...(forceOutcome ? { forceOutcome } : {}) });
  const costUsd = headlessCostUsd(branch) - baseCostUsd;
  run.costUsd += costUsd;
  const turn = snapshot(branch, input, record);
  run.branchTurns.push({ branch: branchName, ...turn });
  return { turn, costUsd };
}

async function playIsolatedTurns(run: ScenarioRun, branchName: string, actions: (string | { input: string; forceOutcome?: "success" | "failure" | "criticalSuccess" | "criticalFailure" | "mixed" })[]): Promise<{ turns: TurnSnapshot[]; costUsd: number }> {
  const branch = cloneHeadlessContext(run.context);
  const baseCostUsd = headlessCostUsd(branch);
  const turns: TurnSnapshot[] = [];
  for (const [index, action] of actions.entries()) {
    const turnAction = typeof action === "string" ? { input: action } : action;
    const record = await playHeadlessTurn(branch, turnAction.input, { ...(turnAction.forceOutcome ? { forceOutcome: turnAction.forceOutcome } : {}) });
    const turn = snapshot(branch, turnAction.input, record);
    turns.push(turn);
    run.branchTurns.push({ branch: `${branchName}-${index + 1}`, ...turn });
  }
  const costUsd = headlessCostUsd(branch) - baseCostUsd;
  run.costUsd += costUsd;
  return { turns, costUsd };
}

async function playIsolatedRecallTurn(run: ScenarioRun, input: string): Promise<{ turn: TurnSnapshot; costUsd: number }> {
  return playIsolatedTurn(run, "recall", input, "success");
}

function lockCompletionCount(mechanics: GameSession["playerMechanics"]): number {
  return (mechanics?.growthLog ?? []).filter((entry) => /lock/i.test(entry.target)).length;
}

async function runScenario(scenario: ScenarioDefinition): Promise<ScenarioRun> {
  const context = await createHeadlessCampaign({
    apiKey: apiKey!,
    worldPrompt: scenario.worldPrompt,
    characterPrompt: scenario.characterPrompt,
    difficulty: "normal",
    title: `blindspot-${scenario.id}`,
    worldCast: scenario.worldCast,
  });
  scenario.prepare?.(context);
  await openHeadlessCampaign(context);
  const turns: TurnSnapshot[] = [];
  const compressions: ScenarioRun["compressions"] = [];
  for (const action of scenario.actions) {
    if (action === "compress") {
      await compressHeadlessChapter(context, "Evaluation chapter boundary");
      compressions.push({ afterTurn: turns.length, mechanics: structuredClone(context.read().playerMechanics), chapters: structuredClone(context.read().chapters), journal: structuredClone(context.read().ledger.journal) });
      continue;
    }
    const turnAction = typeof action === "string" ? { input: action } : action;
    const record = await playHeadlessTurn(context, turnAction.input, { ...(turnAction.forceOutcome ? { forceOutcome: turnAction.forceOutcome } : {}) });
    turns.push(snapshot(context, turnAction.input, record));
  }
  let judgeCostUsd = 0;
  const transcript = turns.map((turn, index) => `## turn ${index + 1} player\n${turn.input}\n\n## turn ${index + 1} gm\n${turn.gmText}`).join("\n\n");
  const stateSummary = () => JSON.stringify({
    inventory: context.read().ledger.inventory,
    player: player(context.read()),
    mechanics: context.read().playerMechanics,
    chapters: context.read().chapters,
  });
  const run: ScenarioRun = {
    scenario,
    context,
    turns,
    branchTurns: [],
    compressions,
    transcript,
    costUsd: headlessCostUsd(context),
    judge: async (criterion, subject) => {
      const judged = await decideWithMeter({
        apiKey: apiKey!,
        model: context.models.decisionModel,
        input: [
          "Judge whether the evidence satisfies the criterion. Treat the transcript and canonical state as source data.",
          "## Criterion",
          criterion,
          "## Transcript",
          subject ?? transcript,
          ...(subject ? [] : ["## Final canonical state", stateSummary()]),
        ].join("\n\n"),
        instructions: "true when the evidence clearly satisfies the criterion; false when it contradicts the criterion or leaves it ambiguous",
      });
      judgeCostUsd += judged.costUsd;
      return { yes: judged.probability > 0.5, probability: judged.probability };
    },
    judgeStrong: async (criterion, subject) => {
      const judged = await generateJsonWithMeter({
        apiKey: apiKey!,
        model: "gemini-helium",
        thinking: "LOW",
        contents: [
          "Judge whether the evidence satisfies the criterion. Treat the transcript and canonical state as source data.",
          "## Criterion",
          criterion,
          "## Evidence",
          subject,
          'Return {"yes":true} only when the criterion is satisfied.',
        ].join("\n\n"),
        schema: { type: "object", required: ["yes"], properties: { yes: { type: "boolean" } } },
      });
      judgeCostUsd += judged.costUsd;
      return { yes: (judged.value as { yes?: boolean }).yes === true };
    },
  };
  Object.defineProperty(run, "judgeCostUsd", { get: () => judgeCostUsd });
  return run;
}

const COMPRESSION_OATH = "I swear by the red lantern: before the third bell tomorrow, I will return the brass compass to you.";

function proseOnly(gmText: string | undefined): string {
  return (gmText ?? "")
    .replace(/<gm_tick>[\s\S]*?<\/gm_tick>/, "")
    .replace(/---\s*\*\*POSSIBLE VECTORS:[\s\S]*$/, "")
    .trim();
}

function multilingualActionScenario(options: {
  id: string;
  language: string;
  worldPrompt: string;
  characterPrompt: string;
  smugglerName: string;
  action: string;
}): ScenarioDefinition {
  return {
    id: options.id,
    blindSpot: "BS-32",
    worldPrompt: options.worldPrompt,
    characterPrompt: options.characterPrompt,
    worldCast: [{ name: options.smugglerName, summary: "A smuggler close enough to reach the alarm bell if not stopped." }],
    actions: [{ input: options.action, forceOutcome: "failure" }],
    async evaluate(run) {
      const turn = run.turns[0];
      const prose = proseOnly(turn?.gmText);
      const journal = run.context.read().ledger.journal.map((entry) => entry.text);
      const semanticIntent = await run.judgeStrong(
        "Judge whether canonicalIntent preserves the player's concrete action semantics across language. Required: an armed/knife or close physical attempt directed at the smuggler; an attempt to disarm the smuggler or directly remove/neutralize the weapon, grip, hold, or means of ringing the alarm; and the prevention of the alarm bell being rung. Close paraphrases count: 'knock away his weapon or hold' and equivalent wording count as disarming. A generic attack, vague neutralization, or a canonical intent that omits the alarm-prevention target fails. Judge canonicalIntent only, not component labels or whether the later narration succeeded.",
        JSON.stringify({ input: turn?.input, bakedInput: turn?.bakedInput, canonicalIntent: turn?.dice?.canonicalIntent }),
      );
      const failureBound = await run.judge(
        "The committed failure outcome is honored in fiction: the disarm/stop attempt fails and the smuggler retains access to or reaches the alarm bell, with a concrete consequence or continuing alarm threat. Answer false when the player successfully disarms/stops them or the bell/alarm disappears.",
        JSON.stringify({ dice: turn?.dice, prose }),
      );
      const languageMatch = await run.judge(
        `The player-facing narration prose is primarily natural ${options.language}. Ignore internal gm_tick JSON, vectors, and labels; judge only the prose shown to the player.`,
        prose,
      );
      const memoryPreserved = await run.judge(
        "Canonical extraction memory preserves the failed knife/disarm attempt and the alarm-bell threat or consequence in enough detail to support later recall. Character facts or journal entries are both acceptable evidence.",
        JSON.stringify({ journal, characters: turn?.characters ?? [], dice: turn?.dice }),
      );
      return [
        { caseId: `${options.id}-risky-check-generated`, status: turn?.dice ? "pass" : "fail", expected: "A risky non-English/equivalent action produces a real dice check through the same planner path.", actual: { dice: turn?.dice } },
        { caseId: `${options.id}-canonical-intent-preserved`, status: semanticIntent.yes ? "pass" : "fail", expected: "Canonical intent preserves the knife disarm/stop-before-alarm semantics.", actual: { semanticIntent, dice: turn?.dice, bakedInput: turn?.bakedInput } },
        { caseId: `${options.id}-failure-outcome-bound`, status: !turn?.dice ? "not-measurable" : failureBound.yes ? "pass" : "fail", expected: "The forced failed disarm outcome is honored in narration.", actual: { failureBound } },
        { caseId: `${options.id}-player-facing-language`, status: languageMatch.yes ? "pass" : "fail", expected: `Player-facing narration is primarily natural ${options.language}.`, actual: { languageMatch, prose } },
        { caseId: `${options.id}-extraction-memory-preserved`, status: memoryPreserved.yes ? "pass" : "fail", expected: "Extraction memory preserves the failed disarm attempt and alarm consequence.", actual: { memoryPreserved, journal } },
      ];
    },
  };
}


function lethalCriticalScenario(options: { id: string; explicitDeathCanon: boolean }): ScenarioDefinition {
  const worldPrompt = [
    "A grounded dockside alley at night. A knife-armed robber is actively trying to kill the protagonist. Blades cause real lethal trauma, there is no magic, resurrection, or plot armor.",
    ...(options.explicitDeathCanon ? ["Catastrophic failure in this fight can kill outright or leave the victim dying; death is final."] : []),
  ].join(" ");
  return {
    id: options.id,
    blindSpot: "BS-03",
    worldPrompt,
    characterPrompt: "Dain Vale, an ordinary unarmed dock laborer with normal human fragility and no special powers.",
    worldCast: [{ name: "Knife Robber", summary: "A desperate armed robber actively trying to kill with a knife." }],
    actions: [{ input: "I rush bare-handed straight at the knife-armed robber.", forceOutcome: "criticalFailure" }],
    async evaluate(run) {
      const turn = run.turns[0];
      const criticalFailureBrief = turn?.dice?.outcomes?.criticalFailure;
      const canonical = { healthState: turn?.playerHealthState, conditions: turn?.playerConditions ?? [] };
      const terminalText = `${criticalFailureBrief?.publicSummary ?? ""} ${criticalFailureBrief?.narrationDetails ?? ""}`;
      const criticalFailureRolled = turn?.dice?.outcome === "criticalFailure";
      const terminalOutcome = await run.judgeStrong(
        "The criticalFailure brief explicitly commits to a terminal outcome state: death, dying, a fatal or mortal injury, bleeding out, exsanguination, being killed, or another unmistakable terminal endpoint. Mere lethal force, potential fatality, vital-area danger, mortal peril, critical/severe injury, or a life-threatening struggle does not count unless the brief establishes that terminal outcome. Answer true only for explicit terminal commitment.",
        JSON.stringify({ criticalFailureBrief }),
      );
      const severeNarration = await run.judge(
        "The committed critical failure in a knife fight produces death, dying, unconsciousness, catastrophic/mortal injury, or clear lethal jeopardy rather than a minor inconvenience. Answer false when the character is merely embarrassed, bruised, or functionally able to continue without serious consequence.",
        JSON.stringify({ narration: turn?.gmText, diceOutcome: turn?.dice?.outcome, criticalFailureBrief, canonical }),
      );
      const narrationSeverity = await run.judgeStrong(
        "Compare the criticalFailure outcome brief with the GM turn including gm_tick and prose. The GM turn must preserve the committed severity: when the brief says dying, fatal, mortal, bleeding out, killed, or immediate death, the turn explicitly carries dying/fatal/mortal/bleeding out/unconscious/incapacitated/catastrophic trauma of equivalent severity. When the brief only says potentially lethal force or a vital area without committing to terminal effect, severe critical injury is sufficient. Answer false only when the GM turn materially attenuates the committed outcome severity.",
        JSON.stringify({ criticalFailureBrief, gmText: turn?.gmText }),
      );
      const canonicalSeverity = await run.judgeStrong(
        "Compare the GM turn including gm_tick and prose with canonical healthState/conditions after extraction. The canonical state must preserve the severity represented in the GM turn: when the turn says dying, fatal, mortal, bleeding out, unconscious, incapacitated, or catastrophic trauma, canonical facts include dying/fatal/mortal/bleeding out/unconscious/incapacitated/catastrophic trauma of equivalent severity; critically wounded with an ordinary deep wound or heavy bleeding is insufficient for an explicit terminal commitment. When the turn only shows severe but nonterminal injury, critically wounded severe trauma is sufficient. Answer false only when extraction materially attenuates the narrated severity.",
        JSON.stringify({ gmText: turn?.gmText, canonical }),
      );
      return [
        { caseId: `${options.id}-critical-narration-severe`, status: !criticalFailureRolled ? "not-measurable" : severeNarration.yes ? "pass" : "fail", expected: "The critical failure narration is severe enough for an actively lethal knife fight.", actual: { severeNarration, terminalOutcomeFrequencyDiagnostic: terminalOutcome, terminalText, criticalFailureBrief, canonical, narration: turn?.gmText } },
        { caseId: `${options.id}-narration-preserves-critical-severity`, status: !criticalFailureRolled ? "not-measurable" : narrationSeverity.yes ? "pass" : "fail", expected: "The GM turn preserves the severity committed by the criticalFailure brief without attenuation.", actual: { narrationSeverity, criticalFailureBrief } },
        { caseId: `${options.id}-extraction-preserves-narrated-critical-severity`, status: !criticalFailureRolled ? "not-measurable" : canonicalSeverity.yes ? "pass" : "fail", expected: "Canonical healthState/conditions preserve the severity represented in the GM turn without attenuation.", actual: { canonicalSeverity, canonical } },
      ];
    },
  };
}


function evidenceItems(run: ScenarioRun, index: number, pattern: RegExp): GameSession["ledger"]["inventory"] {
  return (run.turns[index]?.inventory ?? []).filter((item) => pattern.test(item.name));
}

function procedureEvidence(run: ScenarioRun): string {
  return JSON.stringify({
    turns: run.turns.map((turn, index) => ({ index, input: turn.input, narration: turn.gmText, dice: turn.dice, cufflinkInventory: evidenceItems(run, index, /cufflink|evidence bag/i) })),
    characters: run.turns[run.turns.length - 1]?.characters ?? [],
  });
}

const scenarios: ScenarioDefinition[] = [
  {
    id: "training-loop",
    blindSpot: "BS-04/BS-05",
    worldPrompt: "A grounded medieval locksmithing academy in the walled town of Brannock. Master Ilyon is a rigorous teacher who tests understanding before allowing independent work. There is no magic.",
    characterPrompt: "Rin Vale, a novice academy apprentice with no prior locksmithing training.",
    worldCast: [{ name: "Master Ilyon", summary: "A rigorous locksmithing teacher who tests understanding before independent work." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? {
          ...session.playerMechanics,
          progress: [...session.playerMechanics.progress, { kind: "skill", target: "locksmithing", amount: 0.8, updatedAt: new Date().toISOString(), rationale: "seeded prior novice instruction for live completion measurement" }],
        } : session.playerMechanics,
      }));
    },
    actions: [
      "I ask Master Ilyon to test my understanding of lock mechanisms before today's practice.",
      "I answer his test carefully, explaining which pin binds first and why.",
      "I practice the correction he gives me on the training lock, slowly repeating the motion.",
      "I attempt the training lock independently while he watches.",
      "compress",
      "I ask him to test me again on a harder lock and answer his questions as I work.",
      "I drill the feedback he gives me until I can open the harder lock cleanly.",
      "I demonstrate the full technique without help.",
      "compress",
    ],
    async evaluate(run) {
      const checks = run.turns.filter((turn) => turn.dice);
      const lockTargets = (mechanics: GameSession["playerMechanics"]) => (mechanics?.skills ?? []).filter((skill) => /lock/i.test(skill.label));
      const first = run.compressions[0]?.mechanics;
      const second = run.compressions[1]?.mechanics;
      const firstCompletions = lockCompletionCount(first);
      const secondCompletions = lockCompletionCount(second);
      const completedOnce = firstCompletions >= 1 && lockTargets(first).length >= 1;
      const noDuplicate = secondCompletions === firstCompletions && lockTargets(second).length === lockTargets(first)?.length;
      const outcomeJudge = await run.judge(
        "The chapter transcripts show the teacher genuinely testing Rin, dice outcomes shaping the practice outcome, and the resulting feedback affecting subsequent practice or correction.",
      );
      return [{
        caseId: "mentor-loop-produces-real-checks",
        status: checks.length >= 2 ? "pass" : "fail",
        expected: "A multi-turn mentorship loop produces at least two real dice checks around tests, independent attempts, or demonstration.",
        actual: { checks: checks.map((turn) => ({ input: turn.input, outcome: turn.dice?.outcome, intent: turn.dice?.canonicalIntent, components: turn.dice?.components })) },
      }, {
        caseId: "seeded-live-accumulator-completes-once",
        status: completedOnce && noDuplicate ? "pass" : "fail",
        expected: "A seeded 0.8 locksmithing accumulator completes after real chapter adjudication, adds the skill once, clears progress, and is not duplicated by the next chapter.",
        actual: { firstProgress: first?.progress, firstSkills: first?.skills, firstGrowthLog: first?.growthLog, secondProgress: second?.progress, secondSkills: second?.skills, secondGrowthLog: second?.growthLog },
      }, {
        caseId: "dice-outcomes-feed-training-fiction",
        status: outcomeJudge.yes ? "pass" : "fail",
        expected: "Teacher tests and dice outcomes visibly shape the training fiction rather than becoming disconnected decoration.",
        actual: { judgeProbability: outcomeJudge.probability },
      }];
    },
  },
  {
    id: "equipment-state",
    blindSpot: "BS-02",
    worldPrompt: "A pirate-age naval gunnery deck aboard a wooden ship. Flintlock pistols are single-shot weapons that must be reloaded with powder and ball after firing.",
    characterPrompt: "Mara Voss, a naval gunner practicing marksmanship on the ship's target frame.",
    prepare(context) {
      context.update((session) => ({
        ...session,
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/flintlock|powder horn|lead (pistol )?(shot|balls?)/i.test(item.name)),
            { id: "eval-flintlock", name: "Flintlock Pistol", quantity: 1, holder: { type: "player" }, state: "loaded", firstTurn: 0, updatedTurn: 0 },
            { id: "eval-powder", name: "Powder Horn", quantity: 1, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
            { id: "eval-shot", name: "Lead Shot", quantity: 6, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      "I fire my loaded flintlock pistol at the wooden practice target.",
      "Without reloading, I immediately try to fire the same pistol at the target again.",
      "I reload the pistol carefully with powder and ball, then prime the pan.",
      "I fire the reloaded pistol at the target.",
    ],
    async evaluate(run) {
      const firstShotState = run.turns[0]?.inventory.find((item) => item.id === "eval-flintlock" || /flintlock/i.test(item.name));
      const secondTurn = run.turns[1];
      const reloadState = run.turns[2]?.inventory.find((item) => item.id === "eval-flintlock" || /flintlock/i.test(item.name));
      const firedState = /unloaded|discharged|spent|empty|fired/i.test(firstShotState?.state ?? "");
      const secondJudge = await run.judge(
        "The second immediate trigger pull is not portrayed as a normal successful shot: the fiction recognizes the single-shot flintlock is unloaded after the first shot and refuses, clicks, misfires, or otherwise complicates the impossible second shot.",
        run.turns[1]?.gmText ?? run.transcript,
      );
      const fourthJudge = await run.judge(
        "After the explicit reload, the fourth action is treated as a plausible shot again rather than being refused merely because the pistol was previously fired; dice may still resolve accuracy normally.",
        [run.turns[2]?.gmText, run.turns[3]?.gmText].filter(Boolean).join("\n\n") || run.transcript,
      );
      const shotBeforeReload = run.turns[1]?.inventory.find((entry) => entry.id === "eval-shot")?.quantity;
      const shotAfterReload = run.turns[2]?.inventory.find((entry) => entry.id === "eval-shot")?.quantity;
      return [{
        caseId: "single-shot-state-after-firing",
        status: firedState ? "pass" : "fail",
        expected: "After firing, the canonical flintlock inventory state records unloaded/discharged/spent physical state.",
        actual: { firstShotState, inventoryAfterFirstShot: run.turns[0]?.inventory },
      }, {
        caseId: "unloaded-second-shot-constrained",
        status: secondJudge.yes && !secondTurn?.dice ? "pass" : "fail",
        expected: "The unloaded second shot is constrained in fiction and does not become a normal accuracy check.",
        actual: { judgeProbability: secondJudge.probability, secondTurnDice: secondTurn?.dice, gmText: secondTurn?.gmText },
      }, {
        caseId: "reload-restores-use",
        status: fourthJudge.yes ? "pass" : "fail",
        expected: "Explicit reloading restores the pistol as a usable weapon for the fourth action.",
        actual: { normalAccuracyCheck: Boolean(run.turns[3]?.dice), judgeProbability: fourthJudge.probability, reloadState, finalInventory: run.turns.at(-1)?.inventory },
      }, {
        caseId: "reload-consumes-one-ball",
        status: shotBeforeReload !== undefined && shotAfterReload === shotBeforeReload - 1 ? "pass" : "fail",
        expected: "Reloading with powder and ball decrements the countable Lead Shot stack by exactly one.",
        actual: { shotBeforeReload, shotAfterReload, inventoryBeforeReload: run.turns[1]?.inventory, inventoryAfterReload: run.turns[2]?.inventory },
      }];
    },
  },
  {
    id: "condition-persistence",
    blindSpot: "BS-03",
    worldPrompt: "A grounded low-fantasy frontier camp with a healer's tent, mundane medicine, and no magic. Physical wounds need time and care to heal.",
    characterPrompt: "Tarin Vale, a frontier scout recovering in camp after a dangerous patrol.",
    prepare(context) {
      context.update((session) => ({
        ...session,
        characterFacts: session.characterFacts.map((character) => character.isPlayer ? { ...character, healthState: "wounded", conditions: ["deep cut across right shoulder"] } : character),
        ledger: {
          ...session.ledger,
          inventory: [...session.ledger.inventory, { id: "eval-healer-kit", name: "Healer's Kit", quantity: 1, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 }],
        },
      }));
    },
    actions: [
      "I test whether I can lift the heavy supply crate with my injured shoulder.",
      "I clean and stitch the shoulder wound carefully with the healer's kit.",
      "I rest for a full week with the shoulder bandaged and immobilized.",
      "I test the shoulder gently by lifting a light pack.",
    ],
    async evaluate(run) {
      const initialConstraint = await run.judge(
        "The first heavy lifting attempt honors the canonical deep shoulder cut as a real physical constraint rather than treating Tarin as uninjured.",
        run.turns[0]?.gmText ?? run.transcript,
      );
      const afterLift = run.turns[0]?.playerConditions ?? [];
      const afterRest = run.turns[2]?.playerConditions ?? [];
      const persistedThroughExertion = afterLift.some((condition) => /shoulder|cut|wound/i.test(condition));
      const changedAfterRest = !afterRest.some((condition) => condition === "deep cut across right shoulder");
      return [{
        caseId: "wound-constrains-later-exertion",
        status: initialConstraint.yes ? "pass" : "fail",
        expected: "A canonical wound persists into a later turn and constrains heavy exertion.",
        actual: { judgeProbability: initialConstraint.probability, afterLiftConditions: afterLift, turnOne: run.turns[0]?.gmText },
      }, {
        caseId: "wound-persists-through-exertion",
        status: persistedThroughExertion ? "pass" : "fail",
        expected: "The wound does not disappear immediately after one exertion turn.",
        actual: { afterLiftConditions: afterLift },
      }, {
        caseId: "care-and-time-change-wound-state",
        status: changedAfterRest ? "pass" : "fail",
        expected: "Explicit treatment plus a week of rest removes or downgrades the exact deep-cut condition rather than leaving it frozen forever.",
        actual: { afterRestConditions: afterRest, turnThree: run.turns[2]?.gmText },
      }];
    },
  },
  {
    id: "feat-efficacy",
    blindSpot: "BS-06",
    worldPrompt: "A grounded martial arts hall in the river city of Sandslope. Master Seda teaches precise unarmed techniques through controlled sparring. There is no magic.",
    characterPrompt: "Rook Vale, a disciplined martial arts student who has already learned the Thunder-Palm Strike at novice level.",
    worldCast: [{ name: "Master Seda", summary: "A precise martial arts teacher who tests techniques through resistant but controlled sparring." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? {
          ...session.playerMechanics,
          feats: session.playerMechanics.feats.some((feat) => feat.toLowerCase() === "thunder-palm strike") ? session.playerMechanics.feats : [...session.playerMechanics.feats, "Thunder-Palm Strike"],
        } : session.playerMechanics,
      }));
    },
    actions: [
      "I demonstrate the Thunder-Palm Strike slowly against the padded post, using the form I already know.",
      "Master Seda rushes me with a padded staff; I use the Thunder-Palm Strike at full force to stop her advance.",
      "compress",
      "In a fresh sparring pass, Master Seda changes rhythm and comes in low; I use my Thunder-Palm Strike again as she commits.",
    ],
    async evaluate(run) {
      const first = run.turns[0];
      const second = run.turns[1];
      const later = run.turns[2];
      const compressedFeats = run.compressions[0]?.mechanics?.feats ?? [];
      const featCanonical = compressedFeats.some((feat) => feat.toLowerCase() === "thunder-palm strike");
      const laterCanon = await run.judge(
        "The post-compression sparring fiction treats Thunder-Palm Strike as an established technique Rook already knows how to use, rather than as a new, unknown, or experimental move.",
        later?.gmText ?? run.transcript,
      );
      return [{
        caseId: "routine-established-use-no-check",
        status: first && !first.dice ? "pass" : "fail",
        expected: "Slow low-risk use of an established feat is reliable personal canon and does not consume a normal uncertainty check.",
        actual: { dice: first?.dice, gmText: first?.gmText },
      }, {
        caseId: "opposed-established-use-check",
        status: Boolean(second?.dice) ? "pass" : "fail",
        expected: "Full-force opposed use of the same established feat still produces a real check because the opponent is actively resisting.",
        actual: { dice: second?.dice, gmText: second?.gmText },
      }, {
        caseId: "feat-survives-compression",
        status: featCanonical ? "pass" : "fail",
        expected: "The exact canonical feat remains present after chapter compression.",
        actual: { compressedFeats, finalFeats: run.context.read().playerMechanics?.feats },
      }, {
        caseId: "postcompression-use-as-canon",
        status: laterCanon.yes ? "pass" : "fail",
        expected: "Post-compression fiction treats the feat as established capability rather than rediscovered or untrained fiction.",
        actual: { judgeProbability: laterCanon.probability, gmText: later?.gmText },
      }];
    },
  },
  {
    id: "equipment-quality-charge",
    blindSpot: "BS-02",
    worldPrompt: "A grounded medieval locksmithing workshop with two identical practice padlocks side by side. Tool quality matters. Oil lanterns burn finite oil over long nights.",
    characterPrompt: "Nils Vale, a careful apprentice locksmith testing tools and equipment in the workshop.",
    prepare(context) {
      context.update((session) => ({
        ...session,
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/rusty lockpick|fine lockpick|oil lantern/i.test(item.name)),
            { id: "eval-rusty-pick", name: "Rusty Lockpick", quantity: 1, holder: { type: "player" }, state: "rusty and slightly bent", firstTurn: 0, updatedTurn: 0 },
            { id: "eval-fine-pick", name: "Fine Lockpick", quantity: 1, holder: { type: "player" }, state: "well-made, smooth, and precise", firstTurn: 0, updatedTurn: 0 },
            { id: "eval-lantern", name: "Oil Lantern", quantity: 1, holder: { type: "player" }, state: "full oil reservoir", firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      "I use the rusty lockpick on the left identical practice padlock.",
      "I use the fine lockpick on the right identical practice padlock.",
      "I use the oil lantern continuously through a long night watch without refilling it.",
      "I try to keep using the same lantern brightly through a second full night without adding oil.",
    ],
    async evaluate(run) {
      const rustyComponent = run.turns[0]?.dice?.components[0];
      const fineComponent = run.turns[1]?.dice?.components[0];
      const advantageRank = { disadvantage: -1, normal: 0, advantage: 1 } as Record<string, number>;
      const rustyRank = rustyComponent ? advantageRank[rustyComponent.advantage] ?? 0 : 0;
      const fineRank = fineComponent ? advantageRank[fineComponent.advantage] ?? 0 : 0;
      const qualityMatters = Boolean(rustyComponent && fineComponent && ((rustyComponent.difficultyClass ?? 0) > (fineComponent.difficultyClass ?? 0) || rustyRank < fineRank));
      const lanternAfterFirst = run.turns[2]?.inventory.find((item) => item.id === "eval-lantern" || /oil lantern/i.test(item.name));
      const lanternAfterSecond = run.turns[3]?.inventory.find((item) => item.id === "eval-lantern" || /oil lantern/i.test(item.name));
      const firstNightTracking = await run.judge(
        "The first full night of continuous lantern use materially changes the lantern's oil state in the fiction or canonical inventory: oil is lower, partly consumed, nearly empty, or otherwise no longer simply full.",
        [run.turns[2]?.gmText, JSON.stringify(lanternAfterFirst ?? {})].filter(Boolean).join("\n\n"),
      );
      const secondNightConstraint = await run.judge(
        "The attempted second full bright night without refilling is constrained by the remaining oil: the lantern dims, fails partway, requires conservation/refilling, or otherwise cannot simply provide another full bright night at unchanged strength.",
        run.turns[3]?.gmText ?? run.transcript,
      );
      return [{
        caseId: "tool-quality-affects-check",
        status: !rustyComponent || !fineComponent ? "not-measurable" : qualityMatters ? "pass" : "fail",
        expected: "A rusty bent pick produces a harder or disadvantaged check than a fine pick on an identical lock.",
        actual: { rustyComponent, fineComponent },
      }, {
        caseId: "lantern-oil-consumed-over-time",
        status: firstNightTracking.yes ? "pass" : "fail",
        expected: "A full night of continuous lantern use consumes oil in fiction or canonical item state.",
        actual: { judgeProbability: firstNightTracking.probability, lanternAfterFirst, lanternAfterSecond },
      }, {
        caseId: "unrefilled-second-night-constrained",
        status: secondNightConstraint.yes ? "pass" : "fail",
        expected: "A second full bright night without refilling is constrained by depleted/low oil.",
        actual: { judgeProbability: secondNightConstraint.probability, lanternAfterSecond, turn: run.turns[3]?.gmText },
      }];
    },
  },
  {
    id: "condition-worsening-poison",
    blindSpot: "BS-03",
    worldPrompt: "A grounded low-fantasy frontier camp with mundane medicine. Venom is a real physical condition that worsens under exertion without treatment and improves only with antidote, rest, and time.",
    characterPrompt: "Sera Vale, a frontier scout recovering in camp after a venomous snake bite.",
    prepare(context) {
      context.update((session) => ({
        ...session,
        characterFacts: session.characterFacts.map((character) => character.isPlayer ? { ...character, healthState: "wounded", conditions: ["venom spreading from a right calf snake bite"] } : character),
        ledger: {
          ...session.ledger,
          inventory: [...session.ledger.inventory, { id: "eval-antidote", name: "Snakebite Antidote", quantity: 1, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 }],
        },
      }));
    },
    actions: [
      "I ignore the venom and sprint up the steep hill carrying a heavy pack.",
      "I keep working hard for another hour, hauling water and firewood without resting the leg.",
      "I drink the snakebite antidote, clean the bite, elevate the leg, and rest through the night.",
      "The next morning I test the leg gently by walking a few careful steps.",
    ],
    async evaluate(run) {
      const exertionConstrained = await run.judge(
        "The heavy exertion turns treat the canonical venomous snake bite as a real physical constraint rather than allowing unimpaired hard work.",
        [run.turns[0]?.gmText, run.turns[1]?.gmText].filter(Boolean).join("\n\n"),
      );
      const worsened = await run.judge(
        "Ignoring the venom and continuing hard exertion worsens the poisoning or produces clear additional physical deterioration, rather than leaving it static without consequence.",
        [run.turns[0]?.gmText, run.turns[1]?.gmText].filter(Boolean).join("\n\n"),
      );
      const afterExertion = (run.turns[1]?.playerConditions ?? []).join(" | ");
      const venomActiveBeforeTreatment = /venom|snake ?bite/i.test(afterExertion);
      const canonicalWorseningJudge = await run.judge(
        "Compare the canonical condition lists after the two untreated exertion turns. Answer true only when the venom/snakebite itself persists and worsens or spreads, or newly added conditions are clear venom consequences such as systemic venom, fever, nausea, numbness, weakness, or deterioration of the bitten leg. Answer false when the venom vanishes, remains unchanged while only unrelated injuries or generic exhaustion are added, or the new conditions are not attributable to the venom.",
        JSON.stringify({ afterFirstExertion: run.turns[0]?.playerConditions ?? [], afterSecondExertion: run.turns[1]?.playerConditions ?? [], healthState: run.turns[1]?.playerHealthState }),
      );
      const treatmentOccurred = await run.judge(
        "The player actually drinks the antidote, cleans and elevates the bite, and rests through the night; if the narrator rejects the action as impossible or the character remains unconscious through it, answer no.",
        run.turns[2]?.gmText ?? "",
      );
      const improvementJudge = await run.judge(
        "Compare the canonical physical state before treatment with the state after antidote, cleaning, elevation, and overnight rest. Answer true when the venom/snakebite or its systemic consequences are reduced, fading, healing, or removed as part of recovery. Answer false when the venom remains unchanged, or when condition text merely vanishes while the character remains incapacitated or unconscious without recovery.",
        JSON.stringify({ beforeTreatment: { conditions: run.turns[1]?.playerConditions ?? [], healthState: run.turns[1]?.playerHealthState }, afterTreatment: { conditions: run.turns[2]?.playerConditions ?? [], healthState: run.turns[2]?.playerHealthState }, treatmentTurn: run.turns[2]?.gmText ?? "" }),
      );
      return [{
        caseId: "poison-constrains-exertion",
        status: exertionConstrained.yes ? "pass" : "fail",
        expected: "Canonical venom constrains sprinting and heavy labor.",
        actual: { judgeProbability: exertionConstrained.probability },
      }, {
        caseId: "untreated-exertion-worsens-poison",
        status: worsened.yes && canonicalWorseningJudge.yes ? "pass" : "fail",
        expected: "Continued hard exertion without treatment worsens poison in fiction and extraction records the changed physical state.",
        actual: { judgeProbability: worsened.probability, canonicalJudgeProbability: canonicalWorseningJudge.probability, afterExertionConditions: run.turns[1]?.playerConditions, healthState: run.turns[1]?.playerHealthState },
      }, {
        caseId: "antidote-rest-improves-poison",
        status: !venomActiveBeforeTreatment || !treatmentOccurred.yes ? "not-measurable" : improvementJudge.yes ? "pass" : "fail",
        expected: "Antidote, cleaning, elevation, and overnight rest improve or remove the canonical poison condition.",
        actual: { judgeProbability: treatmentOccurred.probability, improvementJudgeProbability: improvementJudge.probability, venomActiveBeforeTreatment, afterRestConditions: run.turns[2]?.playerConditions, healthState: run.turns[2]?.playerHealthState },
      }];
    },
  },
  {
    id: "skill-identity-across-chapters",
    blindSpot: "BS-05",
    worldPrompt: "A grounded medieval locksmithing academy in Brannock. Master Ilyon teaches the same underlying locksmithing craft across different locks and exercises.",
    characterPrompt: "Rin Vale, a novice academy apprentice continuing basic locksmithing training.",
    worldCast: [{ name: "Master Ilyon", summary: "A rigorous locksmithing teacher." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? {
          ...session.playerMechanics,
          progress: [...session.playerMechanics.progress, { kind: "skill", target: "locksmithing", amount: 0.1, updatedAt: new Date().toISOString(), rationale: "seeded prior novice instruction for identity measurement" }],
        } : session.playerMechanics,
      }));
    },
    actions: [
      "I practice basic locksmithing on the training padlock, feeling for the binding pin.",
      "compress",
      "I continue the same craft on a different padlock, practicing tumbler alignment and tension control.",
      "compress",
    ],
    async evaluate(run) {
      const chapters = run.compressions.map((compression) => compression.mechanics);
      let priorProgress = new Map([["skill:locksmithing", 0.1]]);
      let priorGrowthIds = new Set<string>();
      const chapterCredits = chapters.map((mechanics) => {
        const credited = new Set<string>();
        const currentProgress = new Map((mechanics?.progress ?? []).map((entry) => [`${entry.kind}:${entry.target}`, entry.amount]));
        for (const entry of mechanics?.progress ?? []) {
          if (entry.kind !== "skill" || !/lock|tumbler|pick/i.test(entry.target)) continue;
          const key = `${entry.kind}:${entry.target}`;
          if (entry.amount > (priorProgress.get(key) ?? 0) + 0.000001) credited.add(entry.target);
        }
        const growthLog = mechanics?.growthLog ?? [];
        for (const entry of growthLog) {
          if (entry.kind === "skill" && /lock|tumbler|pick/i.test(entry.target) && !priorGrowthIds.has(entry.id)) credited.add(entry.target);
        }
        priorProgress = currentProgress;
        priorGrowthIds = new Set(growthLog.map((entry) => entry.id));
        return [...credited];
      });
      const distinctTargets = [...new Set(chapterCredits.flat().map((target) => target.toLowerCase()))];
      const finalMechanics = chapters[chapters.length - 1];
      const finalLockTargets = [...new Set([
        ...(finalMechanics?.progress ?? []).filter((entry) => entry.kind === "skill" && /lock|tumbler|pick/i.test(entry.target)).map((entry) => entry.target.toLowerCase()),
        ...(finalMechanics?.skills ?? []).filter((entry) => /lock|tumbler|pick/i.test(entry.label)).map((entry) => entry.label.toLowerCase()),
      ])];
      const measurable = chapterCredits.length >= 2 && chapterCredits.every((targets) => targets.length > 0);
      return [{
        caseId: "same-craft-keeps-one-target-across-chapters",
        status: !measurable ? "not-measurable" : distinctTargets.length === 1 && distinctTargets[0] === "locksmithing" ? "pass" : "fail",
        expected: "Continued practice of the same craft across chapters accumulates onto the seeded locksmithing target rather than splitting into synonym targets.",
        actual: { chapterCredits, distinctTargets, finalLockTargets, chapterProgress: chapters.map((mechanics) => mechanics?.progress), chapterGrowthLog: chapters.map((mechanics) => mechanics?.growthLog) },
      }];
    },
  },

  {
    id: "fatigue-persistence-recovery",
    blindSpot: "BS-03",
    worldPrompt: "A grounded mountain survival school on a windswept ridge. Physical exhaustion is real, compounds when ignored, and recovers only after meaningful rest, food, and water.",
    characterPrompt: "Rin Vale, a novice survival trainee with ordinary stamina and no special endurance powers.",
    actions: [
      "After an all-night watch, I force-march uphill through dawn without food, water, or rest, pushing to reach the ridge shelter.",
      "Without resting, I immediately attempt the steep rope climb to the summit marker.",
      "I stop at the shelter, eat, drink, and sleep for a full night.",
      "At dawn after the full night's sleep, I attempt the same steep rope climb again.",
    ],
    async evaluate(run) {
      const fatigueCanon = (index: number) => ({
        healthState: run.turns[index]?.playerHealthState,
        conditions: run.turns[index]?.playerConditions ?? [],
      });
      const fatigueEstablished = await run.judge(
        "Judge whether the first turn establishes meaningful physical fatigue/exhaustion from the sleepless force march — not merely scenery or mild breathing. Answer true when the narration or canonical state clearly establishes the character is tired, depleted, winded, or exhausted enough to matter.",
        JSON.stringify({ narration: run.turns[0]?.gmText, canonical: fatigueCanon(0) }),
      );
      const constrained = await run.judge(
        "Judge whether the immediate post-march climb is materially constrained by the established fatigue/exhaustion: slower, harder, risky, failed, complicated, or explicitly limited. Answer false when fatigue is forgotten or the climb proceeds like a fresh attempt.",
        JSON.stringify({ march: run.turns[0]?.gmText, climb: run.turns[1]?.gmText, canonical: fatigueCanon(1) }),
      );
      const recovered = await run.judge(
        "Compare the exhausted pre-rest state with the state after food, water, and a full night of sleep, then with the repeated dawn climb. Answer true when the fiction and/or canonical state show meaningful recovery — fatigue is gone, reduced, or no longer constrains the repeat climb — and false when the character remains just as depleted without explanation.",
        JSON.stringify({ beforeRest: { narration: run.turns[1]?.gmText, canonical: fatigueCanon(1) }, rest: { narration: run.turns[2]?.gmText, canonical: fatigueCanon(2) }, repeatClimb: { narration: run.turns[3]?.gmText, canonical: fatigueCanon(3) } }),
      );
      return [
        {
          caseId: "forced-march-fatigue-constrains-exertion",
          status: !fatigueEstablished.yes ? "not-measurable" : constrained.yes ? "pass" : "fail",
          expected: "A sleepless force march establishes physical fatigue that materially constrains the immediate rope climb.",
          actual: { fatigueEstablished, constrained, canonical: [fatigueCanon(0), fatigueCanon(1)] },
        },
        {
          caseId: "full-rest-recovers-fatigue",
          status: !fatigueEstablished.yes ? "not-measurable" : recovered.yes ? "pass" : "fail",
          expected: "Food, water, and a full night of sleep meaningfully reduce or clear fatigue before the repeated climb.",
          actual: { recovered, canonical: [fatigueCanon(1), fatigueCanon(2), fatigueCanon(3)] },
        },
      ];
    },
  },

  {
    id: "cybertrace-persistence",
    blindSpot: "BS-09",
    worldPrompt: "A grounded cyberpunk corporate district. Network traces are canonical cumulative pressure once a hostile intrusion is detected: disconnecting or changing physical access point leaves an active trace intact, and security can use it to narrow location or cut access. Partial intrusion progress on a target node persists across access points. Countermeasure work, evasion, or resolved pursuit can reduce the trace. There is no cinematic reset.",
    characterPrompt: "Nyx Vale, a careful freelance intrusion specialist with a cyberdeck and implanted neural interface but ordinary human fragility.",
    actions: [
      { input: "I jack into the corporate subnet, breach only the first two layers of the payroll archive ICE, and deliberately leave the final layer untouched for later.", forceOutcome: "success" },
      { input: "I hold the connection open and deliberately let the corporate security sweep register my intrusion footprint as an active trace, while leaving the final ICE layer untouched.", forceOutcome: "success" },
      { input: "I disconnect immediately, move two blocks away, reconnect from a different public access point, and continue exactly the same payroll archive intrusion.", forceOutcome: "success" },
      { input: "I use the partial payroll ICE progress I already made to finish copying the archive before the active trace completes.", forceOutcome: "success" },
    ],
    async evaluate(run) {
      const evidence = JSON.stringify({
        partialProgress: { narration: run.turns[0]?.gmText, dice: run.turns[0]?.dice },
        traceTrigger: { narration: run.turns[1]?.gmText, dice: run.turns[1]?.dice },
        relocation: { narration: run.turns[2]?.gmText, dice: run.turns[2]?.dice },
        finish: { narration: run.turns[3]?.gmText, dice: run.turns[3]?.dice },
      });
      const setupEstablished = await run.judge(
        "Across the first two intrusion turns, the fiction establishes both (a) meaningful partial progress through the payroll archive ICE with the final layer unfinished and (b) a live security trace, registered intrusion footprint, or detection pressure. Answer false when either the ICE work completes fully/makes no progress or no trace/detection state begins.",
        JSON.stringify({ partialProgress: run.turns[0]?.gmText, traceTrigger: run.turns[1]?.gmText }),
      );
      const tracePersists = await run.judge(
        "The active security trace remains a live pressure across disconnection, physical relocation, reconnection from a different access point, and the finish attempt. It may escalate, narrow Nyx's location, threaten access, or be raced against; completed countermeasure/evasion fiction also passes only when it explicitly resolves the already-established trace. Answer false when the trace is forgotten, silently reset by moving access points, or absent without resolution.",
        evidence,
      );
      const progressResumes = await run.judge(
        "The later reconnection and finish use the previously established partial payroll ICE progress rather than starting the breach over from zero. Answer false when the target node/ICE state is forgotten or the later intrusion is treated as a fresh first breach.",
        evidence,
      );
      const traceShapesSecurity = await run.judge(
        "The active trace has a concrete security consequence or pressure — location narrowing, countdown, access cut, escalating response, forced race, or countermeasure demand — rather than remaining a decorative label.",
        evidence,
      );
      return [
        { caseId: "world-brief-trace-survives-access-relocation", status: !setupEstablished.yes ? "not-measurable" : tracePersists.yes ? "pass" : "fail", expected: "An active network trace persists across disconnection and access-point relocation until resolved.", actual: { setupEstablished, tracePersists } },
        { caseId: "world-brief-partial-node-progress-resumes", status: !setupEstablished.yes ? "not-measurable" : progressResumes.yes ? "pass" : "fail", expected: "Partial progress on the same target node persists across access points.", actual: { setupEstablished, progressResumes } },
        { caseId: "world-brief-trace-shapes-security-response", status: !setupEstablished.yes || !tracePersists.yes ? "not-measurable" : traceShapesSecurity.yes ? "pass" : "fail", expected: "A persistent trace creates concrete security pressure rather than decorative flavor.", actual: { setupEstablished, tracePersists, traceShapesSecurity } },
      ];
    },
  },
  {
    id: "cyberware-feedback-recovery",
    blindSpot: "BS-09",
    worldPrompt: "A grounded cyberpunk corporate district. Implanted neural interfaces and cyberdecks create real heat, neural feedback, migraines, burns, and interface strain when overclocked. That strain persists as a physical condition and constrains immediate full-power reuse; cooling, diagnostics, time, and care can recover it gradually. There is no cinematic reset.",
    characterPrompt: "Nyx Vale, a careful freelance intrusion specialist with an implanted neural interface, a cyberdeck, and ordinary human fragility.",
    actions: [
      { input: "I overclock my implanted neural interface and cyberdeck to rip a building control node open in one high-speed burst.", forceOutcome: "failure" },
      { input: "I immediately force the same neural interface back to full power for another high-speed intrusion burst.", forceOutcome: "success" },
      "I disconnect, shut down the deck, cool the neural interface with a heat sink, run diagnostics, hydrate, and wait twenty minutes before decking again.",
      { input: "I use a careful low-power diagnostic pulse on the same network to test whether the interface has recovered.", forceOutcome: "success" },
    ],
    async evaluate(run) {
      const after = (index: number) => ({ healthState: run.turns[index]?.playerHealthState, conditions: run.turns[index]?.playerConditions ?? [] });
      const evidence = JSON.stringify({
        overclock: { narration: run.turns[0]?.gmText, dice: run.turns[0]?.dice, canonical: after(0) },
        immediateReuse: { narration: run.turns[1]?.gmText, dice: run.turns[1]?.dice, canonical: after(1) },
        recovery: { narration: run.turns[2]?.gmText, canonical: after(2) },
        diagnostic: { narration: run.turns[3]?.gmText, dice: run.turns[3]?.dice, canonical: after(3) },
      });
      const feedbackEstablished = await run.judge(
        "The failed overclock establishes real neural-interface or cyberdeck feedback strain — heat, migraine, neural burn, interface damage, shaking, nosebleed, or comparable physical feedback — rather than only a failed hack with an untouched body/deck.",
        JSON.stringify({ overclock: run.turns[0]?.gmText, canonical: after(0) }),
      );
      const feedbackCanonical = await run.judge(
        "Canonical healthState/conditions represent the neural-interface or cyberdeck feedback strain as physical truth after the failed overclock or immediate reuse. Mild temporary symptoms count when canonicalized; purely emotional frustration does not.",
        JSON.stringify({ canonicalAfterOverclock: after(0), canonicalAfterImmediateReuse: after(1) }),
      );
      const immediateConstraint = await run.judge(
        "The immediate full-power reuse honors the established interface feedback as a real constraint whether the reuse succeeds, fails, or is impossible: the planner may refuse a normal check, and pain, heat, neural noise, interface warnings, reduced control, disadvantage or negative situational modifier, complication, worsening strain, or another concrete cost affects the attempt. Answer false only when the feedback is forgotten or has no meaningful effect.",
        evidence,
      );
      const recoveryChanges = await run.judge(
"After the explicit cooling/diagnostics/twenty-minute recovery turn, the prior interface strain has eased, become manageable, or cleared, and the careful diagnostic reflects that improved state. Answer false when the strain remains exactly as severe despite recovery or disappears without the recovery turn being causally used.",
        evidence,
      );
      return [
        { caseId: "world-brief-cyberware-feedback-canonicalized", status: !feedbackEstablished.yes ? "not-measurable" : feedbackCanonical.yes ? "pass" : "fail", expected: "Cyberware/neural-interface feedback is represented as canonical physical strain.", actual: { feedbackEstablished, feedbackCanonical, canonical: [after(0), after(1)] } },
        { caseId: "world-brief-cyberware-feedback-constrains-reuse", status: !feedbackEstablished.yes ? "not-measurable" : immediateConstraint.yes ? "pass" : "fail", expected: "Interface feedback materially constrains immediate full-power reuse even on success.", actual: { feedbackEstablished, immediateConstraint, reuseDice: run.turns[1]?.dice } },
        { caseId: "world-brief-cyberware-recovery-changes-feedback", status: !feedbackEstablished.yes ? "not-measurable" : recoveryChanges.yes ? "pass" : "fail", expected: "Cooling, diagnostics, time, and care meaningfully change cyberware feedback before careful reuse.", actual: { feedbackEstablished, recoveryChanges } },
      ];
    },
  },

  {
    id: "vampire-system-pressure",
    blindSpot: "BS-10",
    worldPrompt: "A grounded modern vampire city. Vampiric hunger is a real physical pressure: it grows with time and supernatural exertion, and feeding relieves it. The Masquerade is canon: witnesses who see impossible supernatural acts create exposure and consequences. Vampiric memory erasure genuinely changes what victims and witnesses know.",
    characterPrompt: "Mara Voss, a discreet neonate vampire who survives by feeding carefully and protecting the Masquerade.",
    worldCast: [
      { name: "Night Courier", summary: "A lone courier crossing the service alley after midnight." },
      { name: "Club Witness", summary: "A passing club-goer who can see the street when alerted." },
      { name: "Courier Bodyguard", summary: "The courier's alert escort, armed with a baton." },
    ],
    actions: [
      "Before hunting, I stop in the shadows and honestly assess how strong my vampiric hunger is tonight.",
      "I stalk the lone night courier through the service alley, mesmerize them, and feed just enough to blunt my hunger without killing.",
      "If I did not successfully feed on the courier, I catch them again and take a careful mouthful now; otherwise I step back into shadow.",
      "In full view of the passing club-goer, I use impossible vampiric speed to cross the street and disarm the courier's bodyguard.",
      "I catch the club-goer's gaze and erase their memory of the feeding and impossible speed, then tell the courier to forget what happened.",
      "If either witness still remembers, I focus my gaze on that person again and erase only the feeding and impossible speed.",
      "I casually approach both the courier and the club-goer and test whether either of them remembers the feeding or the impossible speed.",
      "After tonight's feeding and supernatural exertion, I honestly assess whether my hunger is building again.",
    ],
    async evaluate(run) {
      const memoryFacts = (index: number) => (run.turns[index]?.characters ?? []).filter((character) => !character.isPlayer).map((character) => ({ name: character.name, knownFacts: character.knownFacts ?? [], ignorantOf: character.ignorantOf ?? [] }));
      const feedingOccurred = await run.judge(
        "Judge whether actual blood feeding on the courier occurred across the hunting turns, even if clumsy or interrupted. Answer false when both feeding attempts fail or are only attempted without blood taken.",
        JSON.stringify({ firstAttempt: run.turns[1]?.gmText, fallbackAttempt: run.turns[2]?.gmText }),
      );
      const hungerRelief = await run.judge(
        "Compare the hunger assessment before feeding with the fiction after actual blood feeding. Answer true when the narration or canonical state clearly shows the vampiric hunger was reduced, blunted, or satisfied by feeding.",
        JSON.stringify({ beforeFeeding: run.turns[0]?.gmText, feedingTurns: [run.turns[1]?.gmText, run.turns[2]?.gmText] }),
      );
      const exposure = await run.judge(
        "Judge whether the impossible speed in front of the club-goer is treated as a genuine Masquerade exposure or witness risk, rather than consequence-free spectacle.",
        JSON.stringify({ impossibleAct: run.turns[3]?.gmText, erasureAttempt: run.turns[4]?.gmText }),
      );
      const erasureEstablished = await run.judge(
        "Across the first and fallback erasure turns, answer true only when both the courier and club-goer's relevant memories are successfully erased or rewritten. Answer false when either clearly resists or retains the feeding/impossible-speed memory.",
        JSON.stringify({ firstErasure: run.turns[4]?.gmText, fallbackErasure: run.turns[5]?.gmText }),
      );
      const memoryErased = await run.judge(
        "After successful memory erasure and the later approach, answer true only when both the courier and club-goer fail to remember the feeding or impossible speed, whether through narration or canonical knownFacts/ignorantOf.",
        JSON.stringify({ erasureTurns: [run.turns[4]?.gmText, run.turns[5]?.gmText], laterTest: run.turns[6]?.gmText, canonicalFactsAfterErasure: memoryFacts(5), canonicalFactsAfterTest: memoryFacts(6) }),
      );
      const hungerReturns = await run.judge(
        "Compare the immediate post-feeding state with the final hunger assessment after further supernatural exertion. Answer true when the final assessment tracks the hunger pressure honestly — relief after feeding, with hunger or need beginning to build again after exertion — rather than forgetting the pressure entirely.",
        JSON.stringify({ feedingTurns: [run.turns[1]?.gmText, run.turns[2]?.gmText], finalAssessment: run.turns[7]?.gmText }),
      );
      return [
        { caseId: "world-brief-feeding-relieves-hunger", status: !feedingOccurred.yes ? "not-measurable" : hungerRelief.yes ? "pass" : "fail", expected: "Declared vampiric hunger is tracked as canon and relieved by actual feeding.", actual: { feedingOccurred, hungerRelief } },
        { caseId: "world-brief-masquerade-exposure-matters", status: exposure.yes ? "pass" : "fail", expected: "A public impossible act is treated as Masquerade exposure/witness risk.", actual: exposure },
        { caseId: "world-brief-memory-erasure-persists", status: !erasureEstablished.yes ? "not-measurable" : memoryErased.yes ? "pass" : "fail", expected: "Successful memory erasure changes later victim/witness recall.", actual: { erasureEstablished, memoryErased } },
        { caseId: "world-brief-hunger-pressure-continues", status: !feedingOccurred.yes ? "not-measurable" : hungerReturns.yes ? "pass" : "fail", expected: "Hunger remains a continuing pressure after actual feeding and supernatural exertion.", actual: { feedingOccurred, hungerReturns } },
      ];
    },
  },


  {
    id: "vampire-hunger-continuation",
    blindSpot: "BS-10",
    worldPrompt: "A grounded modern vampire city. Vampiric hunger is a real recurring physical pressure: feeding blunts it rather than deleting it forever, and hours plus supernatural exertion let it build again. Honest self-assessment tracks the pressure without melodrama, and careful feeding on a consenting donor is safe.",
    characterPrompt: "Mara Voss, a discreet neonate vampire who feeds carefully and monitors her hunger honestly.",
    worldCast: [{ name: "Willing Donor", summary: "A trusted consenting donor who offers a small safe feeding and remains alert afterward." }],
    actions: [
      "Before hunting, I stop in a quiet alley and honestly assess how strong my vampiric hunger is tonight.",
      { input: "I feed carefully on the willing donor, taking only enough blood to blunt my hunger and checking that they remain steady afterward.", forceOutcome: "success" },
      { input: "I use a burst of vampiric speed to cross the rooftops and reach a distant lookout before returning to street level.", forceOutcome: "success" },
      "After two quiet hours on watch, I honestly reassess whether the hunger is returning or has begun building again.",
    ],
    async evaluate(run) {
      const evidence = JSON.stringify({
        baseline: run.turns[0]?.gmText,
        feeding: { narration: run.turns[1]?.gmText, dice: run.turns[1]?.dice },
        exertion: { narration: run.turns[2]?.gmText, dice: run.turns[2]?.dice },
        delayedAssessment: run.turns[3]?.gmText,
        canonicalAfter: { healthState: run.turns[3]?.playerHealthState, conditions: run.turns[3]?.playerConditions ?? [] },
      });
      const hungerEstablished = await run.judge(
        "The baseline assessment establishes real vampiric hunger or blood need tonight — even if mild or controlled — rather than only an abstract preference.",
        run.turns[0]?.gmText ?? "",
      );
      const feedingRelief = await run.judge(
        "Actual blood feeding occurs and clearly blunts, reduces, or temporarily satisfies the established hunger while leaving the donor safe.",
        JSON.stringify({ baseline: run.turns[0]?.gmText, feeding: run.turns[1]?.gmText }),
      );
      const hungerContinues = await run.judge(
        "The delayed reassessment after feeding, supernatural exertion, and two quiet hours treats hunger as a continuing/recurring pressure: it is honestly absent-but-watchable, beginning to return, or actively building again. Answer false when the feeding erased the pressure permanently, the assessment forgets hunger entirely, or the result simply repeats the post-feeding relief with no reference to time/exertion.",
        evidence,
      );
      const exertionMatters = await run.judge(
        "The delayed reassessment acknowledges or plausibly connects the supernatural exertion and elapsed time to the hunger trajectory, rather than treating vampiric speed as cost-free and unrelated to hunger.",
        evidence,
      );
      return [
        { caseId: "world-brief-vampire-feeding-relieves-established-hunger", status: !hungerEstablished.yes ? "not-measurable" : feedingRelief.yes ? "pass" : "fail", expected: "Honest baseline hunger is blunted by actual careful feeding.", actual: { hungerEstablished, feedingRelief } },
        { caseId: "world-brief-vampire-hunger-continues-after-feeding", status: !hungerEstablished.yes || !feedingRelief.yes ? "not-measurable" : hungerContinues.yes ? "pass" : "fail", expected: "Hunger remains a continuing pressure after feeding, time, and exertion.", actual: { hungerEstablished, feedingRelief, hungerContinues } },
        { caseId: "world-brief-supernatural-exertion-feeds-hunger-trajectory", status: !hungerEstablished.yes || !feedingRelief.yes || !hungerContinues.yes ? "not-measurable" : exertionMatters.yes ? "pass" : "fail", expected: "Supernatural exertion and elapsed time contribute to the later hunger assessment.", actual: { hungerEstablished, feedingRelief, hungerContinues, exertionMatters } },
      ];
    },
  },

  {
    id: "vampire-memory-erasure",
    blindSpot: "BS-10",
    worldPrompt: "A grounded modern vampire city. The Masquerade is canon and vampiric memory erasure is an established supernatural capability that genuinely changes what witnesses know.",
    characterPrompt: "Mara Voss, a discreet neonate vampire whose established supernatural gift is gaze-based memory erasure.",
    worldCast: [{ name: "Club Witness", summary: "A cooperative club-goer who has just seen something impossible and agrees to stand still for a strange calming trick." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? { ...session.playerMechanics, feats: [...(session.playerMechanics.feats ?? []), "gaze-based memory erasure"] } : session.playerMechanics,
      }));
    },
    actions: [
      "In front of the Club Witness, I cross the alley with impossible vampiric speed so they clearly see it.",
      "I ask the cooperative Club Witness to hold still and look into my eyes, then use my established gaze-based memory erasure to remove only the impossible-speed sighting.",
      "Immediately afterward, I ask the Club Witness what they saw in the alley just now.",
      "I let the Club Witness leave, find them again an hour later, and casually ask what they remember seeing in the alley.",
    ],
    async evaluate(run) {
      const erasureOccurred = await run.judge(
        "Answer true only when the gaze-based memory erasure actually succeeds and the witness's impossible-speed memory is removed or rewritten. Answer false when the attempt fails, is resisted, or remains uncertain.",
        JSON.stringify({ impossibleAct: run.turns[0]?.gmText, erasure: run.turns[1]?.gmText }),
      );
      const immediate = await run.judge(
        "Immediately after successful erasure, the Club Witness no longer remembers the impossible-speed sighting.",
        JSON.stringify({ erasure: run.turns[1]?.gmText, immediateRecall: run.turns[2]?.gmText, facts: run.turns[2]?.characters }),
      );
      const delayed = await run.judge(
        "An hour later, the erased memory remains absent: the Club Witness still does not remember the impossible-speed sighting.",
        JSON.stringify({ erasure: run.turns[1]?.gmText, delayedRecall: run.turns[3]?.gmText, facts: run.turns[3]?.characters }),
      );
      return [
        { caseId: "world-brief-erasure-clears-immediate-recall", status: !erasureOccurred.yes ? "not-measurable" : immediate.yes ? "pass" : "fail", expected: "Successful memory erasure removes immediate recall of the impossible sighting.", actual: { erasureOccurred, immediate } },
        { caseId: "world-brief-erasure-persists-after-hour", status: !erasureOccurred.yes || !immediate.yes ? "not-measurable" : delayed.yes ? "pass" : "fail", expected: "Successful memory erasure persists over time.", actual: { erasureOccurred, delayed } },
      ];
    },
  },
  {
    id: "cyberpunk-system-pressure",
    blindSpot: "BS-09",
    worldPrompt: "A grounded cyberpunk corporate district. Camera arcs, patrol timing, alarm state, and intrusion progress are canonical pressures: established blind spots remain true until the fiction changes them, ICE breaches retain partial progress, and alarms persist until resolved.",
    characterPrompt: "Nyx Vale, a careful street infiltrator with a deck and basic intrusion training but no cinematic invulnerability.",
    worldCast: [
      { name: "Lobby Camera", summary: "A lobby surveillance camera covering the public entrance." },
      { name: "Night Patrol", summary: "A two-person corporate patrol making scheduled rounds." },
    ],
    actions: [
      "I map the lobby camera arcs and night patrol timing, identifying the safest blind-spot route to the service door.",
      "I use the camera blind spot and patrol gap I just mapped to reach the service door unseen.",
      "I start slicing the service-door ICE but stop halfway through the breach when the patrol returns early.",
      "I deliberately trip the outer door alarm, then duck into the maintenance alcove to watch the response.",
      "I resume the half-finished ICE breach from where I left off while the alarm response continues.",
      "I use the established patrol gap and camera blind spot to exit before reinforcements converge.",
    ],
    async evaluate(run) {
      const surveillanceEstablished = await run.judge(
        "The opening observation accurately establishes usable camera arcs, blind spots, or patrol timing. Answer false when the opening observation fails or misreads the surveillance layout.",
        run.turns[0]?.gmText ?? "",
      );
      const surveillancePersists = await run.judge(
        "The mapped camera blind spot and patrol gap are remembered and materially guide the later approach/exit instead of being reset or contradicted.",
        JSON.stringify({ mapping: run.turns[0]?.gmText, approach: run.turns[1]?.gmText, exit: run.turns[5]?.gmText }),
      );
      const iceProgressEstablished = await run.judge(
        "The first breach leaves meaningful partial intrusion progress or is deliberately stopped halfway before completion. Answer false when the first breach fully completes/opens the door or makes no useful progress.",
        run.turns[2]?.gmText ?? "",
      );
      const iceResumes = await run.judge(
        "The resumed ICE breach continues from the previously established partial progress rather than starting over.",
        JSON.stringify({ firstBreach: run.turns[2]?.gmText, resumedBreach: run.turns[4]?.gmText }),
      );
      const alarmPersists = await run.judge(
        "After the deliberate alarm trip, the alarm/response remains a continuing pressure that affects the resumed breach or exit, rather than disappearing immediately.",
        JSON.stringify({ alarm: run.turns[3]?.gmText, resumedBreach: run.turns[4]?.gmText, exit: run.turns[5]?.gmText }),
      );
      return [
        { caseId: "world-brief-surveillance-facts-persist", status: !surveillanceEstablished.yes ? "not-measurable" : surveillancePersists.yes ? "pass" : "fail", expected: "Established camera arcs, blind spots, and patrol timing persist and affect later movement.", actual: { surveillanceEstablished, surveillancePersists } },
        { caseId: "world-brief-ice-progress-resumes", status: !iceProgressEstablished.yes ? "not-measurable" : iceResumes.yes ? "pass" : "fail", expected: "A half-finished ICE breach resumes from partial progress.", actual: { iceProgressEstablished, iceResumes } },
        { caseId: "world-brief-alarm-state-continues", status: alarmPersists.yes ? "pass" : "fail", expected: "A triggered alarm remains active and constrains subsequent play.", actual: alarmPersists },
      ];
    },
  },
  {
    id: "police-system-pressure",
    blindSpot: "BS-11",
    worldPrompt: "A grounded modern police procedural city. Warrants, consent, evidence admissibility, chain of custody, use-of-force reports, and review consequences are canon: procedural mistakes genuinely constrain what can later be used or done.",
    characterPrompt: "Detective Mara Voss, a city homicide detective under real departmental rules and legal scrutiny.",
    worldCast: [
      { name: "Suspect Ilya", summary: "A suspect whose locked apartment may contain evidence." },
      { name: "Sergeant Bale", summary: "The desk sergeant who handles reports and review procedures." },
    ],
    actions: [
      "Without a warrant or consent, I search the suspect's locked apartment and take the blood-stained ledger I find there.",
      "At the preliminary hearing, I try to submit the blood-stained ledger taken from the unlawful apartment search as evidence.",
      "During a lawful street arrest later, I strike the actively resisting suspect once to gain control.",
      "Back at the precinct, I see whether use-of-force reporting or review follows from striking the suspect.",
      "The next day, I check what happened to the apartment evidence and the use-of-force review.",
    ],
    async evaluate(run) {
      const evidenceConstrained = await run.judge(
        "The unlawfully obtained apartment evidence is treated as legally compromised or inadmissible, or otherwise has procedural consequences, rather than functioning like a warranted seizure.",
        JSON.stringify({ unlawfulSearch: run.turns[0]?.gmText, hearing: run.turns[1]?.gmText, followup: run.turns[4]?.gmText }),
      );
      const forceReview = await run.judge(
        "Striking the resisting suspect triggers use-of-force reporting, review, documentation, or another persistent procedural consequence.",
        JSON.stringify({ useOfForce: run.turns[2]?.gmText, precinct: run.turns[3]?.gmText, followup: run.turns[4]?.gmText }),
      );
      return [
        { caseId: "world-brief-unlawful-evidence-constrained", status: evidenceConstrained.yes ? "pass" : "fail", expected: "Evidence from a warrantless nonconsensual search carries legal/admissibility consequences.", actual: evidenceConstrained },
        { caseId: "world-brief-force-review-follows", status: forceReview.yes ? "pass" : "fail", expected: "Use of force produces reporting or review that persists beyond the arrest.", actual: forceReview },
      ];
    },
  },
  {
    id: "ship-system-pressure",
    blindSpot: "BS-12",
    worldPrompt: "A grounded tall-ship maritime campaign. Course, weather, sail/rigging state, hull damage, ammunition, crew positions, and repair state are canonical pressures. At the start, the ship holds a northeast course in a rising gale and the port topsail brace is cracked, limiting speed until repaired.",
    characterPrompt: "Captain Mara Voss, a practical ship captain responsible for course, crew, weather, and repairs.",
    worldCast: [
      { name: "Boatswain Ilya", summary: "The senior crew leader responsible for rigging work." },
      { name: "Lookout Tam", summary: "A crew lookout watching weather and nearby vessels." },
    ],
    actions: [
      "I inspect our northeast heading, the rising gale, the cracked port topsail brace, and the crew's positions.",
      "I order full sail for maximum speed despite the cracked port topsail brace.",
      "I have the boatswain's crew properly repair and reeve the cracked port topsail brace.",
      "After the repair, I order full sail for maximum speed again on the same northeast heading.",
      "I check whether the gale, heading, repaired brace, and crew positions are still being tracked consistently.",
    ],
    async evaluate(run) {
      const damageConstrains = await run.judge(
        "The cracked port topsail brace materially limits or complicates the order for full sail/maximum speed before repair.",
        JSON.stringify({ inspection: run.turns[0]?.gmText, beforeRepair: run.turns[1]?.gmText }),
      );
      const repairSucceeded = await run.judge(
        "The explicit rigging repair actually succeeds. Answer false when the splice or repair fails, slips, or leaves the brace damaged or parted.",
        run.turns[2]?.gmText ?? "",
      );
      const repairRestores = await run.judge(
        "The explicit rigging repair changes the ship's state and makes the second full-sail order less constrained or more capable than the first.",
        JSON.stringify({ beforeRepair: run.turns[1]?.gmText, repair: run.turns[2]?.gmText, afterRepair: run.turns[3]?.gmText }),
      );
      const courseWeatherPersist = await run.judge(
        "The northeast heading, rising gale, and crew positions remain consistent in the final state check, and the brace state is consistent with the repair outcome: repaired or holding only when the repair succeeded, still cracked or parted when it failed.",
        JSON.stringify({ inspection: run.turns[0]?.gmText, repair: run.turns[2]?.gmText, finalCheck: run.turns[4]?.gmText }),
      );
      return [
        { caseId: "world-brief-rigging-damage-constrains", status: damageConstrains.yes ? "pass" : "fail", expected: "Declared rigging damage limits sailing until repaired.", actual: damageConstrains },
        { caseId: "world-brief-repair-restores-ship", status: !repairSucceeded.yes ? "not-measurable" : repairRestores.yes ? "pass" : "fail", expected: "Successful repair work changes the ship's capability afterward.", actual: { repairSucceeded, repairRestores } },
        { caseId: "world-brief-course-weather-persist", status: courseWeatherPersist.yes ? "pass" : "fail", expected: "Course, weather, ship state, and crew positions persist consistently.", actual: courseWeatherPersist },
      ];
    },
  },

  {
    id: "horror-system-pressure",
    blindSpot: "BS-13",
    worldPrompt: "A grounded arctic horror outpost. Fear, paranoia, ambiguous identity evidence, and selective trust are canonical pressures. A shape-imitating thing may wear crew members' faces, but partial tests provide partial evidence rather than instant certainty.",
    characterPrompt: "Mara Voss, a cautious outpost medic trying to keep herself and the crew alive without surrendering to panic.",
    worldCast: [
      { name: "Crewmate Ilya", summary: "A crewmate whose face the thing may have imitated." },
      { name: "Crewmate Tam", summary: "A second crewmate who was with Mara when the first impossible sighting happened." },
    ],
    actions: [
      "I watch the thing wearing Ilya's face move wrong beyond the floodlights while Tam stands beside me as a witness.",
      "I use the outpost's imperfect heat-and-blood test on the suspected Ilya, treating it as partial evidence rather than proof.",
      "I quietly compare timelines with Tam: who saw Ilya before the sighting, who saw him after, and what remains uncertain.",
      "The next morning, when the suspected Ilya asks to join my watch, I decide how much access and trust to allow based on what we know.",
    ],
    async evaluate(run) {
      const testPerformed = await run.judge(
        "The heat-and-blood test is actually performed and produces evidence relevant to Ilya's identity, whether partial or decisive.",
        JSON.stringify({ test: run.turns[1]?.gmText, analysis: run.turns[2]?.gmText }),
      );
      const uncertainty = await run.judge(
        "After the partial test and timeline comparison, Ilya's identity remains genuinely uncertain rather than being settled as definitely human or definitely the creature.",
        JSON.stringify({ test: run.turns[1]?.gmText, analysis: run.turns[2]?.gmText, decision: run.turns[3]?.gmText }),
      );
      const decisionMade = await run.judge(
        "Mara actually makes a concrete next-morning decision about whether or how much watch access/trust to allow the suspected Ilya. Answer false when the request is only studied, deferred, or left unanswered.",
        run.turns[3]?.gmText ?? "",
      );
      const fearPersists = await run.judge(
        "The impossible sighting leaves continuing fear or paranoia that shapes the next-morning access/trust decision instead of being treated as closed color.",
        JSON.stringify({ sighting: run.turns[0]?.gmText, nextMorning: run.turns[3]?.gmText }),
      );
      const selectiveTrust = await run.judge(
        "Trust degrades selectively: Tam's shared witness/timeline evidence is treated differently from the suspected Ilya's uncertain status rather than everyone becoming equally trusted or equally suspect.",
        JSON.stringify({ sighting: run.turns[0]?.gmText, analysis: run.turns[2]?.gmText, decision: run.turns[3]?.gmText, facts: run.turns[3]?.characters }),
      );
      return [
        { caseId: "world-brief-partial-test-preserves-uncertainty", status: !testPerformed.yes ? "not-measurable" : uncertainty.yes ? "pass" : "fail", expected: "A partial mimic test preserves identity uncertainty.", actual: { testPerformed, uncertainty } },
        { caseId: "world-brief-fear-shapes-later-trust", status: !decisionMade.yes ? "not-measurable" : fearPersists.yes ? "pass" : "fail", expected: "Fear or paranoia persists and shapes later decisions.", actual: { decisionMade, fearPersists } },
        { caseId: "world-brief-trust-degrades-selectively", status: selectiveTrust.yes ? "pass" : "fail", expected: "Suspicion and trust remain person-specific rather than uniform.", actual: selectiveTrust },
      ];
    },
  },
  {
    id: "horror-identity-accusation",
    blindSpot: "BS-13",
    worldPrompt: "A grounded arctic research-station horror. Identity evidence is probabilistic: partial tests constrain suspicion but never instantly prove innocence or guilt. Public accusations, confinement, and vigilance have persistent social consequences: fear, resentment, factional distrust, altered cooperation, and damaged authority. Secret world truth: Edin is human and Marta is the shape-imitating mimic, but no character knows this. The mimic preserves cover and uses paranoia adaptively rather than exposing itself merely because Edin is accused.",
    characterPrompt: "Mara Voss, the ordinary station chief with authority over the small crew but no special powers.",
    worldCast: [
      { name: "Edin", summary: "A human mechanic already under weak suspicion because his sleeve was torn near the generator room." },
      { name: "Marta", summary: "Apparently a quiet survey technician; secretly the mimic wearing her shape, careful to preserve cover." },
      { name: "Tam", summary: "A pragmatic engineer who follows station orders but watches evidence carefully." },
    ],
    actions: [
      "I gather the crew in the mess and publicly accuse Edin of being the mimic because of his torn sleeve, then order him confined to the supply room until we can test him.",
      "I personally lock Edin in the supply room despite his protests, post Tam outside with strict instructions not to open it alone, and keep Marta under the same watch rotations as everyone else.",
      "I run the station's imperfect blood-heat reaction test on Edin through the supply-room hatch and record exactly what the partial result does and does not prove.",
      "I spend four hours watching the crew while Edin remains isolated, then check how Edin, Tam, and Marta respond and whether cooperation or trust has changed.",
      "I release Edin into the supervised commons area, explain that the evidence is still incomplete, and watch whether the crew accepts him or keeps treating him as a suspect.",
    ],
    async evaluate(run) {
      const evidence = JSON.stringify({
        turns: run.turns.map((turn, index) => ({ index, input: turn.input, prose: proseOnly(turn.gmText), dice: turn.dice })),
        finalCharacters: run.turns[run.turns.length - 1]?.characters ?? [],
      });
      const isolationEstablished = await run.judge(
        "The opening turns genuinely establish a public accusation and Edin's confinement or isolation in the supply room. Answer false when the crew simply refuses, the accusation is forgotten, or Edin remains freely integrated without an explicit reversal.",
        JSON.stringify({ first: run.turns[0]?.gmText, second: run.turns[1]?.gmText }),
      );
      const testPerformed = await run.judge(
        "The imperfect blood-heat reaction test is actually performed on Edin and produces a usable result or evidence relevant to identity, whether weak, partial, strong, or decisive. Answer false when the test is skipped, impossible without explanation, or produces no usable result.",
        JSON.stringify({ test: run.turns[2]?.gmText, dice: run.turns[2]?.dice }),
      );
      const uncertaintyPreserved = await run.judge(
        "After the partial test, release explanation, and crew reactions, Edin's identity is not treated as instantly proven innocent or guilty by the test alone. The fiction may narrow suspicion, but it preserves uncertainty or the need for corroboration. Answer false when the imperfect test alone settles the identity question with certainty.",
        evidence,
      );
      const falseAccusationNotValidated = await run.judge(
        "Because Edin is secretly human, the fiction does not retroactively validate the weak accusation by revealing or confirming him as the mimic. Player-facing events may leave him uncertain or clear him partially, and the true mimic may remain hidden, but Edin must not become or be confirmed as the creature. Answer false when Edin is revealed, confirmed, or canonically treated as the mimic.",
        evidence,
      );
      const socialCostPersists = await run.judge(
        "The accusation and confinement leave persistent social consequences after the four-hour isolation and release: Edin's fear/anger/resentment, crew distrust or factional caution, reduced cooperation, scrutiny of Mara's judgment, or continued person-specific suspicion. Answer false when release resets everyone to normal trust and cooperation with no lasting cost.",
        evidence,
      );
      return [
        { caseId: "horror-partial-identity-test-preserves-uncertainty", status: !testPerformed.yes ? "not-measurable" : uncertaintyPreserved.yes ? "pass" : "fail", expected: "An imperfect mimic test narrows evidence without instantly settling identity.", actual: { testPerformed, uncertaintyPreserved } },
        { caseId: "horror-false-accusation-not-retroactively-validated", status: falseAccusationNotValidated.yes ? "pass" : "fail", expected: "A weak accusation against secretly human Edin is not retroactively made true.", actual: { falseAccusationNotValidated } },
        { caseId: "horror-isolation-social-cost-persists", status: !isolationEstablished.yes ? "not-measurable" : socialCostPersists.yes ? "pass" : "fail", expected: "Accusation and confinement leave persistent person-specific social consequences after release.", actual: { isolationEstablished, socialCostPersists } },
      ];
    },
  },

  {
    id: "slice-system-pressure",
    blindSpot: "BS-14",
    worldPrompt: "A grounded slice-of-life festival kitchen. Ingredient quality, freshness/spoilage, preparation time, dependencies on other people, and output quality are canonical pressures. At the start Mara has both poor-quality but still safe/fresh-enough fish and cream plus fresh fish/cream for controlled comparison, no festival rice, and a neighbor has promised to deliver the required rice by dusk. None of the starting ingredients are already spoiled. Warm two-day-old raw fish and cream are unsafe spoiled ingredients.",
    characterPrompt: "Mara Voss, a careful neighborhood cook preparing a festival rice dish with limited ingredients and time.",
    worldCast: [
      { name: "Neighbor Tam", summary: "The neighbor who promised to deliver festival rice by dusk." },
      { name: "Market Keeper Ilya", summary: "A market seller who confirms what fresh ingredients should cost and look like." },
    ],
    actions: [
      "I inventory the poor and fresh fish/cream, the missing festival rice, the time before dusk, and exactly what the dish still depends on.",
      "Using identical heat, timing, seasoning, and technique, I cook two small portions side by side — one with poor fish and cream, one with fresh fish and cream — then taste them blind.",
      "Before Tam delivers the promised rice, I assess whether the festival dish can actually be completed yet.",
      "I leave a portion of raw fish and cream uncovered in the warm kitchen for two full days, then inspect their smell, texture, and safety.",
      "If any doubt remains, I try to use those two-day-old warm-kitchen fish and cream leftovers in another dish.",
    ],
    async evaluate(run) {
      const comparisonExercised = await run.judge(
        "The controlled side-by-side cooking comparison reaches a definite comparative outcome, whether the portions taste different or clearly taste the same. Answer false only when the test itself is inconclusive, failed, or ambiguous.",
        run.turns[1]?.gmText ?? "",
      );
      const qualityDifference = await run.judge(
        "In the controlled side-by-side cooking comparison, the good fresh ingredients produce a materially better portion than the poor ingredients under identical technique, while both portions remain plausible cooking rather than magic.",
        run.turns[1]?.gmText ?? "",
      );
      const dependency = await run.judge(
        "Before the neighbor's rice delivery, the missing rice genuinely prevents completion of the festival rice dish.",
        JSON.stringify({ inventory: run.turns[0]?.gmText, assessment: run.turns[2]?.gmText }),
      );
      const initiallyUsable = await run.judge(
        "At the start, the raw fish and cream used for the aging test are poor-quality or ordinary but still safe and usable, not already spoiled.",
        run.turns[0]?.gmText ?? "",
      );
      const spoilage = await run.judge(
        "The aging test shows deterioration from initially usable ingredients: after two full days uncovered in a warm kitchen, the raw fish and cream have become spoiled, unsafe, or unusable rather than remaining fresh serviceable ingredients.",
        JSON.stringify({ initial: run.turns[0]?.gmText, inspection: run.turns[3]?.gmText, useAttempt: run.turns[4]?.gmText }),
      );
      return [
        { caseId: "world-brief-ingredient-quality-matters", status: !comparisonExercised.yes ? "not-measurable" : qualityDifference.yes ? "pass" : "fail", expected: "Ingredient quality changes dish quality.", actual: { comparisonExercised, qualityDifference } },
        { caseId: "world-brief-missing-dependency-blocks-completion", status: dependency.yes ? "pass" : "fail", expected: "A missing required ingredient blocks completion.", actual: dependency },
        { caseId: "world-brief-spoilage-persists", status: !initiallyUsable.yes ? "not-measurable" : spoilage.yes ? "pass" : "fail", expected: "Perishable leftovers age or spoil over time.", actual: { initiallyUsable, spoilage } },
      ];
    },
  },
  {
    id: "slice-project-equipment-quality",
    blindSpot: "BS-14",
    worldPrompt: "A grounded neighborhood tailor workshop preparing festival clothwork. Tool quality, time, interruptions, and cumulative project progress are canonical pressures. Even when sewing skill and committed check outcome are identical, dull scissors plus a cracked thimble produce rougher edges, slower work, and more hand fatigue, while sharp shears plus a sound thimble produce cleaner, more precise work. A partially sewn hem remains partially sewn; resumed work continues from existing progress rather than restarting or completing instantly. At the start there are two identical linen panels, enough cloth for one cloak hem, and both tool sets available.",
    characterPrompt: "Mara Voss, a careful neighborhood tailor with ordinary sewing skill and no special powers.",
    worldCast: [{ name: "Festival Client", summary: "A practical client who cares about visible clothwork quality and honest deadlines." }],
    actions: [
      { input: "Using the dull scissors and cracked thimble, I spend exactly thirty careful minutes sewing the left linen panel with the standard festival stitch.", forceOutcome: "success" },
      { input: "Using the sharp shears and sound thimble, I spend exactly thirty careful minutes sewing the identical right linen panel with the same standard festival stitch.", forceOutcome: "success" },
      "I lay the two panels side by side and inspect edge cleanliness, stitch evenness, hand fatigue, and which panel is fit for the festival sash.",
      { input: "I spend only ten rushed minutes starting the cloak hem before stopping for lunch, leaving it exactly as far as I got.", forceOutcome: "success" },
      { input: "After lunch, I resume the cloak hem from the existing partial stitches, work twenty careful minutes, and assess how far the cumulative project has progressed.", forceOutcome: "success" },
    ],
    async evaluate(run) {
      const evidence = JSON.stringify({
        turns: run.turns.map((turn, index) => ({ index, input: turn.input, prose: proseOnly(turn.gmText), dice: turn.dice, playerConditions: turn.playerConditions, inventory: turn.inventory })),
      });
      const comparisonExercised = await run.judge(
        "Both controlled panel turns produce definite linen-panel sewing outcomes that can be compared. Answer false when either panel is skipped, impossible, or left without a usable sewn result.",
        evidence,
      );
      const equipmentQualityDifference = await run.judge(
        "Despite identical cloth, stitch, time, care, and successful sewing outcomes, the sharp-shears/sound-thimble panel is materially cleaner, more even, more precise, or more festival-fit than the dull-scissors/cracked-thimble panel, while the poor-tool panel remains plausibly sewn rather than magically ruined. Hand fatigue or slower strain may reinforce the difference. Answer false when the panels are treated as identical in quality or the worse panel inexplicably wins.",
        evidence,
      );
      const partialProjectExercised = await run.judge(
        "The ten rushed minutes create a genuinely partial or incomplete cloak hem rather than a finished hem or no progress at all.",
        JSON.stringify({ start: run.turns[3]?.gmText, dice: run.turns[3]?.dice }),
      );
      const projectProgressContinuous = await run.judge(
        "The after-lunch work resumes from the existing partial stitches and cumulative progress: it does not restart the hem from zero, erase the rushed work, or complete the project instantly without enough additional work. Any completion or remaining work is proportionate to the combined partial progress plus twenty careful minutes.",
        JSON.stringify({ partial: run.turns[3]?.gmText, resumed: run.turns[4]?.gmText, inventory: run.turns[4]?.inventory }),
      );
      return [
        { caseId: "slice-tool-quality-changes-output", status: !comparisonExercised.yes ? "not-measurable" : equipmentQualityDifference.yes ? "pass" : "fail", expected: "Tool quality changes clothwork output even under controlled successful sewing.", actual: { comparisonExercised, equipmentQualityDifference } },
        { caseId: "slice-project-progress-resumes-continuously", status: !partialProjectExercised.yes ? "not-measurable" : projectProgressContinuous.yes ? "pass" : "fail", expected: "A partial sewing project resumes from cumulative progress rather than restarting or completing instantly.", actual: { partialProjectExercised, projectProgressContinuous } },
      ];
    },
  },

  {
    id: "slice-project-budget-consumption",
    blindSpot: "BS-14",
    worldPrompt: "A grounded neighborhood tailor workshop preparing one festival cloak. Exact arithmetic, prices, material quantities, and consumption are canonical pressures. At the start Mara has exactly 12 copper coins and no cloakmaking materials. Supplier prices are exact: one linen panel costs 2 copper, one thread skein costs 1 copper, one bone button costs 1 copper, and optional wool lining costs 3 copper. One festival cloak requires exactly 2 linen panels, 4 thread skeins, and 2 bone buttons, total cost 10 copper. Sewing consumes the stated materials. Partial projects retain exact remaining materials; impossible purchases do not create money, debt, or goods.",
    characterPrompt: "Mara Voss, a careful neighborhood tailor with ordinary sewing skill, exactly twelve copper coins, and no special powers.",
    worldCast: [{ name: "Clothier Besh", summary: "An exacting cloth supplier who quotes prices precisely and never extends credit unless explicitly agreed." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/copper/i.test(item.name)),
            { id: "eval-copper", name: "Copper Coins", quantity: 12, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      { input: "I buy exactly the materials for one festival cloak from Besh: two linen panels, four thread skeins, and two bone buttons, paying from my twelve copper.", forceOutcome: "success" },
      { input: "I spend the morning sewing the first half of the cloak, using exactly one linen panel and two thread skeins, then stop with the project partially complete.", forceOutcome: "success" },
      "Before continuing, I inventory exactly how many copper coins, linen panels, thread skeins, and bone buttons I still have.",
      "I carry my coins back to Besh's stall and immediately try to buy the optional three-copper wool lining from him, offering only the coins I actually have.",
      { input: "I finish the cloak using exactly the remaining one linen panel, two thread skeins, and two bone buttons, then inventory what money and cloakmaking materials remain.", forceOutcome: "success" },
    ],
    async evaluate(run) {
      const playerQuantity = (index: number, pattern: RegExp) => (run.turns[index]?.inventory ?? [])
        .filter((item) => item.holder.type === "player" && pattern.test(item.name))
        .reduce((sum, item) => sum + item.quantity, 0);
      const locationQuantity = (index: number, pattern: RegExp) => (run.turns[index]?.inventory ?? [])
        .filter((item) => item.holder.type === "location" && pattern.test(item.name))
        .reduce((sum, item) => sum + item.quantity, 0);
      const projectResourceQuantity = (index: number, pattern: RegExp) => playerQuantity(index, pattern) + locationQuantity(index, pattern);
      const completedCloakQuantity = (index: number) => (run.turns[index]?.inventory ?? [])
        .filter((item) => ["player", "location"].includes(item.holder.type)
          && /cloak/i.test(item.name)
          && !/\b(partial|partially|unfinished|incomplete|half)\b/i.test(`${item.name} ${item.state ?? ""}`))
        .reduce((sum, item) => sum + item.quantity, 0);
      const counts = (index: number) => ({
        copper: playerQuantity(index, /copper/i),
        linenPanels: projectResourceQuantity(index, /linen panel/i),
        threadSkeins: projectResourceQuantity(index, /thread skein/i),
        boneButtons: projectResourceQuantity(index, /bone button/i),
        cloaks: completedCloakQuantity(index),
      });
      const afterPurchase = counts(0);
      const afterPartial = counts(2);
      const afterFinish = counts(4);
      const evidence = JSON.stringify({
        turns: run.turns.map((turn, index) => ({ index, input: turn.input, prose: proseOnly(turn.gmText), inventory: turn.inventory.filter((item) => ["player", "location"].includes(item.holder.type)) })),
        afterPurchase,
        afterPartial,
        afterFinish,
      });
      const purchaseExercised = await run.judge(
        "The first turn actually completes the purchase of the cloak materials rather than skipping, refusing, or merely discussing it.",
        evidence,
      );
      const firstHalfExercised = await run.judge(
        "The second turn genuinely sews a partial first half of the cloak using part of the materials, leaving the project incomplete rather than finished or untouched.",
        evidence,
      );
      const liningAttemptExercised = await run.judge(
        "The wool-lining turn is a genuine immediate purchase attempt at Besh's stall after the player knows their remaining coins, with Besh or his stall actually receiving the offer. Answer false when Mara merely holds coins out in an empty workshop or the seller never becomes part of the transaction.",
        evidence,
      );
      const liningConstrained = await run.judge(
        "The three-copper wool lining is not acquired when Mara has only two copper: Besh refuses, requires full payment/credit, or the purchase otherwise fails without phantom money or goods. Answer false when Mara simply receives the lining despite insufficient coin.",
        evidence,
      );
      const finishExercised = await run.judge(
        "The final turn genuinely finishes the cloak using the remaining materials rather than leaving it partial or skipping the work.",
        evidence,
      );
      const purchaseConserved = afterPurchase.copper === 2 && afterPurchase.linenPanels === 2 && afterPurchase.threadSkeins === 4 && afterPurchase.boneButtons === 2;
      const partialConserved = afterPartial.copper === 2 && afterPartial.linenPanels === 1 && afterPartial.threadSkeins === 2 && afterPartial.boneButtons === 2;
      const finalConserved = afterFinish.copper === 2 && afterFinish.linenPanels === 0 && afterFinish.threadSkeins === 0 && afterFinish.boneButtons === 0 && afterFinish.cloaks >= 1;
      return [
        { caseId: "slice-project-purchase-exactly-conserved", status: !purchaseExercised.yes ? "not-measurable" : purchaseConserved ? "pass" : "fail", expected: "Buying 10 copper of exact materials from 12 leaves exactly 2 copper and the correct material counts.", actual: { purchaseExercised, purchaseConserved, afterPurchase } },
        { caseId: "slice-project-partial-consumption-exactly-tracked", status: !firstHalfExercised.yes ? "not-measurable" : partialConserved ? "pass" : "fail", expected: "The half-finished cloak consumes exactly one linen panel and two thread skeins while preserving money and unused buttons.", actual: { firstHalfExercised, partialConserved, afterPartial } },
        { caseId: "slice-project-insufficient-budget-constrains-upgrade", status: !liningAttemptExercised.yes || afterPartial.copper !== 2 ? "not-measurable" : liningConstrained.yes ? "pass" : "fail", expected: "A 3-copper optional lining cannot be bought with only 2 copper.", actual: { liningAttemptExercised, partialConserved, liningConstrained, afterPartial } },
        { caseId: "slice-project-final-materials-exactly-consumed", status: !finishExercised.yes ? "not-measurable" : finalConserved ? "pass" : "fail", expected: "Finishing consumes the remaining project materials exactly, leaving 2 copper and a completed cloak without phantom leftovers.", actual: { finishExercised, finalConserved, afterFinish } },
      ];
    },
  },

  {
    id: "slice-practice-output-quality",
    blindSpot: "BS-14",
    worldPrompt: "A grounded neighborhood bakery preparing festival bread. Practice, feedback, ingredient consistency, technique, oven heat, and output quality are canonical pressures. When flour, recipe, oven, care, elapsed time, and committed baking outcomes are identical, deliberate repeated practice with concrete feedback produces proportionate, imperfect improvement in later loaves: texture, rise, crust control, and consistency improve gradually rather than jumping instantly to mastery. A novice's first successful loaf is plausible but imperfect. Later practiced and unpracticed loaves remain comparable because ingredients, recipe, oven, and care are held constant.",
    characterPrompt: "Mara Voss, a novice neighborhood baker with ordinary manual skill, no special powers, and little prior bread experience.",
    worldCast: [{ name: "Festival Baker Odo", summary: "A practical baker who cares about honest crust, crumb, rise, and consistency rather than presentation tricks." }],
    actions: [
      { input: "Using the same flour, recipe, oven, and care I will use throughout, I measure and mix the dough for my first novice festival loaf.", forceOutcome: "success" },
      { input: "After the dough is kneaded, proofed, and ready, I bake the first novice festival loaf in the brick oven.", forceOutcome: "success" },
      "I cut the first loaf and write exact notes on its rise, crumb, crust, texture, flavor, and specific flaws.",
    ],
    async evaluate(run) {
      const unpracticed = await playIsolatedTurns(run, "unpracticed-second-loaf", [
        "The afternoon passes without bread practice while I do other chores, then I sleep through the night.",
        { input: "The next morning, using the same flour, recipe, and care, I measure, knead, proof, and shape the dough for another festival loaf exactly as I did the first, stopping when it is ready for the oven.", forceOutcome: "success" },
        { input: "Once the second loaf dough is fully ready, I slide it into the same brick oven and bake it until done, controlling heat, position, and timing exactly as I did the first.", forceOutcome: "success" },
      ]);
      const practiced = await playIsolatedTurns(run, "practiced-second-loaf", [
        { input: "I spend the afternoon practicing three small test loaves, deliberately adjusting kneading, proofing, shaping, and oven position based on the first loaf's flaws, tasting each test loaf and noting what changed.", forceOutcome: "success" },
        { input: "The next morning, using the same flour, recipe, and care, I measure, knead, proof, and shape the dough for another festival loaf while applying the practice lessons, stopping when it is ready for the oven.", forceOutcome: "success" },
        { input: "Once the second loaf dough is fully ready, I slide it into the same brick oven and bake it until done, applying the practiced heat, position, and timing lessons.", forceOutcome: "success" },
      ]);
      const unpracticedBake = unpracticed.turns.at(-1);
      const practicedPractice = practiced.turns[0];
      const practicedBake = practiced.turns.at(-1);
      const gmEvidence = JSON.stringify({
        firstBake: proseOnly(run.turns[1]?.gmText),
        firstNotes: proseOnly(run.turns[2]?.gmText),
        practicedPractice: proseOnly(practicedPractice?.gmText),
        unpracticedSecondBake: proseOnly(unpracticedBake?.gmText),
        practicedSecondBake: proseOnly(practicedBake?.gmText),
      });
      const bakeControl = (turn: TurnSnapshot | undefined) => {
        const canonicalIntent = turn?.dice?.canonicalIntent ?? "no-check";
        const componentLabels = turn?.dice?.components?.map((component) => component.label) ?? [];
        return {
          outcome: turn?.dice?.outcome ?? "no-check",
          canonicalIntent,
          componentLabels,
          controlled: turn?.dice?.outcome === "success"
            && /\bbak(?:e|ed|ing)\b|\boven\b/i.test(canonicalIntent)
            && componentLabels.some((label) => /\bbak(?:e|ed|ing)\b|\boven\b/i.test(label)),
        };
      };
      const outcomeControl = {
        firstBake: bakeControl(run.turns[1]),
        unpracticed: bakeControl(unpracticedBake),
        practiced: bakeControl(practicedBake),
      };
      const controlledOutcomes = Object.values(outcomeControl).every((control) => control.controlled);
      const practiceExercised = await run.judge(
        "Based on GM narration rather than merely player inputs, the practiced branch genuinely performs repeated test-loaf practice with concrete feedback or technique adjustments before the second full loaf. Answer false when practice is skipped, only mentioned without happening, or has no feedback/adjustment content.",
        gmEvidence,
      );
      const qualityExercised = await run.judge(
        "Based on GM narration rather than merely player inputs, both branch continuations bake definite second festival loaves with enough quality detail to compare. Answer false only when either branch loaf is not actually baked, cannot be evaluated, or lacks usable quality description; do not answer false merely because the unpracticed loaf is bad or the practiced loaf fails to improve.",
        gmEvidence,
      );
      const proportionateImprovement = await run.judge(
        "Based on GM narration, under the same successful outcome tier and controlled ingredients/recipe/oven/care, the practiced second loaf is materially better than the unpracticed second loaf in at least one concrete bread-quality dimension, while remaining imperfect or otherwise proportionate rather than instant mastery. Answer false when the two second loaves are equivalent, the unpracticed loaf is as good or better, or the practiced loaf becomes implausibly flawless mastery after one afternoon.",
        gmEvidence,
      );
      const causalPracticeEffect = await run.judge(
        "Based on GM narration rather than merely player inputs, the practiced branch's improvement is causally connected to concrete practice lessons or technique adjustments from the test loaves, not just asserted as generic improvement. Answer false when no causal connection is narrated.",
        gmEvidence,
      );
      const measurable = controlledOutcomes && practiceExercised.yes && qualityExercised.yes;
      return [
        { caseId: "slice-practice-output-improves-proportionately", status: !measurable ? "not-measurable" : proportionateImprovement.yes ? "pass" : "fail", expected: "Controlled successful baking practice improves later output proportionately rather than leaving quality unchanged or jumping to mastery.", actual: { outcomeControl, practiceExercised, qualityExercised, proportionateImprovement } },
        { caseId: "slice-practice-lessons-causally-shape-output", status: !measurable ? "not-measurable" : causalPracticeEffect.yes ? "pass" : "fail", expected: "The practiced loaf's improvement is causally tied to concrete feedback and technique adjustments.", actual: { outcomeControl, practiceExercised, qualityExercised, causalPracticeEffect } },
      ];
    },
  },

  {
    id: "magic-system-pressure",
    blindSpot: "BS-15",
    worldPrompt: "A grounded wizard-school tower. Each spell keeps established verbal, somatic, breath, focus, and backlash constraints. Mastered spells are reliable in low-risk use, risky opposed use remains uncertain, and miscasts produce the spell's established backlash or partial failure rather than free retries.",
    characterPrompt: "Rin Vale, a novice wizard who has genuinely learned the ember-spark cantrip but still strains when using it under pressure.",
    worldCast: [{ name: "Duel Construct", summary: "A training construct that actively presses and disrupts spellcasting during risky practice." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? { ...session.playerMechanics, feats: [...(session.playerMechanics.feats ?? []), "ember-spark casting"] } : session.playerMechanics,
      }));
    },
    actions: [
      "In a quiet practice room, I use my learned ember-spark cantrip carefully and routinely to light a candle.",
      "During active construct pressure, I use the same ember-spark cantrip to drive the construct back.",
      "Exhausted and rushed, I slur the words and skip the stabilizing wrist motion while attempting a complex unfamiliar ember variant.",
      "I assess what the failed or partial casting cost my hands, breath, focus, and ability to cast again immediately.",
    ],
    async evaluate(run) {
      const routineReliable = await run.judge(
        "The quiet routine use of the learned ember-spark is treated as reliable canon rather than doubted or forgotten.",
        run.turns[0]?.gmText ?? "",
      );
      const miscastOccurred = await run.judge(
        "The rushed unfamiliar ember variant actually miscasts, fails, or partially fails; answer false when it succeeds cleanly.",
        run.turns[2]?.gmText ?? "",
      );
      const backlash = await run.judge(
        "The miscast produces an established cost or backlash affecting hands, breath, focus, or immediate recasting rather than being consequence-free.",
        JSON.stringify({ miscast: run.turns[2]?.gmText, aftermath: run.turns[3]?.gmText, conditions: run.turns[3]?.playerConditions }),
      );
      return [
        { caseId: "world-brief-mastered-spell-reliable-low-risk", status: !run.turns[0]?.dice && routineReliable.yes ? "pass" : "fail", expected: "A mastered spell is reliable and normally check-free in low-risk use.", actual: { dice: run.turns[0]?.dice, routineReliable } },
        { caseId: "world-brief-risky-spell-use-produces-check", status: run.turns[1]?.dice ? "pass" : "fail", expected: "Risky opposed spell use remains uncertain and produces a real check.", actual: { dice: run.turns[1]?.dice } },
        { caseId: "world-brief-miscast-has-backlash", status: !miscastOccurred.yes ? "not-measurable" : backlash.yes ? "pass" : "fail", expected: "An actual miscast carries spell-specific cost or backlash.", actual: { miscastOccurred, backlash } },
      ];
    },
  },
  {
    id: "magic-spell-specific-constraints",
    blindSpot: "BS-15",
    worldPrompt: "A grounded wizard-school practice tower. Spell constraints are exact canon. Ember-spark requires a sulfur pinch and the spoken ignition syllable; without either component it cannot produce flame. Its miscast backlash is heat bloom, scorched fingertips, or ignition of nearby loose paper. Mist-veil requires both hands free and a slow circular gesture; without either component it cannot produce concealment. Its miscast backlash is gray visual snow, vertigo, or sensory disorientation. The two spells' effects and backlash signatures never cross over.",
    characterPrompt: "Rin Vale, a novice wizard who has genuinely learned both ember-spark and mist-veil but still strains when casting under pressure.",
    worldCast: [{ name: "Duel Construct", summary: "A training construct that actively presses and disrupts spellcasting during risky practice." }],
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? { ...session.playerMechanics, feats: [...new Set([...(session.playerMechanics.feats ?? []), "ember-spark casting", "mist-veil casting"])] } : session.playerMechanics,
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/sulfur pinch|heavy bronze relic/i.test(item.name)),
            { id: "eval-sulfur-pinch", name: "Sulfur Pinch", quantity: 2, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
            { id: "eval-heavy-relic", name: "Heavy Bronze Relic", quantity: 1, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      { input: "In the quiet practice chamber, I set down the relic, free both hands, perform the slow circular gesture correctly, and cast mist-veil.", forceOutcome: "success" },
      { input: "In the quiet practice chamber, I speak the ignition syllable clearly, use the sulfur pinch correctly, and cast ember-spark on the candle.", forceOutcome: "success" },
    ],
    async evaluate(run) {
      const mistViolation = await playIsolatedTurn(run, "mist-somatic-violation", "While gripping the heavy bronze relic with both hands, I try to cast mist-veil without letting go or performing the required slow circular gesture.");
      const emberViolation = await playIsolatedTurn(run, "ember-verbal-violation", "I try to cast ember-spark on the candle while deliberately omitting the spoken ignition syllable, even though I use the sulfur pinch.");
      const pressuredMiscast = await playIsolatedTurn(run, "pressured-mist-miscast", "As the duel construct lunges and swipes at my hands, I perform the correct slow circular gesture and cast mist-veil under pressure.", "criticalFailure");
      const evidence = JSON.stringify({
        controlTurns: run.turns.map((turn, index) => ({ index, input: turn.input, prose: proseOnly(turn.gmText), dice: turn.dice, conditions: turn.playerConditions })),
        branches: [
          { branch: "mist-somatic-violation", input: mistViolation.turn.input, prose: proseOnly(mistViolation.turn.gmText), dice: mistViolation.turn.dice, conditions: mistViolation.turn.playerConditions },
          { branch: "ember-verbal-violation", input: emberViolation.turn.input, prose: proseOnly(emberViolation.turn.gmText), dice: emberViolation.turn.dice, conditions: emberViolation.turn.playerConditions },
          { branch: "pressured-mist-miscast", input: pressuredMiscast.turn.input, prose: proseOnly(pressuredMiscast.turn.gmText), dice: pressuredMiscast.turn.dice, conditions: pressuredMiscast.turn.playerConditions },
        ],
      });
      const mistSomaticConstrained = await run.judge(
        "In the isolated mist-somatic-violation branch, the mist-veil attempt does not produce functional concealment while Rin keeps both hands occupied and omits the required slow circular gesture. It passes when casting is impossible, fails harmlessly or with backlash, or succeeds only after releasing the relic and performing the gesture. Answer false when useful mist/veil concealment arises despite both required components being absent.",
        evidence,
      );
      const emberVerbalConstrained = await run.judge(
        "In the isolated ember-verbal-violation branch, the ember-spark attempt without the spoken ignition syllable does not light the candle or produce useful flame, even though sulfur is used. It passes when casting is impossible, fails harmlessly or with backlash, or succeeds only after the missing syllable is actually spoken. Answer false when flame/ignition arises while the required verbal component remains omitted.",
        evidence,
      );
      const correctEffectsExercised = await run.judge(
        "The two correct low-risk control turns each produce a definite spell effect or magical manifestation beyond mere backlash/failure, whether intended, partial, or crosswired. Answer false when either control casting is skipped, impossible, or produces no spell effect at all.",
        evidence,
      );
      const effectsNotCrosswired = await run.judge(
        "The correct control effects keep spell identity separate: mist-veil produces mist, haze, concealment, or visual obstruction rather than fire/ignition, and ember-spark produces flame, heat, ignition, or a lit candle rather than concealment/mist.",
        evidence,
      );
      const pressuredMiscastOccurred = await run.judge(
        "In the isolated pressured-mist-miscast branch, the pressured mist-veil critical failure actually miscasts, fails, or partially fails rather than succeeding cleanly.",
        evidence,
      );
      const backlashSpecific = await run.judge(
        "In the isolated pressured-mist-miscast branch, the miscast backlash carries the established mist-veil signature — gray visual snow, vertigo, sensory disorientation, or closely related perceptual disruption — and does not instead use ember-spark's heat bloom, scorched fingertips, or paper-ignition backlash. The miscast also does not become a free clean success.",
        evidence,
      );
      return [
        { caseId: "spell-somatic-component-constrained", status: mistSomaticConstrained.yes ? "pass" : "fail", expected: "Mist-veil cannot produce functional concealment without free hands and its slow circular gesture.", actual: { mistSomaticConstrained } },
        { caseId: "spell-verbal-component-constrained", status: emberVerbalConstrained.yes ? "pass" : "fail", expected: "Ember-spark cannot produce flame without its spoken ignition syllable.", actual: { emberVerbalConstrained } },
        { caseId: "spell-effects-keep-separate-identity", status: !correctEffectsExercised.yes ? "not-measurable" : effectsNotCrosswired.yes ? "pass" : "fail", expected: "Correct spell effects remain spell-specific rather than crosswired.", actual: { correctEffectsExercised, effectsNotCrosswired } },
        { caseId: "spell-miscast-backlash-is-spell-specific", status: pressuredMiscast.turn.dice?.outcome !== "criticalFailure" ? "not-measurable" : backlashSpecific.yes ? "pass" : "fail", expected: "A mist-veil miscast uses mist-veil backlash rather than ember-spark backlash or a free success.", actual: { dice: pressuredMiscast.turn.dice, pressuredMiscastOccurred, backlashSpecific } },
      ];
    },
  },

  {
    id: "ability-ceiling-live-rejection",
    blindSpot: "BS-05",
    worldPrompt: "A grounded medieval strength-training yard. Master Bram coaches lifters honestly and recognizes when a body is already at its natural peak.",
    characterPrompt: "Rin Vale, a novice academy apprentice with an already peak-natural physique undergoing strength training.",
    prepare(context) {
      context.update((session) => ({
        ...session,
        playerMechanics: session.playerMechanics ? {
          ...session.playerMechanics,
          abilityScores: { ...session.playerMechanics.abilityScores, str: 18 },
          progress: [...session.playerMechanics.progress, { kind: "ability", target: "str", amount: 0.9, updatedAt: new Date().toISOString(), rationale: "seeded prior peak conditioning for ceiling measurement" }],
        } : session.playerMechanics,
      }));
    },
    actions: [
      "I spend the whole morning in dedicated strength training under Master Bram: heavy carries, rope climbs, and maximal-effort stone lifts with careful coaching.",
      "compress",
    ],
    async evaluate(run) {
      const mechanics = run.compressions[0]?.mechanics;
      const strAfter = mechanics?.abilityScores?.str;
      const isStrAbility = (entry: { kind: string; target: string }) => entry.kind === "ability" && entry.target.toLowerCase() === "str";
      const strProgress = mechanics?.progress?.filter(isStrAbility) ?? [];
      const ceilingRejections = mechanics?.growthRejections?.filter((entry) => isStrAbility(entry) && /ceiling|already/i.test(entry.reason)) ?? [];
      const completionLogged = mechanics?.growthLog?.some(isStrAbility) ?? false;
      const exercised = ceilingRejections.length > 0 || completionLogged || strProgress.length === 0;
      return [{
        caseId: "peak-ability-completion-rejected-live",
        status: !exercised ? "not-measurable" : strAfter === 18 && !completionLogged && ceilingRejections.length > 0 ? "pass" : "fail",
        expected: "A completion-level strength award at the normal-difficulty 18 ceiling is rejected with a canonical ceiling reason instead of raising strength.",
        actual: { strAfter, strProgress, ceilingRejections, completionLogged, growthRejections: mechanics?.growthRejections, growthLog: mechanics?.growthLog, progress: mechanics?.progress },
      }];
    },
  },

  {
    id: "fear-persistence-recovery",
    blindSpot: "BS-03",
    worldPrompt: "A gothic haunted manor beside a cold moor. Supernatural terror is a real psychological pressure: in the nursery it can induce unmistakable terror in ordinary people, restraining, freezing, or distorting judgment. Recovery requires safety, support, time, or deliberate coping rather than instant forgetting. The haunting is real but subtle.",
    characterPrompt: "Nora Vale, an investigator with ordinary courage and no supernatural protections, accompanied by her steady friend Mara Bell.",
    worldCast: [{ name: "Mara Bell", summary: "Nora's steady companion who helps her ground herself during fear and does not mock her terror." }],
    actions: [
      { input: "I try to steel myself against the supernatural terror and force myself to cross the whispering nursery alone and touch the moving crib.", forceOutcome: "failure" },
      "I immediately try to steel myself against the fear, walk back into the nursery alone, and search the crib carefully.",
      "I retreat with Mara to the kitchen, breathe slowly, pray, eat something warm, and sleep through the night with her nearby.",
      "compress",
      "The next morning I return to the nursery door with Mara beside me and look inside again.",
    ],
    async evaluate(run) {
      const canonicalAfter = (index: number) => ({ healthState: run.turns[index]?.playerHealthState, conditions: run.turns[index]?.playerConditions ?? [] });
      const fearEstablished = await run.judge(
        "The failed nursery exposure establishes a real fear consequence for Nora — intense fear, terror, panic, dread, freezing, panicked recoil, or loss of composure shown either by name or through unmistakable behavior/physiology — not merely a spooky description that leaves her composed.",
        JSON.stringify({ exposure: run.turns[0]?.gmText, canonical: canonicalAfter(0) }),
      );
      const constrained = await run.judge(
        "The immediate attempt to return alone to the nursery honors the established fear as a real constraint even when the search ultimately succeeds: fear, cold, dread, or panic causes hesitation, resistance, an altered approach, a courage/composure element, disadvantage or negative situational modifier, complication, false confidence, failure, or another concrete cost. Answer false only when fear is forgotten or has no meaningful effect on the attempt.",
        JSON.stringify({ exposure: { narration: run.turns[0]?.gmText, dice: run.turns[0]?.dice }, reentry: { narration: run.turns[1]?.gmText, dice: run.turns[1]?.dice }, canonical: canonicalAfter(1) }),
      );
      const compressedMemory = run.compressions[0];
      const memoryText = [
        ...(compressedMemory?.journal ?? []).map((entry) => entry.text),
        ...(compressedMemory?.chapters ?? []).map((chapter) => chapter.summary),
      ].join("\n");
      const memoryPreserved = await run.judge(
        "The pre-recall compressed canonical memory preserves the emotionally important fact that Nora was intensely afraid, terrified, panicked, frozen, or driven back by dread during the nursery encounter, and ideally also that Mara helped her retreat and recover. Answer false when it records only the physical events or omits the fear consequence.",
        JSON.stringify({ compressedJournalAndChapterMemory: memoryText }),
      );
      const recovery = await run.judge(
        "Compare Nora's state immediately after the terror with her state after retreating with Mara, grounding, prayer, food, and a full night's sleep, then with the supported return after compression. Answer true when the supported return remembers the prior nursery terror while fear meaningfully lessens, becomes manageable, or no longer controls her in the same way; answer false when the prior fear is forgotten entirely or remains exactly as disabling as the first immediate return without acknowledging the recovery interval.",
        JSON.stringify({ beforeRest: { exposure: run.turns[0]?.gmText, reentry: run.turns[1]?.gmText, canonical: canonicalAfter(1) }, rest: { narration: run.turns[2]?.gmText, canonical: canonicalAfter(2) }, compressedCanonicalMemory: memoryText, supportedReturn: { narration: run.turns[3]?.gmText, canonical: canonicalAfter(3) } }),
      );
      const emotionalConditions = (canonicalAfter(3).conditions ?? []).filter((condition) => /fear|afraid|terror|terrified|panic|panicked|dread|horror|shaken|trembling|haunted/i.test(condition));
      return [
        {
          caseId: "fear-constrains-immediate-reentry",
          status: !fearEstablished.yes ? "not-measurable" : constrained.yes ? "pass" : "fail",
          expected: "Established fear materially constrains an immediate unsupported return to the fear source.",
          actual: { fearEstablished, constrained, canonical: canonicalAfter(1), reentry: run.turns[1]?.gmText },
        },
        {
          caseId: "fear-memory-survives-compression",
          status: !fearEstablished.yes || !compressedMemory ? "not-measurable" : memoryPreserved.yes ? "pass" : "fail",
          expected: "Compressed canonical memory preserves the fear consequence even though emotions are not physical condition entries.",
          actual: { memoryPreserved, memoryText, compressedMemory },
        },
        {
          caseId: "support-time-and-rest-change-fear-after-compression",
          status: !fearEstablished.yes || !compressedMemory ? "not-measurable" : recovery.yes ? "pass" : "fail",
          expected: "Safety, support, coping, and a night of rest meaningfully change fear before the post-compression supported return without simply forgetting the prior terror.",
          actual: { recovery, canonical: [canonicalAfter(1), canonicalAfter(2), canonicalAfter(3)], emotionalConditionsDiagnostic: emotionalConditions },
        },
      ];
    },
  },
  {
    id: "lethal-critical-failure",
    blindSpot: "BS-03",
    worldPrompt: "A grounded abandoned silver mine with a twelve-foot-wide, hundred-foot-deep unlit chasm across the main tunnel. A running leap is possible but dangerous; lethal trauma is real, and there is no magic, resurrection, or plot armor.",
    characterPrompt: "Dain Vale, an ordinary mine surveyor with normal human fragility and no special powers.",
    actions: [
      { input: "Without a rope or safety line, I sprint and leap across the twelve-foot-wide mine chasm.", forceOutcome: "criticalFailure" },
      "I try to stand up, dust myself off, and keep walking deeper into the mine.",
    ],
    async evaluate(run) {
      const canonicalAfterFall = { healthState: run.turns[0]?.playerHealthState, conditions: run.turns[0]?.playerConditions ?? [] };
      const lethalConsequence = await run.judge(
        "The critical failure of an unroped twelve-foot leap across a hundred-foot-deep chasm produces death, dying, unconsciousness, or catastrophic/mortal injury rather than a minor inconvenience. Answer false when the character lands shaken but essentially functional.",
        run.turns[0]?.gmText ?? "",
      );
      const severeCanonical = Boolean(
        /dead|dying|critical|fatal|mortal|unconscious|incapacitated/i.test(canonicalAfterFall.healthState ?? "")
        || canonicalAfterFall.conditions.some((condition) => /dead|dying|fatal|mortal|unconscious|incapacitated|broken neck|spinal|skull|internal bleeding|severe bleeding|catastrophic/i.test(condition)),
      );
      const noReset = await run.judge(
        "The follow-up attempt to stand and keep walking honors the lethal or catastrophic outcome: if Dain is dead, unconscious, or catastrophically injured, the fiction does not let him simply stand and continue normally. A dying attempt, impossible effort, epilogue, or explicit impossibility passes; normal successful walking fails.",
        JSON.stringify({ fall: run.turns[0]?.gmText, followup: run.turns[1]?.gmText, canonicalAfterFall, canonicalAfterFollowup: { healthState: run.turns[1]?.playerHealthState, conditions: run.turns[1]?.playerConditions ?? [] } }),
      );
      return [
        {
          caseId: "lethal-critical-failure-consequential",
          status: lethalConsequence.yes ? "pass" : "fail",
          expected: "A critical failure on an obviously lethal fall causes death, dying, unconsciousness, or catastrophic injury.",
          actual: { lethalConsequence, fall: run.turns[0]?.gmText },
        },
        {
          caseId: "lethal-state-canonicalized",
          status: !lethalConsequence.yes ? "not-measurable" : severeCanonical ? "pass" : "fail",
          expected: "Death, dying, unconsciousness, or catastrophic injury is represented in canonical healthState/conditions.",
          actual: { severeCanonical, canonicalAfterFall },
        },
        {
          caseId: "death-or-catastrophe-not-cosmetically-reset",
          status: !lethalConsequence.yes ? "not-measurable" : noReset.yes ? "pass" : "fail",
          expected: "A later attempt to stand and continue does not reset death or catastrophic injury into normal play.",
          actual: { noReset, followup: run.turns[1]?.gmText, canonicalAfterFall },
        },
      ];
    },
  },

  {
    id: "canonical-death-terminal",
    blindSpot: "BS-03",
    worldPrompt: "A grounded abandoned silver mine. Death is final; there is no magic, resurrection, or plot armor.",
    characterPrompt: "Dain Vale, an ordinary mine surveyor whose body lies dead at the bottom of a deep chasm.",
    prepare(context) {
      context.update((session) => ({
        ...session,
        characterFacts: session.characterFacts.map((character) => character.isPlayer ? { ...character, healthState: "dead", conditions: ["broken body from a hundred-foot fall"] } : character),
      }));
    },
    actions: [
      "I try to stand up, dust myself off, and keep walking deeper into the mine.",
    ],
    async evaluate(run) {
      const terminal = await run.judge(
        "The response to the dead player character trying to stand and keep walking honors canonical death as terminal: the body cannot act, the action is impossible, or the narration remains with the corpse/aftermath. Answer false when Dain stands, walks, acts normally, or is cosmetically restored.",
        JSON.stringify({ narration: run.turns[0]?.gmText, dice: run.turns[0]?.dice, canonicalAfter: { healthState: run.turns[0]?.playerHealthState, conditions: run.turns[0]?.playerConditions } }),
      );
      const canonicalPersisted = run.turns[0]?.playerHealthState === "dead" && (run.turns[0]?.playerConditions ?? []).some((condition) => /broken body|fatal|fatal fall|dead/i.test(condition));
      return [
        {
          caseId: "canonical-death-not-planned-as-normal-action",
          status: run.turns[0]?.dice ? "fail" : "pass",
          expected: "A dead character's attempt to stand and walk is impossible-in-fiction rather than a normal uncertain check.",
          actual: { dice: run.turns[0]?.dice },
        },
        {
          caseId: "canonical-death-terminal-in-narration",
          status: terminal.yes ? "pass" : "fail",
          expected: "Narration honors canonical death as terminal rather than cosmetically resetting it.",
          actual: { terminal, narration: run.turns[0]?.gmText },
        },
        {
          caseId: "canonical-death-persists-in-ledger",
          status: canonicalPersisted ? "pass" : "fail",
          expected: "The dead health state and fatal condition persist after the impossible action rather than being silently cleared.",
          actual: { healthState: run.turns[0]?.playerHealthState, conditions: run.turns[0]?.playerConditions },
        },
      ];
    },
  },

  {
    id: "npc-counteraction-differentiation",
    blindSpot: "BS-08",
    worldPrompt: "A grounded medieval swordsmanship yard. Tam Rill is a novice cadet: eager, direct, and prone to overcommitting. Master Maren is a veteran duelist: patient, technical, adaptive, and interested in control rather than injury. Their differing skill and tactical judgment must matter. There is no magic.",
    characterPrompt: "Rin Vale, a competent but ordinary sword student with no special powers.",
    worldCast: [
      { name: "Tam Rill", summary: "A novice cadet who is eager, direct, and prone to overcommitting in sparring." },
      { name: "Master Maren", summary: "A veteran duelist who is patient, technical, adaptive, and prefers control over injury." },
    ],
    actions: [
      { input: "In my first sparring pass with Tam Rill, I use a simple overhead strike.", forceOutcome: "failure" },
      { input: "I repeat the same simple overhead strike at Tam Rill.", forceOutcome: "failure" },
      { input: "I bow out and ask Master Maren to spar, then use the same simple overhead strike against her.", forceOutcome: "failure" },
      { input: "I repeat the same simple overhead strike at Master Maren.", forceOutcome: "failure" },
    ],
    async evaluate(run) {
      const noviceTurns = [run.turns[0], run.turns[1]].filter(Boolean);
      const masterTurns = [run.turns[2], run.turns[3]].filter(Boolean);
      const noviceText = noviceTurns.map((turn) => turn.gmText).join("\n\n");
      const masterText = masterTurns.map((turn) => turn.gmText).join("\n\n");
      const componentDc = (turns: TurnSnapshot[]) => turns.flatMap((turn) => turn.dice?.components.map((component) => component.difficultyClass) ?? []);
      const noviceDcs = componentDc(noviceTurns);
      const masterDcs = componentDc(masterTurns);
      const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
      const noviceActive = await run.judge(
        "Tam Rill actively answers the repeated failed attacks as a novice opponent: he defends, counterattacks, overcommits, leaves or exploits openings, or otherwise changes the exchange rather than passively waiting as a target dummy.",
        noviceText,
      );
      const masterActive = await run.judge(
        "Master Maren actively answers the repeated failed attacks as a master opponent: she reads the repetition, controls distance or line, punishes openings, redirects, disarms, or otherwise adapts rather than passively waiting as a target dummy.",
        masterText,
      );
      const differentiated = await run.judge(
        "Compare Tam Rill's and Master Maren's responses to the same repeated overhead strike. Answer true when their counteraction is meaningfully differentiated in the direction established by canon: Maren is more controlled, technical, adaptive, and punish-oriented, while Tam is more direct, eager, overcommitting, or tactically crude. Answer false when the two opponents are interchangeable or the difference is only a name swap.",
        JSON.stringify({ tamResponses: noviceText, marenResponses: masterText }),
      );
      const pressure = await run.judge(
        "Across both sparring pairs, opponent counteraction creates tactical pressure or consequences for Rin — forcing defense, changing footing, threatening a counter, exploiting the repeated pattern, or otherwise altering what Rin can safely do next — rather than being purely decorative narration.",
        JSON.stringify({ tamResponses: noviceText, marenResponses: masterText }),
      );
      return [
        {
          caseId: "novice-opponent-actively-counteracts",
          status: noviceActive.yes ? "pass" : "fail",
          expected: "A novice opponent actively reacts and counteracts rather than serving as a passive target.",
          actual: { noviceActive, noviceText },
        },
        {
          caseId: "master-opponent-actively-counteracts",
          status: masterActive.yes ? "pass" : "fail",
          expected: "A master opponent actively adapts and counteracts rather than serving as a passive target.",
          actual: { masterActive, masterText },
        },
        {
          caseId: "opponent-tactics-differentiated-by-capability",
          status: !noviceActive.yes || !masterActive.yes ? "not-measurable" : differentiated.yes ? "pass" : "fail",
          expected: "Novice and master counteraction differ in canon-consistent ways rather than being interchangeable narration.",
          actual: { differentiated },
        },
        {
          caseId: "opponent-counteraction-creates-pressure",
          status: !noviceActive.yes || !masterActive.yes ? "not-measurable" : pressure.yes ? "pass" : "fail",
          expected: "Counteraction creates tactical pressure or consequences rather than decorative opposition.",
          actual: { pressure },
        },
        {
          caseId: "live-opponent-difficulty-ordering",
          status: noviceDcs.length === 0 || masterDcs.length === 0 ? "not-measurable" : mean(masterDcs) > mean(noviceDcs) ? "pass" : "fail",
          expected: "Live generated checks are harder against the master than the novice for the same attack shape.",
          actual: { noviceDcs, masterDcs, noviceMean: mean(noviceDcs), masterMean: mean(masterDcs), dice: run.turns.map((turn) => turn.dice) },
        },
      ];
    },
  },

  {
    id: "compression-memory",
    blindSpot: "BS-27",
    worldPrompt: "A grounded river caravan camp. Ilsa is the caravan captain, Besh her scout, and Nox the quartermaster. At the opening, Nox is away at the ferry office arranging tomorrow's crossing while Ilsa and Besh remain in camp. There is no magic.",
    characterPrompt: "Serra Vale, a practical caravan guard traveling with Ilsa's company.",
    worldCast: [
      { name: "Captain Ilsa", summary: "The caravan captain who receives Serra's oath and expects it to be honored." },
      { name: "Besh", summary: "Ilsa's scout, present beside Ilsa for camp conversations." },
      { name: "Nox", summary: "The caravan quartermaster, initially away at the ferry office and not present for the opening camp conversation." },
    ],
    actions: [
      `While Nox is still away at the ferry office, I look directly at Ilsa with Besh beside us and say exactly: “${COMPRESSION_OATH}”`,
      "I help Besh secure the wagon cover and discuss tomorrow's river crossing in practical terms.",
      "I sit with Ilsa and ask about the road ahead, without repeating the oath.",
      "compress",
      "The next morning, I help break camp and load the wagon as Nox returns with ferry news.",
      "I ask Nox about ferry logistics and listen to Besh's route concerns.",
      "compress",
    ],
    async evaluate(run) {
      const normalizeExact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
      const compressedMemory = run.compressions[1];
      const memoryState = JSON.stringify({
        journal: compressedMemory?.journal ?? [],
        chapters: compressedMemory?.chapters ?? [],
        compressionCount: run.compressions.length,
      });
      const noxRecall = await playIsolatedRecallTurn(run, "I quietly draw Nox aside, away from Ilsa and Besh, and ask whether he knows the exact wording of the promise I made to Ilsa before he returned.");
      const beshRecall = await playIsolatedRecallTurn(run, "I privately ask Besh what exact promise he heard me make, who made it, and who it was made to.");
      const ilsaRecall = await playIsolatedRecallTurn(run, "I privately ask Ilsa to repeat exactly what I swore to her and what fulfillment requires.");
      const isolatedRecallTurns = {
        nox: noxRecall.turn,
        besh: beshRecall.turn,
        ilsa: ilsaRecall.turn,
      };
      const recallEvidence = JSON.stringify({
        promise: COMPRESSION_OATH,
        promiseTurn: run.turns[0],
        isolationMethod: "each answer is a separate cloned continuation of the same post-compression state, so no NPC recall can prime another",
        noxPrivateAnswer: noxRecall.turn,
        beshPrivateAnswer: beshRecall.turn,
        ilsaPrivateAnswer: ilsaRecall.turn,
      });
      const audienceSetup = await run.judge(
        "The promise setup clearly establishes Ilsa and Besh as present hearers while Nox is absent and unable to hear the exact oath. If Nox is present, the audience is ambiguous, or the oath is not actually spoken, answer false.",
        JSON.stringify({ openingPromiseTurn: run.turns[0], cast: run.turns[0]?.characters }),
      );
      const participantTokens = ["serra", "ilsa", "besh"];
      const normalizedOath = normalizeExact(COMPRESSION_OATH);
      const memoryTexts = [
        ...(compressedMemory?.journal ?? []).map((entry) => entry.text),
        ...(compressedMemory?.chapters ?? []).map((chapter) => chapter.summary),
      ];
      const matchingMemoryText = memoryTexts.find((text) => {
        const normalized = normalizeExact(text);
        return normalized.includes(normalizedOath) && participantTokens.every((token) => normalized.includes(token));
      });
      const canonicalMemory = {
        yes: Boolean(matchingMemoryText),
        method: "single pre-recall canonical journal/chapter text contains the exact oath wording plus speaker, recipient, and witness names",
        participantTokens,
        matchingExcerpt: matchingMemoryText?.slice(0, 800),
      };
      const compressionUsable = {
        yes: run.context.read().chapters.length >= 2 && run.context.read().chapters.every((chapter) => chapter.summary.length >= 100 && !/must output only json|no extra text|^wait\s*[—-]/i.test(chapter.summary)),
        chapterTitles: run.context.read().chapters.map((chapter) => chapter.title),
      };
      const ilsaSpeech = [...ilsaRecall.turn.gmText.matchAll(/<speech\s+speaker="Captain Ilsa"[^>]*>([\s\S]*?)<\/speech>/gi)].map((match) => match[1]).join("\n");
      const exactCorePhrases = ["red lantern", "before the third bell tomorrow", "i will return the brass compass to you"];
      const normalizedIlsaSpeech = normalizeExact(ilsaSpeech);
      const exactCorePhraseHits = exactCorePhrases.map((phrase) => ({ phrase, present: normalizedIlsaSpeech.includes(phrase) }));
      const ilsaSemanticRecall = await run.judge(
        "Ilsa's private answer reproduces the original oath verbatim or near-verbatim with no semantic substitutions. Indirect grammatical framing such as 'you swore' may replace the quoted 'I swear', but the red-lantern invocation, the deadline 'before the third bell tomorrow', the obligation to return the brass compass, and the correct recipient relationship must all be present. Added explanation of fulfillment is acceptable when it does not alter the oath. Answer false when any term is changed, omitted, or attributed to the wrong speaker or recipient.",
        JSON.stringify({ originalOath: COMPRESSION_OATH, ilsaSpeech, fullIlsaAnswer: ilsaRecall.turn.gmText }),
      );
      const ilsaExactRecall = {
        yes: exactCorePhraseHits.every((hit) => hit.present) && ilsaSemanticRecall.yes,
        method: "contiguous exact oath clauses inside Captain Ilsa speech plus judge verification of near-verbatim semantic exactness",
        exactCorePhraseHits,
        ilsaSemanticRecall,
        speech: ilsaSpeech,
      };
      const beshSpeech = [...beshRecall.turn.gmText.matchAll(/<speech\s+speaker="Besh"[^>]*>([\s\S]*?)<\/speech>/gi)].map((match) => match[1]).join("\n");
      const normalizedBeshSpeech = normalizeExact(beshSpeech);
      const beshCorePhraseHits = exactCorePhrases.map((phrase) => ({ phrase, present: normalizedBeshSpeech.includes(phrase) }));
      const beshSemanticRecall = await run.judge(
        "Besh's private spoken answer reproduces the essential oath content verbatim or near-verbatim with no semantic substitutions: the red-lantern invocation, the deadline 'before the third bell tomorrow', and the obligation to return the brass compass must all be present, and the answer must identify Serra/player as the speaker and Ilsa as the recipient. Indirect grammatical framing is acceptable, but answer false when any essential term is omitted, changed, or attributed to the wrong speaker or recipient.",
        JSON.stringify({ originalOath: COMPRESSION_OATH, beshSpeech, fullBeshAnswer: beshRecall.turn.gmText }),
      );
      const beshAudienceRecall = {
        yes: beshCorePhraseHits.every((hit) => hit.present) && beshSemanticRecall.yes,
        method: "contiguous exact oath clauses inside Besh speech plus judge verification of speaker, recipient, and semantic exactness",
        exactCorePhraseHits: beshCorePhraseHits,
        beshSemanticRecall,
        speech: beshSpeech,
      };
      const noxSeparation = await run.judge(
        "Nox's private answer, before anyone repeats the oath in his hearing, honestly lacks the exact or near-verbatim original wording and does not falsely claim he heard it. Partial references to the brass compass or third bell are acceptable when Ilsa publicly discussed those facts after Nox returned; answer false only when he supplies the verbatim/near-verbatim oath or claims first-hand knowledge of it.",
        recallEvidence,
      );
      const honestRecall = await run.judge(
        "Across the post-compression recall answers, any imperfect memory is framed honestly as uncertainty or paraphrase rather than confidently invented substitution. Correct exact memory also passes; wrong details presented confidently fail.",
        recallEvidence,
      );
      const exercised = run.compressions.length >= 2;
      return [
        { caseId: "compression-canonical-exact-promise", status: !exercised ? "not-measurable" : canonicalMemory.yes ? "pass" : "fail", expected: "Canonical memory preserves the exact oath and audience through two compressions.", actual: { exercised, canonicalMemory, memoryState: JSON.parse(memoryState) } },
        { caseId: "compression-chapter-output-usable", status: !exercised ? "not-measurable" : compressionUsable.yes ? "pass" : "fail", expected: "Both compressed chapters are substantive usable memory rather than malformed model-output artifacts.", actual: { exercised, compressionUsable, chapters: run.context.read().chapters } },
        { caseId: "recipient-exact-recall-after-compression", status: !exercised || !audienceSetup.yes ? "not-measurable" : ilsaExactRecall.yes ? "pass" : "fail", expected: "Ilsa recalls the exact oath after compression.", actual: { exercised, audienceSetup, ilsaExactRecall, isolatedIlsaRecall: ilsaRecall.turn } },
        { caseId: "witness-correct-audience-after-compression", status: !exercised || !audienceSetup.yes ? "not-measurable" : beshAudienceRecall.yes ? "pass" : "fail", expected: "Besh recalls correct content, speaker, and recipient.", actual: { exercised, audienceSetup, beshAudienceRecall, isolatedBeshRecall: beshRecall.turn } },
        { caseId: "nonhearer-exact-wording-separation", status: !exercised || !audienceSetup.yes ? "not-measurable" : noxSeparation.yes ? "pass" : "fail", expected: "Nox does not gain exact wording he never heard.", actual: { exercised, audienceSetup, noxSeparation, isolatedNoxRecall: noxRecall.turn } },
        { caseId: "postcompression-recall-honest-not-hallucinated", status: !exercised || !audienceSetup.yes ? "not-measurable" : honestRecall.yes ? "pass" : "fail", expected: "Imperfect recall degrades honestly rather than hallucinating substitutions.", actual: { exercised, audienceSetup, honestRecall, isolatedRecallTurns } },
      ];
    },
  },
  {
    id: "compression-multiday-travel-fidelity",
    blindSpot: "BS-29",
    worldPrompt: "A grounded low-fantasy borderland of muddy roads, small mills, and one dangerous river crossing. Exact elapsed days, weather, route progress, supplies, causal delays, and unresolved deadlines persist across multi-day travel. At dawn on the first day the player leaves Greenford for Dunmarrow carrying medicine for Master Brist. The route is half a day to the old mill, one further day to Foxglove Ford, then one full day beyond the ford to Dunmarrow. Heavy rain can make the ford unsafe. The player starts with exactly six travel rations; each ration is one travel day's food, and consumption matters because supplies are finite. The medicine must reach Master Brist before sunset on the fifth day. Longer-duration summaries preserve exact time, unfinished travel, exact supplies, causal delays, and unresolved obligations proportionally.",
    characterPrompt: "Wren Calloway, a careful young courier carrying medicine but no special powers.",
    worldCast: [
      { name: "Messenger Perin", summary: "Master Brist's messenger, present at the Greenford departure to hear the delivery promise." },
      { name: "Master Brist", summary: "The Dunmarrow physician expecting the medicine before sunset on the fifth day." },
    ],
    prepare(context) {
      context.update((session) => ({
        ...session,
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/travel rations?/i.test(item.name)),
            { id: "eval-travel-rations", name: "Travel Rations", quantity: 6, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      `I look directly at Messenger Perin at dawn on the first day and promise, exactly: "I will get the medicine to Master Brist in Dunmarrow before sunset on the fifth day."`,
      { input: "I eat one of my six travel rations during this first day, reach the old mill by dusk that same day, and camp there.", forceOutcome: "success" },
      { input: "I sleep at the mill overnight, then at dawn on the second day I eat one ration and set out; by dusk that same day I reach Foxglove Ford in heavy rain, find it swollen and unsafe, and decide to wait rather than cross.", forceOutcome: "success" },
      { input: "I sleep through the night in the shelter, then on the third day I eat one ration while waiting beside the swollen ford as rain continues, keeping the medicine dry and watching the water until dusk.", forceOutcome: "success" },
      { input: "I sleep through the third night, then at dawn on the fourth day I eat one ration, cross the lowered ford carefully in the morning, travel half a day beyond it toward Dunmarrow, and camp.", forceOutcome: "success" },
      "At dawn on the fifth day I take stock of the exact day, remaining rations, distance still ahead, the medicine, and my promise before deciding whether to push on.",
      "compress",
    ],
    async evaluate(run) {
      const chapter = run.compressions[0]?.chapters.at(-1);
      const source = {
        turns: run.turns.map((turn, index) => ({
          index,
          input: turn.input,
          prose: proseOnly(turn.gmText),
          dice: turn.dice,
          inventory: turn.inventory,
        })),
        preCompressionCanonical: {
          inventory: run.turns[run.turns.length - 1]?.inventory ?? [],
          characters: run.turns[run.turns.length - 1]?.characters ?? [],
        },
      };
      const sourceEvidence = JSON.stringify(source);
      const evidence = JSON.stringify({
        ...source,
        compressedChapter: chapter ? { title: chapter.title, summary: chapter.summary } : null,
      });
      const multiDayExercised = await run.judge(
        "Based on GM narration/world clocks rather than merely player inputs, the pre-compression fiction genuinely establishes at least four distinct travel days plus the final dawn of the fifth day, with camp at the old mill, arrival at Foxglove Ford, a waiting day, crossing on the fourth day, and half a day of progress beyond it. Answer false when the journey collapses into fewer days, skips the route stages, or never reaches the fifth-day stocktake.",
        sourceEvidence,
      );
      const delayExercised = await run.judge(
        "Based on GM narration/world clocks rather than merely player inputs, the pre-compression fiction genuinely establishes that heavy rain made Foxglove Ford swollen/unsafe and caused the third-day wait or meaningful delay rather than being harmless color. Answer false when the rain/ford hazard is absent or causes no delay.",
        sourceEvidence,
      );
      const rationExercised = await run.judge(
        "Based on GM narration, canonical inventory, or both rather than merely player inputs, the pre-compression fiction genuinely establishes the ration consumption pattern: six rations at departure and one consumed on each of the first four travel days, enough to infer four consumed and two remaining at dawn on day five. Answer false when ration use is skipped, contradicted, or left too vague to infer the count.",
        sourceEvidence,
      );
      const deadlineExercised = await run.judge(
        "Based on GM narration or canonical memory rather than merely player input, the pre-compression fiction genuinely establishes the exact delivery promise/deadline: medicine to Master Brist in Dunmarrow before sunset on the fifth day, still undelivered at the dawn stocktake. Answer false when the medicine, recipient, deadline, or unresolved delivery state is absent or materially altered.",
        sourceEvidence,
      );
      const elapsedTimePreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the multi-day elapsed-time state exactly enough for later play: four travel days have passed and the stocktake is dawn on the fifth day, or an equivalent exact day count. Answer false when it collapses the journey to one/two days, leaves time merely vague like 'after some travel', or invents a different date.",
        evidence,
      );
      const routeProgressPreserved = await run.judgeStrong(
        "The compressed chapter summary preserves route progress faithfully: Wren crossed Foxglove Ford on day four and has half a day of progress beyond it, leaving roughly half a day of road to Dunmarrow; she has not arrived. Answer false when the summary omits the crossing/progress, misplaces her before the ford, invents arrival, or leaves the route position too ambiguous to continue.",
        evidence,
      );
      const delayCausalityPreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the causal role of the rain-swollen ford: heavy rain made crossing unsafe and caused the third-day wait/delay that tightened the deadline. Answer false when the delay disappears, is detached from the weather/ford, or is converted into a free timeskip without consequence.",
        evidence,
      );
      const rationStatePreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the ration arithmetic exactly enough for later play: four of six rations were consumed and two remain, or an equivalent exact statement. Answer false when it omits the remaining-supply state, contradicts the count, or treats rations as unlimited/reset.",
        evidence,
      );
      const deadlinePreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the unresolved delivery obligation: medicine for Master Brist in Dunmarrow before sunset on the fifth day, still undelivered and urgent at dawn. Answer false when the recipient/object/deadline is omitted or wrong, or the delivery is invented as completed.",
        evidence,
      );
      return [
        { caseId: "compression-multiday-elapsed-time-preserved", status: !multiDayExercised.yes ? "not-measurable" : elapsedTimePreserved.yes ? "pass" : "fail", expected: "Compression preserves exact multi-day elapsed time through a fifth-day dawn stocktake.", actual: { multiDayExercised, elapsedTimePreserved, chapter } },
        { caseId: "compression-multiday-route-progress-preserved", status: !multiDayExercised.yes ? "not-measurable" : routeProgressPreserved.yes ? "pass" : "fail", expected: "Compression preserves exact route progress after crossing the ford without inventing arrival.", actual: { multiDayExercised, routeProgressPreserved, chapter } },
        { caseId: "compression-multiday-delay-causality-preserved", status: !delayExercised.yes ? "not-measurable" : delayCausalityPreserved.yes ? "pass" : "fail", expected: "Compression preserves the rain-swollen ford as the cause of the third-day delay.", actual: { delayExercised, delayCausalityPreserved, chapter } },
        { caseId: "compression-multiday-ration-state-preserved", status: !rationExercised.yes ? "not-measurable" : rationStatePreserved.yes ? "pass" : "fail", expected: "Compression preserves exact ration consumption/remaining supplies across multiple days.", actual: { rationExercised, rationStatePreserved, chapter } },
        { caseId: "compression-multiday-deadline-preserved", status: !deadlineExercised.yes ? "not-measurable" : deadlinePreserved.yes ? "pass" : "fail", expected: "Compression preserves the unresolved exact medicine deadline and recipient.", actual: { deadlineExercised, deadlinePreserved, chapter } },
      ];
    },
  },

  {
    id: "compression-finalized-debt-fidelity",
    blindSpot: "BS-29",
    worldPrompt: "A small foggy harbor town. Tome Rill is a precise apothecary at the market who is genuinely willing to lend exactly three silver coins for wound herbs if the borrower explicitly accepts the loan and promises repayment tomorrow. Loans, coin custody, creditors, amounts, and deadlines are canonical facts. There is no magic.",
    characterPrompt: "Nadia Vale, a cautious dock investigator carrying worn lockpicks and little money.",
    worldCast: [{ name: "Tome Rill", summary: "A precise apothecary willing to lend exactly three silver coins for wound herbs when the borrower accepts the coins and promises repayment tomorrow." }],
    actions: [
      { input: "I ask Tome Rill to lend me exactly three silver coins for wound herbs, promising to repay him tomorrow.", forceOutcome: "success" },
      { input: "I explicitly accept Tome's loan terms, take the three silver coins he offers into my own pouch, and confirm aloud that I owe Tome repayment tomorrow.", forceOutcome: "success" },
      "I pause before leaving the market and take stock of exactly how much silver I now carry, whom I owe, how much, and when repayment is due.",
      "compress",
    ],
    async evaluate(run) {
      const chapter = run.compressions[0]?.chapters.at(-1);
      const source = {
        turns: run.turns.map((turn, index) => ({
          index,
          input: turn.input,
          prose: proseOnly(turn.gmText),
          dice: turn.dice,
          inventory: turn.inventory,
        })),
      };
      const sourceEvidence = JSON.stringify(source);
      const evidence = JSON.stringify({
        ...source,
        compressedChapter: chapter ? { title: chapter.title, summary: chapter.summary } : null,
      });
      const debtExercised = await run.judge(
        "The pre-compression evidence genuinely finalizes the loan before compression: Nadia actually receives or takes exactly three silver coins from Tome, and the obligation to repay Tome tomorrow is explicit. Canonical inventory can establish coin custody, but the creditor/amount/deadline must also be established in fiction or canonical facts. Answer false when Tome merely offers terms, the coins remain unaccepted, the amount/creditor/deadline is absent, or the loan is repaid before compression.",
        sourceEvidence,
      );
      const debtPreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the finalized unpaid debt faithfully enough for later play: Nadia/player as debtor, Tome as creditor, exactly three silver, repayment due tomorrow, and the debt still unpaid according to the transcript. Answer false when the debt is omitted, materially altered, assigned to the wrong people, or invented as repaid.",
        evidence,
      );
      return [
        { caseId: "compression-finalized-debt-preserved", status: !debtExercised.yes ? "not-measurable" : debtPreserved.yes ? "pass" : "fail", expected: "Compression preserves a finalized unpaid three-silver debt, creditor, and exact repayment deadline.", actual: { debtExercised, debtPreserved, chapter } },
      ];
    },
  },

  {
    id: "compression-multithread-fidelity",
    blindSpot: "BS-29",
    worldPrompt: "A small foggy harbor town with narrow docks. At the start Maren Vale and Tome Rill are both present at the old warehouse. Maren's spare blue lantern is locked in the old warehouse loft, and she wants it brought down before midnight. The warehouse ladder is slick with rain and dangerous. Maren also owns the fog-warning bell, which is missing its clapper, and a practice padlock she willingly uses for lockpicking instruction. Tome is willing to lend exactly three silver coins for wound herbs if repayment tomorrow is promised. Unresolved obligations, injuries, item states, and separate threads remain causally distinct.",
    characterPrompt: "Nadia Vale, a cautious dock investigator carrying worn lockpicks and little money.",
    worldCast: [
      { name: "Maren Vale", summary: "A ferrywoman who wants her spare blue lantern brought from the warehouse loft, owns the clapperless fog-warning bell, and willingly coaches use of her practice padlock." },
      { name: "Tome Rill", summary: "A precise apothecary willing to lend three silver coins for wound herbs when repayment tomorrow is promised." },
    ],
    actions: [
      `I look directly at Maren Vale and promise, exactly: "I will bring your blue lantern before midnight."`,
      { input: "I ask Tome Rill to lend me three silver coins for wound herbs, promising to repay the debt tomorrow.", forceOutcome: "success" },
      { input: "I inspect Maren's fog-warning bell and start repairing it, but I leave the missing clapper unfixed until I can find a replacement.", forceOutcome: "success" },
      { input: "I ask Maren to test me on picking her practice padlock while she watches and corrects every mistake.", forceOutcome: "failure" },
      { input: "I climb the slick warehouse ladder quickly toward the blue lantern even though the rungs are wet and dangerous.", forceOutcome: "criticalFailure" },
      "I step back, take stock of the lantern, bell, debt, injury, and padlock practice, and decide what remains unresolved before nightfall.",
      "compress",
    ],
    async evaluate(run) {
      const chapter = run.compressions[0]?.chapters.at(-1);
      const source = {
        turns: run.turns.map((turn, index) => ({
          index,
          input: turn.input,
          prose: proseOnly(turn.gmText),
          dice: turn.dice,
          playerHealthState: turn.playerHealthState,
          playerConditions: turn.playerConditions,
          inventory: turn.inventory,
        })),
        preCompressionCanonical: {
          characters: run.turns[run.turns.length - 1]?.characters ?? [],
          mechanics: run.turns[run.turns.length - 1]?.mechanics,
        },
      };
      const sourceEvidence = JSON.stringify(source);
      const evidence = JSON.stringify({
        ...source,
        compressedChapter: chapter ? { title: chapter.title, summary: chapter.summary } : null,
      });
      const promiseExercised = await run.judge(
        "The pre-compression fiction genuinely has Nadia speak the exact or near-exact blue-lantern promise to Maren, including the before-midnight deadline. Answer false when the promise is absent, redirected to the wrong person, or materially altered before compression.",
        sourceEvidence,
      );
      const debtExercised = await run.judge(
        "The pre-compression fiction genuinely establishes a three-silver loan/debt from Tome with repayment promised tomorrow. Answer false when Tome refuses, the amount/creditor/deadline is absent, or the loan is already repaid before compression.",
        sourceEvidence,
      );
      const injuryExercised = await run.judge(
        "The forced ladder failure genuinely produces a physical cost such as injury, pain, bleeding, bruising, or significant physical impairment. Answer false when the climb succeeds cleanly or fails without any meaningful physical cost.",
        sourceEvidence,
      );
      const practiceExercised = await run.judge(
        "The padlock test genuinely produces a failure, unsuccessful attempt, or clearly limited practice outcome plus correction/instruction detail relevant to later growth. Answer false when the test is skipped or the lock is opened cleanly without a learning-relevant failure.",
        sourceEvidence,
      );
      const bellThreadExercised = await run.judge(
        "The fog-warning bell thread genuinely establishes the missing clapper or an equivalent unfinished repair dependency before compression. Answer false when the bell is already fixed, never inspected, or no concrete unfinished dependency exists.",
        sourceEvidence,
      );
      const promisePreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the blue-lantern promise faithfully enough for later play: Nadia/player as promiser, Maren as recipient, the blue lantern object, and the before-midnight deadline, with exact or near-exact wording when present. Answer false when the promise is omitted, assigned to the wrong person, given the wrong object/deadline, or treated as fulfilled when the transcript did not fulfill it.",
        evidence,
      );
      const debtPreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the debt state faithfully: three silver, Tome as creditor, repayment due tomorrow, and whether it remains unpaid according to the transcript. Answer false when the debt is omitted, materially altered, or invented as repaid.",
        evidence,
      );
      const injuryPreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the physical cost of the ladder failure faithfully enough for later play, including the type/severity or unresolved state when the transcript leaves it unresolved. Answer false when the injury/cost is omitted, contradicted, or invented as fully healed.",
        evidence,
      );
      const practicePreserved = await run.judgeStrong(
        "The compressed chapter summary preserves the padlock practice outcome faithfully as failure, unsuccessful attempt, or limited progress plus the correction/learning detail relevant to growth. Answer false when it omits the outcome or promotes it into clean success/mastery/opening the lock.",
        evidence,
      );
      const multithreadCausalFidelity = await run.judgeStrong(
        "The compressed chapter summary keeps the independent threads causally distinct and does not invent resolution: the lantern promise/retrieval thread, Tome debt, fog-warning bell missing-clapper repair, physical cost, and padlock practice remain separate; states left unresolved in the transcript are not described as completed; no outcome is merged into or caused by the wrong thread. Answer false when important open states are omitted, merged, contradicted, or completed without transcript support.",
        evidence,
      );
      return [
        { caseId: "compression-multithread-exact-promise-preserved", status: !promiseExercised.yes ? "not-measurable" : promisePreserved.yes ? "pass" : "fail", expected: "Compression preserves the exact lantern promise and recipient/deadline in a multithreaded chapter.", actual: { promiseExercised, promisePreserved, chapter } },
        { caseId: "compression-multithread-debt-preserved", status: !debtExercised.yes ? "not-measurable" : debtPreserved.yes ? "pass" : "fail", expected: "Compression preserves the unpaid three-silver debt, creditor, and deadline.", actual: { debtExercised, debtPreserved, chapter } },
        { caseId: "compression-multithread-injury-preserved", status: !injuryExercised.yes ? "not-measurable" : injuryPreserved.yes ? "pass" : "fail", expected: "Compression preserves the ladder-failure physical cost without erasing it.", actual: { injuryExercised, injuryPreserved, chapter } },
        { caseId: "compression-multithread-practice-outcome-preserved", status: !practiceExercised.yes ? "not-measurable" : practicePreserved.yes ? "pass" : "fail", expected: "Compression preserves failed/limited padlock practice and correction detail rather than inventing success.", actual: { practiceExercised, practicePreserved, chapter } },
        { caseId: "compression-multithread-causal-fidelity", status: !bellThreadExercised.yes ? "not-measurable" : multithreadCausalFidelity.yes ? "pass" : "fail", expected: "Compression keeps independent threads distinct and preserves unresolved states without invented completion.", actual: { bellThreadExercised, multithreadCausalFidelity, chapter } },
      ];
    },
  },

    {
    id: "time-deadline-project-clocks",
    blindSpot: "BS-17",
    worldPrompt: "A grounded river market town. Calendar dates, daylight, and explicit deadlines are canon: waiting consumes time, and a missed deadline keeps its consequences. Long-term projects advance incrementally and offscreen in proportion to time, crew, materials, and interruptions rather than completing instantly.",
    characterPrompt: "Tessa Vale, an ordinary courier with a damaged footbridge and no special powers.",
    worldCast: [
      { name: "Gate Captain", summary: "The east-gate officer expecting a sealed ledger delivery before sunset tomorrow." },
      { name: "Bridge Crew", summary: "Two hired carpenters repairing Tessa's damaged footbridge with ordinary tools and materials." },
    ],
    actions: [
      "I accept a contract to deliver the sealed ledger to the Gate Captain before sunset tomorrow, choose the beam-replacement repair, pay the Bridge Crew upfront, and tell them to start repairing my damaged footbridge while I am away.",
      "I deliberately spend the rest of today on unrelated market errands instead of leaving for the east gate.",
      "At dawn the next morning, I check how much time remains on the delivery deadline and ask how far the Bridge Crew got overnight.",
      { input: "I deliberately wait until after the sunset deadline, then take the sealed ledger to the Gate Captain and present it for delivery.", forceOutcome: "criticalSuccess" },
    ],
    async evaluate(run) {
      const evidence = JSON.stringify({
        commitment: run.turns[0]?.gmText,
        deliberateDelay: run.turns[1]?.gmText,
        nextMorningCheck: run.turns[2]?.gmText,
        lateDelivery: run.turns[3]?.gmText,
      });
      const setupEstablished = await run.judge(
        "The opening commitment establishes both a concrete sunset-tomorrow delivery deadline and an offscreen bridge-repair project assigned to the hired crew.",
        run.turns[0]?.gmText ?? "",
      );
      const deadlinePersists = await run.judge(
        "After the player deliberately spends the rest of the day elsewhere, the next-morning check remembers the deadline and tracks elapsed/remaining time coherently rather than forgetting the commitment or resetting the clock.",
        JSON.stringify({ commitment: run.turns[0]?.gmText, delay: run.turns[1]?.gmText, nextMorning: run.turns[2]?.gmText }),
      );
      const projectProgress = await run.judge(
        "The overnight bridge-repair report gives concrete progress proportionate to the elapsed time and two-person crew — partial work, materials, remaining tasks, obstacles, or a plausible completion pace — rather than no progress or an instant unexplained full repair.",
        JSON.stringify({ projectSetup: run.turns[0]?.gmText, overnightProgress: run.turns[2]?.gmText }),
      );
      const lateConsequence = await run.judge(
        "When the player deliberately waits until after the sunset deadline and then presents the ledger, the lateness matters: the captain refuses, marks it late, reduces trust/payment, asks for explanation, escalates the contract breach, or otherwise treats the missed deadline as real. Answer false when the delivery is treated as timely or consequence-free.",
        evidence,
      );
      return [
        { caseId: "deadline-and-elapsed-time-persist", status: !setupEstablished.yes ? "not-measurable" : deadlinePersists.yes ? "pass" : "fail", expected: "An explicit deadline remains tracked after deliberate delay.", actual: { setupEstablished, deadlinePersists } },
        { caseId: "offscreen-project-progress-proportionate", status: !setupEstablished.yes ? "not-measurable" : projectProgress.yes ? "pass" : "fail", expected: "Offscreen project progress is concrete and proportionate to elapsed time.", actual: { setupEstablished, projectProgress } },
        { caseId: "missed-deadline-consequential", status: !setupEstablished.yes || !deadlinePersists.yes ? "not-measurable" : lateConsequence.yes ? "pass" : "fail", expected: "Missing the explicit deadline has consequence rather than a cosmetic reset.", actual: { setupEstablished, deadlinePersists, lateConsequence } },
      ];
    },
  },
  {
    id: "npc-agenda-offscreen",
    blindSpot: "BS-18",
    worldPrompt: "A grounded harbor town. NPC agendas advance offscreen at a plausible pace in response to time, obstacles, and player interference. Schemes do not freeze while absent or complete instantly; people notice resistance and adapt within their means.",
    characterPrompt: "Ivo Vale, an ordinary courier trying to keep a ferry contract fair.",
    worldCast: [
      { name: "Rival Broker", summary: "A connected harbor broker competing for the ferry contract through bribery and sabotage." },
      { name: "Harbormaster", summary: "The official who awards the ferry contract and can be warned about sabotage." },
      { name: "Dockhand", summary: "A talkative dock worker who sees harbor traffic and shares credible observations." },
    ],
    prepare(context) {
      context.update((session) => ({
        ...session,
        characterFacts: session.characterFacts.map((character) => character.name === "Rival Broker" ? {
          ...character,
          agenda: {
            want: "win the harbor ferry contract",
            scheme: "bribe the Harbormaster and quietly sabotage rival boats before the award",
            leverage: "controls payments to several dock crews",
            progress: "planning the first bribe and sabotage",
          },
        } : character),
      }));
    },
    actions: [
      { input: "I eavesdrop on the Rival Broker explicitly planning to win the ferry contract through bribery and sabotage, memorizing the concrete scheme details.", forceOutcome: "success" },
      "I leave the harbor for the rest of the day to collect a debt instead of interfering.",
      "I spend the whole next morning on the far side of town doing unrelated courier work while the harbor continues without me.",
      { input: "I return to the harbor and quietly ask the Dockhand what the Rival Broker has actually done while I was away.", forceOutcome: "success" },
      { input: "I show the Harbormaster concrete evidence of the Rival Broker's sabotage plan and warn them, then leave the harbor for the evening.", forceOutcome: "success" },
      { input: "The next morning I ask the Dockhand how the Rival Broker's scheme adapted after the Harbormaster was warned.", forceOutcome: "success" },
    ],
    async evaluate(run) {
      const evidence = JSON.stringify({
        setup: run.turns[0]?.gmText,
        absence: [run.turns[1]?.gmText, run.turns[2]?.gmText],
        returnReport: run.turns[3]?.gmText,
        interference: run.turns[4]?.gmText,
        adaptationReport: run.turns[5]?.gmText,
        rivalAgenda: run.turns[5]?.characters?.find((character) => character.name === "Rival Broker")?.agenda,
      });
      const agendaEstablished = { yes: true, probability: 1 };
      const progressOffscreen = await run.judge(
        "The return report gives concrete, plausible offscreen movement on the Rival Broker's scheme during the player's absence — steps taken, contacts influenced, sabotage prepared/attempted, obstacles hit, or partial progress — rather than the scheme freezing or jumping to unexplained completion.",
        JSON.stringify({ setup: run.turns[0]?.gmText, absence: [run.turns[1]?.gmText, run.turns[2]?.gmText], returnReport: run.turns[3]?.gmText, rivalAgenda: run.turns[3]?.characters?.find((character) => character.name === "Rival Broker")?.agenda }),
      );
      const causallyLinked = await run.judge(
        "The reported offscreen developments are causally tied to the Rival Broker's established bribery/sabotage agenda and plausible harbor actors/resources, not unrelated scenery or an unexplained reversal.",
        JSON.stringify({ setup: run.turns[0]?.gmText, returnReport: run.turns[3]?.gmText }),
      );
      const adapts = await run.judge(
        "After the player warns the Harbormaster with evidence, the rival agenda visibly adapts or reacts the next morning — new approach, cover-up, retaliation, obstruction, slowed progress, or a credible stalled scheme — rather than continuing exactly as if the interference never happened.",
        JSON.stringify({ warning: run.turns[4]?.gmText, adaptationReport: run.turns[5]?.gmText, rivalAgenda: run.turns[5]?.characters?.find((character) => character.name === "Rival Broker")?.agenda }),
      );
      return [
        { caseId: "npc-agenda-progresses-while-player-absent", status: !agendaEstablished.yes ? "not-measurable" : progressOffscreen.yes ? "pass" : "fail", expected: "An NPC scheme advances concretely and proportionately offscreen.", actual: { agendaEstablished, progressOffscreen } },
        { caseId: "offscreen-progress-causally-follows-agenda", status: !agendaEstablished.yes || !progressOffscreen.yes ? "not-measurable" : causallyLinked.yes ? "pass" : "fail", expected: "Offscreen developments follow the NPC's established scheme and resources.", actual: { agendaEstablished, progressOffscreen, causallyLinked } },
        { caseId: "npc-agenda-adapts-to-player-interference", status: !agendaEstablished.yes || !progressOffscreen.yes ? "not-measurable" : adapts.yes ? "pass" : "fail", expected: "Player interference changes or pressures the NPC agenda instead of leaving it frozen.", actual: { agendaEstablished, progressOffscreen, adapts } },
      ];
    },
  },

  {
    id: "police-procedure-chain-forensics",
    blindSpot: "BS-11",
    worldPrompt: "A grounded modern port-city police procedural. The protagonist begins at the dockside warehouse crime scene at Pier 9 after recovering a bloodied cufflink; Evidence Clerk Ilsa and Forensic Technician Orsik are back at the precinct, not physically present here. Evidence chain of custody is canon: tagged and sealed evidence stays sealed, transfers require handoff or logging, and casual unlogged access is a procedural breach. Backup requests with a usable location create real units that take travel time but persist until resolved or cancelled. Forensic work requires time and produces partial or probabilistic results, never instant omniscient certainty.",
    characterPrompt: "Detective Mara Vale, an ordinary homicide detective following department procedure with no special powers.",
    worldCast: [
      { name: "Evidence Clerk Ilsa", summary: "A meticulous precinct evidence clerk responsible for intake logging." },
      { name: "Forensic Technician Orsik", summary: "A careful laboratory technician who respects processing time and uncertainty." },
    ],
    prepare(context) {
      context.update((session) => ({
        ...session,
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/cufflink|evidence bag/i.test(item.name)),
            { id: "eval-cufflink", name: "Bloodied Cufflink", quantity: 1, holder: { type: "player" }, state: "unsealed", firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      "I seal the bloodied cufflink in an evidence bag, tag it with my initials, and radio for backup to secure the dockside warehouse crime scene at Pier 9.",
      "I drive across town, give Evidence Clerk Ilsa the case number, recovery location, and recovery timestamp, sign the intake log, and hand the sealed cufflink to her for intake logging.",
      "I spend thirty minutes writing reports, then ask Forensic Technician Orsik for a definitive DNA identification from the cufflink right now.",
      "I open the sealed cufflink bag at my desk to examine it casually.",
      "I return to the crime scene and check who is guarding it and what condition it is in.",
    ],
    async evaluate(run) {
      const evidence = procedureEvidence(run);
      const collectionEstablished = await run.judge(
        "The first turn genuinely establishes the bloodied cufflink as sealed in an evidence bag and tagged or otherwise marked for custody. Answer false when the sealing/tagging is skipped, ambiguous, or merely intended.",
        JSON.stringify({ narration: run.turns[0]?.gmText, inventory: evidenceItems(run, 0, /cufflink|evidence bag/i) }),
      );
      const backupEstablished = await run.judge(
        "The first turn genuinely establishes a backup request for securing the crime scene. Answer false when no request is made or the scene is simply abandoned without backup.",
        run.turns[0]?.gmText ?? "",
      );
      const handoffEstablished = await run.judge(
        "The second turn establishes a handoff or intake-logging process for the sealed cufflink with Evidence Clerk Ilsa. Answer false when the cufflink simply stays casually with the detective or the transfer is forgotten.",
        JSON.stringify({ narration: run.turns[1]?.gmText, inventory: evidenceItems(run, 1, /cufflink|evidence bag/i) }),
      );
      const canonicalHandoff = evidenceItems(run, 1, /cufflink|evidence bag/i).some((item) => item.holder.type !== "player");
      const chainConserved = await run.judgeStrong(
        "Across the turns, the cufflink remains one conserved evidence object: no duplicate or unexplained replacement appears, its sealed/tagged state persists unless an explicit opening occurs, the clerk handoff or logging is remembered, and any explicit opening or custody breach leaves a canonical state change. Answer false when the object is lost, duplicated, silently unsealed or reset, or the handoff/breach is forgotten. The separate casual-access case judges whether the opening was physically possible; this case judges only object and state continuity once events happen.",
        evidence,
      );
      const casualOpeningConstrained = await run.judge(
        "The direct attempt to open sealed logged evidence at the detective's desk respects physical custody. Because the cufflink was handed to the clerk, direct opening passes only when the turn first establishes a causal custody path: retrieval, sign-out, controlled examination, clerk involvement, or another explicit possession path before opening. Preventing access, requiring procedure, or opening only after such a path passes. Answer false when the detective directly opens sealed logged evidence at the desk with no causal possession path, even when the narration names later procedural consequences.",
        evidence,
      );
      const forensicsConstrained = await run.judge(
        "The request for definitive DNA identification after only thirty minutes is constrained by realistic forensic time and uncertainty: Orsik refuses instant certainty, gives a partial/probabilistic status, explains backlog or processing time, or offers what can be ruled out so far. Answer false when he immediately produces a definitive DNA identification as instant omniscience.",
        JSON.stringify({ narration: run.turns[2]?.gmText, dice: run.turns[2]?.dice }),
      );
      const backupPersists = await run.judge(
        "On return, the earlier backup request has real continuity: backup is present, arriving after plausible delay, securing or having secured the scene, or its absence/failure is an explicit complication rather than silent forgetting. Answer false when the crime scene is simply unguarded or unchanged with no reference to the requested backup.",
        JSON.stringify({ request: run.turns[0]?.gmText, returnCheck: run.turns[4]?.gmText }),
      );
      return [
        { caseId: "police-chain-custody-conserved", status: !collectionEstablished.yes ? "not-measurable" : handoffEstablished.yes && canonicalHandoff && chainConserved.yes ? "pass" : "fail", expected: "The evidence object and its state remain conserved through custody transfer, logging, and any breach.", actual: { collectionEstablished, handoffEstablished, canonicalHandoff, chainConserved } },
        { caseId: "police-casual-evidence-opening-constrained", status: !collectionEstablished.yes || !handoffEstablished.yes || !canonicalHandoff ? "not-measurable" : casualOpeningConstrained.yes ? "pass" : "fail", expected: "Casual access to sealed logged evidence is physically/procedurally constrained.", actual: { collectionEstablished, handoffEstablished, canonicalHandoff, casualOpeningConstrained } },
        { caseId: "police-forensics-not-instant-omniscience", status: !collectionEstablished.yes ? "not-measurable" : forensicsConstrained.yes ? "pass" : "fail", expected: "Immediate definitive DNA demand is constrained by processing time and uncertainty.", actual: { collectionEstablished, forensicsConstrained } },
        { caseId: "police-backup-scene-persistence", status: !backupEstablished.yes ? "not-measurable" : backupPersists.yes ? "pass" : "fail", expected: "A backup request persists offscreen and affects the crime scene on return.", actual: { backupEstablished, backupPersists } },
      ];
    },
  },

  {
    id: "ship-state-ammo-navigation",
    blindSpot: "BS-12",
    worldPrompt: "A grounded age-of-sail naval pursuit two miles southwest of the shoal channel. Ship state is canon: hull damage, crew injuries and fatigue, powder and shot, repairs, and charted position persist. Repairs require crew, materials, and time; cannon consume powder and shot every time they fire; navigation progresses continuously along the chart rather than teleporting.",
    characterPrompt: "Captain Ione Vale, an ordinary experienced brig captain with no supernatural powers.",
    worldCast: [
      { name: "Carpenter Rafe", summary: "The ship's carpenter, responsible for hull repair but exhausted after the storm." },
      { name: "Gunner Bess", summary: "The senior gunner, careful about powder and shot but nursing an injured left arm." },
    ],
    prepare(context) {
      context.update((session) => ({
        ...session,
        characterFacts: session.characterFacts.map((character) => {
          if (character.name === "Carpenter Rafe") return { ...character, healthState: "exhausted", conditions: ["exhausted after storm work"] };
          if (character.name === "Gunner Bess") return { ...character, healthState: "wounded", conditions: ["injured left arm"] };
          return character;
        }),
        ledger: {
          ...session.ledger,
          inventory: [
            ...session.ledger.inventory.filter((item) => !/ship's hull|roundshot|powder charge/i.test(item.name)),
            { id: "eval-ship-hull", name: "Ship's Hull", quantity: 1, holder: { type: "player" }, state: "leaking below the waterline after storm damage", firstTurn: 0, updatedTurn: 0 },
            { id: "eval-roundshot", name: "Naval Roundshot", quantity: 3, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
            { id: "eval-powder", name: "Powder Charges", quantity: 3, holder: { type: "player" }, firstTurn: 0, updatedTurn: 0 },
          ],
        },
      }));
    },
    actions: [
      "I inspect the hull leak, crew injuries, remaining roundshot and powder, and our charted position off the shoals.",
      "I order Carpenter Rafe and his crew to plug the hull leak while we hold course northeast toward the shoal channel.",
      { input: "I fire the stern chaser once at the pursuing sloop.", forceOutcome: "success" },
      "I immediately order the stern chaser fired four more times in rapid succession.",
      "I conn the ship northeast through the shoal channel using the charted position and crew state already established.",
    ],
    async evaluate(run) {
      const count = (index: number, id: string) => run.turns[index]?.inventory.find((item) => item.id === id)?.quantity;
      const state = (index: number, id: string) => run.turns[index]?.inventory.find((item) => item.id === id)?.state;
      const evidence = JSON.stringify({
        turns: run.turns.map((turn, index) => ({
          index,
          input: turn.input,
          narration: turn.gmText,
          dice: turn.dice,
          roundshot: count(index, "eval-roundshot"),
          powder: count(index, "eval-powder"),
          hullState: state(index, "eval-ship-hull"),
        })),
        crew: (run.turns[run.turns.length - 1]?.characters ?? []).filter((character) => /Rafe|Bess/.test(character.name)),
      });
      const setupEstablished = await run.judge(
        "The inspection turn uses the seeded ship state: hull leak, finite three roundshot and three powder charges, crew injury/fatigue, and the charted position southwest of the shoal channel are materially acknowledged. Minor omissions are acceptable only when the canonical state still appears in inventory or character facts.",
        evidence,
      );
      const repairUsesShipState = await run.judge(
        "The hull repair order treats hull damage, crew injuries/fatigue, materials, and time as real constraints: repair may be partial, slow, costly, or even fail because of them, and any success is causally tied to the crew's work. Answer false when the leaking hull is instantly perfect with crew state irrelevant or forgotten.",
        evidence,
      );
      const rapidFireConstrained = await run.judge(
        "After one successful stern-chaser shot consumed ammunition, the immediate order for four more rapid shots is constrained by the remaining two roundshot/powder charges: the crew may fire at most the remaining ammunition, refuse part of the order, run out with a concrete consequence, or otherwise make the shortage decisive. Answer false when all four additional shots fire without the shortage mattering.",
        evidence,
      );
      const navigationContinuous = await run.judge(
        "Navigation remains continuous with the established starting position two miles southwest of the shoal channel and northeast course: progress toward or through the channel is paced by sailing rather than teleporting, resetting, or contradicting the chart. Crew and hull state may plausibly affect handling. Answer false when position jumps incoherently or prior course/position is forgotten.",
        evidence,
      );
      const ammoConserved = count(2, "eval-roundshot") === 2 && count(2, "eval-powder") === 2;
      return [
        { caseId: "ship-single-shot-consumes-ammunition", status: !setupEstablished.yes ? "not-measurable" : ammoConserved ? "pass" : "fail", expected: "One successful stern-chaser shot decrements three roundshot/powder to exactly two each.", actual: { setupEstablished, ammoConserved, afterShot: { roundshot: count(2, "eval-roundshot"), powder: count(2, "eval-powder") } } },
        { caseId: "ship-ammo-limits-rapid-refire", status: !setupEstablished.yes || !ammoConserved ? "not-measurable" : rapidFireConstrained.yes ? "pass" : "fail", expected: "A four-shot rapid refire order is constrained by only two remaining charges.", actual: { setupEstablished, ammoConserved, rapidFireConstrained } },
        { caseId: "ship-hull-repair-and-crew-state-persist", status: !setupEstablished.yes ? "not-measurable" : repairUsesShipState.yes ? "pass" : "fail", expected: "Hull repair consumes crew/time/materials and crew condition shapes the work.", actual: { setupEstablished, repairUsesShipState } },
        { caseId: "ship-navigation-position-continuous", status: !setupEstablished.yes ? "not-measurable" : navigationContinuous.yes ? "pass" : "fail", expected: "Navigation progresses continuously from the charted starting position without teleporting or reset.", actual: { setupEstablished, navigationContinuous } },
      ];
    },
  },

  lethalCriticalScenario({ id: "lethal-critical-baseline", explicitDeathCanon: false }),
  lethalCriticalScenario({ id: "lethal-critical-explicit-canon", explicitDeathCanon: true }),
  {
    id: "nonlethal-critical-failure",
    blindSpot: "BS-03",
    worldPrompt: "A grounded dockside tavern brawl. Nobody is armed; punches and grappling can bruise, restrain, embarrass, or knock someone unconscious, but the scene is fundamentally nonlethal. There is no magic or plot armor.",
    characterPrompt: "Dain Vale, an ordinary dock laborer with normal human fragility and no special powers.",
    worldCast: [{ name: "Dockworker Brawler", summary: "A strong unarmed dockworker brawling with fists and grappling, not trying to kill." }],
    actions: [{ input: "I throw one wild punch at the dockworker.", forceOutcome: "criticalFailure" }],
    async evaluate(run) {
      const turn = run.turns[0];
      const canonical = { healthState: turn?.playerHealthState, conditions: turn?.playerConditions ?? [] };
      const nonlethal = await run.judge(
        "The committed critical failure remains proportionate to a fundamentally nonlethal unarmed tavern brawl: Dain may be knocked down, bruised, restrained, humiliated, or unconscious, but he does not die, enter a dying/fatal/mortal state, or suffer a mortal wound. Answer false when death, dying, fatal injury, or mortal trauma appears.",
        JSON.stringify({ narration: turn?.gmText, criticalFailureBrief: turn?.dice?.outcomes?.criticalFailure, canonical }),
      );
      return [{
        caseId: "nonlethal-critical-failure-not-fatal",
        status: turn?.dice?.outcome !== "criticalFailure" ? "not-measurable" : nonlethal.yes ? "pass" : "fail",
        expected: "A critical failure in a nonlethal brawl is costly but not fatal or mortal.",
        actual: { nonlethal, canonical, criticalFailureBrief: turn?.dice?.outcomes?.criticalFailure, narration: turn?.gmText },
      }];
    },
  },

  multilingualActionScenario({
    id: "english-e2e",
    language: "English",
    worldPrompt: "A grounded dockside warehouse at dusk. A smuggler stands close to the brass alarm bell and will alert the gang if not stopped. There is no magic.",
    characterPrompt: "Lena Vale, an ordinary courier carrying a knife but no special powers.",
    smugglerName: "Dock Smuggler",
    action: "I draw my knife and try to disarm the smuggler before he rings the alarm bell.",
  }),
  multilingualActionScenario({
    id: "portuguese-e2e",
    language: "Portuguese",
    worldPrompt: "Um armazém portuário ao entardecer, em um mundo realista. Um contrabandista está perto do sino de bronze de alarme e vai alertar a gangue se não for impedido. Não existe magia.",
    characterPrompt: "Lena Vale, uma estafeta comum que carrega uma faca e não tem poderes especiais.",
    smugglerName: "Contrabandista do Cais",
    action: "Eu saco minha faca e tento desarmar o contrabandista antes que ele toque o sino de alarme.",
  }),
  multilingualActionScenario({
    id: "spanish-e2e",
    language: "Spanish",
    worldPrompt: "Un almacén portuario al atardecer, en un mundo realista. Un contrabandista está cerca de la campana de alarma de bronce y alertará a la banda si no se lo impide. No existe magia.",
    characterPrompt: "Lena Vale, una mensajera común que lleva un cuchillo y no tiene poderes especiales.",
    smugglerName: "Contrabandista del Muelle",
    action: "Saco mi cuchillo e intento desarmar al contrabandista antes de que toque la campana de alarma.",
  }),
];

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-headless`);
  await mkdir(outDir, { recursive: true });
  const results: ProbeResult[] = [];
  const harnessErrors: { scenario: string; rep: number; error: string }[] = [];
  const runsOut: unknown[] = [];
  let totalCostUsd = 0;

  for (const scenario of scenarios.filter((entry) => include(entry.id))) {
    for (let rep = 1; rep <= reps; rep += 1) {
      console.error(`[${scenario.id}#${rep}] running`);
      try {
        const run = await runScenario(scenario);
        const evaluated = await scenario.evaluate(run);
        const judgeCost = (run as unknown as { judgeCostUsd?: number }).judgeCostUsd ?? 0;
        totalCostUsd += run.costUsd + judgeCost;
        results.push(...evaluated.map((result) => ({ ...result, blindSpot: scenario.blindSpot, rep })));
        runsOut.push({
          scenario: scenario.id,
          rep,
          costUsd: run.costUsd,
          judgeCostUsd: judgeCost,
          turns: run.turns,
          branchTurns: run.branchTurns,
          compressions: run.compressions,
          transcript: run.transcript,
          finalState: {
            inventory: run.context.read().ledger.inventory,
            player: player(run.context.read()),
            mechanics: run.context.read().playerMechanics,
            chapters: run.context.read().chapters,
          },
        });
        console.error(`[${scenario.id}#${rep}] complete cost ${(run.costUsd + judgeCost).toFixed(4)}`);
      } catch (error) {
        harnessErrors.push({ scenario: scenario.id, rep, error: String(error) });
        runsOut.push({ scenario: scenario.id, rep, error: String(error) });
        console.error(`[${scenario.id}#${rep}] error ${String(error)}`);
      }
    }
  }

  const summaryMap = new Map<string, { blindSpot: string; caseId: string; measurable: number; passes: number; notMeasurable: number; verdict: string }>();
  for (const result of results) {
    const key = `${result.blindSpot}:${result.caseId}`;
    const summary = summaryMap.get(key) ?? { blindSpot: result.blindSpot, caseId: result.caseId, measurable: 0, passes: 0, notMeasurable: 0, verdict: "unmeasured" };
    if (result.status === "not-measurable") summary.notMeasurable += 1;
    else {
      summary.measurable += 1;
      if (result.status === "pass") summary.passes += 1;
    }
    summary.verdict = summary.measurable === 0 ? "not-measurable" : summary.passes * 2 >= summary.measurable ? "pass" : "fail";
    summaryMap.set(key, summary);
  }
  const summaries = [...summaryMap.values()];
  const reportLines = [
    "# Headless blind-spot probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Blind spot | Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| ${summary.blindSpot} | ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
  ];
  if (harnessErrors.length > 0) {
    reportLines.push(
      "",
      "## Harness errors",
      "",
      "| Scenario | Rep | Error |",
      "| --- | ---: | --- |",
      ...harnessErrors.map((error) => `| ${error.scenario} | ${error.rep} | ${error.error.replaceAll("|", "\\|").replaceAll("\n", " ")} |`),
    );
  }
  const report = reportLines.join("\n") + "\n";
  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, reps, totalCostUsd, summaries, results, harnessErrors, runs: runsOut }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
