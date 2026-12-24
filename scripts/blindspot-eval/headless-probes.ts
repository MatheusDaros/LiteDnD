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
  bakedInput: string;
  dice?: {
    outcome: string;
    canonicalIntent: string;
    components: { label: string; difficultyClass: number; advantage: string }[];
  };
  gmText: string;
  inventory: GameSession["ledger"]["inventory"];
  playerHealthState?: string;
  playerConditions: string[];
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
  actions: (string | "compress")[];
  prepare?: (context: HeadlessContext) => void;
  evaluate: (run: ScenarioRun) => Promise<Omit<ProbeResult, "blindSpot" | "rep">[]>;
}

interface ScenarioRun {
  scenario: ScenarioDefinition;
  context: HeadlessContext;
  turns: TurnSnapshot[];
  compressions: { afterTurn: number; mechanics: GameSession["playerMechanics"]; chapters: GameSession["chapters"] }[];
  transcript: string;
  costUsd: number;
  judge: (criterion: string, subject?: string) => Promise<{ yes: boolean; probability: number }>;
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
        components: record.dice.plan.components.map(({ label, difficultyClass, advantage }) => ({ label, difficultyClass, advantage })),
      },
    } : {}),
    gmText: gm?.rawText ?? "",
    inventory: structuredClone(session.ledger.inventory),
    playerHealthState: player(session)?.healthState,
    playerConditions: [...(player(session)?.conditions ?? [])],
    mechanics: structuredClone(session.playerMechanics),
  };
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
      compressions.push({ afterTurn: turns.length, mechanics: structuredClone(context.read().playerMechanics), chapters: structuredClone(context.read().chapters) });
      continue;
    }
    const record = await playHeadlessTurn(context, action);
    turns.push(snapshot(context, action, record));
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
  };
  Object.defineProperty(run, "judgeCostUsd", { get: () => judgeCostUsd });
  return run;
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
];

async function main() {
  const label = argValue("label") ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19) + "Z";
  const outDir = join("scripts/blindspot-eval/results", `${label}-headless`);
  await mkdir(outDir, { recursive: true });
  const results: ProbeResult[] = [];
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
        results.push({ blindSpot: scenario.blindSpot, caseId: "scenario-completes", rep, status: "fail", expected: "scenario completes", actual: null });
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
  const report = [
    "# Headless blind-spot probe results",
    "",
    `Label: ${label}`,
    `Repetitions: ${reps}`,
    `Measured model cost: $${totalCostUsd.toFixed(4)}`,
    "",
    "| Blind spot | Case | Passes/measurable | Not measurable | Verdict |",
    "| --- | --- | ---: | ---: | --- |",
    ...summaries.map((summary) => `| ${summary.blindSpot} | ${summary.caseId} | ${summary.passes}/${summary.measurable} | ${summary.notMeasurable} | ${summary.verdict} |`),
  ].join("\n") + "\n";
  await writeFile(join(outDir, "results.json"), JSON.stringify({ label, reps, totalCostUsd, summaries, results, runs: runsOut }, null, 2));
  await writeFile(join(outDir, "report.md"), report);
  console.log(report);
  console.log(JSON.stringify({ outDir, totalCostUsd, cases: summaries.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
