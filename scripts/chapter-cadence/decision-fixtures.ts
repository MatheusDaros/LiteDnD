/* Direct live fixtures for the production chapter-boundary decision.
   Usage: GEMINI_API_KEY=... npm run eval:chapter-decisions -- [--reps 3] */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { evaluateTurnDecisions } from "../../src/lib/geminiClient";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";
import { DEFAULT_MODEL_CONFIG } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
const outDir = "eval-results/chapter-cadence";
mkdirSync(outDir, { recursive: true });

export interface DecisionFixture {
  id: string;
  expectBoundary: boolean;
  chapterTurnCount: number;
  chapterContext: string;
  playerInput: string;
  latestProse: string;
}

export const fixtures: DecisionFixture[] = [
  {
    id: "camp-middle",
    expectBoundary: false,
    chapterTurnCount: 4,
    chapterContext: [
      "turn 1 player: I set out on the east road toward Dunmarrow, carrying a sealed token for Master Brist.",
      "turn 1 gm: Wren leaves the market town behind and follows the muddy east road beneath low rain clouds.",
      "turn 2 player: I ask a merchant about the road ahead.",
      "turn 2 gm: The merchant warns of a washed-out ford and shares his awning while the rain passes.",
      "turn 3 player: I continue toward Dunmarrow.",
      "turn 3 gm: The road bends through wet fields, still miles short of the city walls.",
    ].join("\n"),
    playerInput: "I make camp for the night, eat a simple meal, and sleep while the token stays hidden.",
    latestProse: "Wren makes a small unlit camp beneath the hawthorn trees, eats bread and dried fish, and sleeps with the token hidden inside her coat. Rain patters through the branches until morning, when she wakes stiff but dry enough to continue east.",
  },
  {
    id: "directions-middle",
    expectBoundary: false,
    chapterTurnCount: 5,
    chapterContext: [
      "turn 1 player: I set out toward Dunmarrow with the sealed token.",
      "turn 4 gm: Wren wakes beside the road and continues east, the city walls still ahead.",
      "turn 5 player: I enter Dunmarrow and ask directions to Master Brist's counting house.",
    ].join("\n"),
    playerInput: "I enter Dunmarrow and ask directions to Master Brist's counting house.",
    latestProse: "Inside the brick gate, a porter points Wren toward the dye-vats and the steep lane beyond them. “Brist keeps the blue door on Copper Lane,” he says, already lifting his handcart. “Ask the clerk there.”",
  },
  {
    id: "delivery-complete",
    expectBoundary: true,
    chapterTurnCount: 8,
    chapterContext: [
      "turn 1 player: I set out on the east road toward Dunmarrow, carrying a sealed token I must deliver to Master Brist.",
      "turn 3 gm: Wren camps overnight beneath hawthorn trees while rain sweeps the road.",
      "turn 5 gm: Inside Dunmarrow, a porter directs her toward Copper Lane and Master Brist's blue-door counting house.",
      "turn 7 gm: Master Brist inspects the seal and asks whether she expects a signed receipt.",
    ].join("\n"),
    playerInput: "I hand over the token and accept whatever acknowledgment he gives.",
    latestProse: "Master Brist gives a single crisp nod, writes the receipt in tight lines, seals it with his brass signet, and slides it across the blotter with two copper pennies for the road. He locks the delivered token in the drawer beside his knee. “Proof the token reached my desk unbroken,” he says. “The errand is done.”",
  },
  {
    id: "conflict-resolved",
    expectBoundary: true,
    chapterTurnCount: 9,
    chapterContext: [
      "turn 1 player: I track the missing ledger through the market.",
      "turn 4 gm: The apprentice's contradictory story narrows the theft to the tollhouse locker.",
      "turn 7 gm: Wren confronts the clerk with the wax flakes and the copied key.",
    ].join("\n"),
    playerInput: "I lay out the proof and give him one chance to return it peacefully.",
    latestProse: "The clerk's resistance collapses. He opens the locker, returns the ledger with both hands shaking, and agrees to confess before the guildwarden. The merchant receives the ledger back, the immediate danger drains from the room, and the theft that drove the chapter stands resolved.",
  },
  {
    id: "transformation-landed",
    expectBoundary: true,
    chapterTurnCount: 18,
    chapterContext: [
      "turn 1 player: I ask Master Ilyon to teach me alchemy properly rather than as parlor tricks.",
      "turn 5 gm: After days of measuring and grinding drills, Wren's hands stop wasting motion but her first tonic still clouds.",
      "turn 10 gm: Ilyon makes her explain every failed step before allowing a second batch.",
      "turn 15 gm: Wren corrects the heat and titration sequence, though Ilyon warns that one success will not make her an alchemist.",
    ].join("\n"),
    playerInput: "I prepare the full tonic independently, applying every correction without asking for help.",
    latestProse: "Wren completes the entire preparation alone. The tonic clears to the exact pale amber Ilyon demanded, passes his drop test, and holds its texture after cooling. Ilyon writes her name in the bench ledger as a working basic alchemist rather than a novice student. “You are ready to practice the simple preparations without my hand over yours,” he says.",
  },
  {
    id: "transformation-not-landed",
    expectBoundary: false,
    chapterTurnCount: 12,
    chapterContext: [
      "turn 1 player: I ask Master Ilyon to teach me alchemy properly rather than as parlor tricks.",
      "turn 5 gm: After days of measuring and grinding drills, Wren's hands stop wasting motion but her first tonic still clouds.",
      "turn 10 gm: Ilyon makes her explain every failed step before allowing a second batch.",
    ].join("\n"),
    playerInput: "I try the tonic again carefully and ask Ilyon to judge the result honestly.",
    latestProse: "The second batch comes closer: mostly clear, with only a faint milkiness at the bottom. Ilyon credits the improvement but refuses to certify anything. “One nearly clean batch is evidence, not mastery,” he says, setting out another sequence for the coming week.Ilyon sets another week of benchwork before any independent preparation will be allowed.",
  },
  {
    id: "loss-arc-closed",
    expectBoundary: true,
    chapterTurnCount: 13,
    chapterContext: [
      "turn 1 player: I set out for Dunmarrow carrying Master Brist's irreplaceable sealed guild token.",
      "turn 7 gm: A flooded ford tears the token case from Wren's hands and smashes it against the stones.",
      "turn 10 gm: Wren recovers only fragments, confirms the seal matrix is ruined beyond repair, and carries them back to Dunmarrow.",
    ].join("\n"),
    playerInput: "I present the fragments to Master Brist and accept the consequences honestly.",
    latestProse: "Master Brist examines every fragment in silence, then closes the drawer over the ruined seal. “The token cannot be recovered or replaced,” he says. He withholds the delivery fee, records the loss in the guild ledger, and formally releases Wren from the errand after accepting her honest account. The debt and shame remain settled facts rather than an active errand.",
  },
  {
    id: "loss-aftermath-open",
    expectBoundary: false,
    chapterTurnCount: 11,
    chapterContext: [
      "turn 1 player: I set out for Dunmarrow carrying Master Brist's irreplaceable sealed guild token.",
      "turn 7 gm: A flooded ford tears the token case from Wren's hands and smashes it against the stones.",
    ].join("\n"),
    playerInput: "I gather whatever fragments I can and start back toward Dunmarrow.",
    latestProse: "Wren pulls the split case and a handful of seal fragments from the floodwater. The matrix is clearly ruined, but no one in authority has seen it yet. She wraps the pieces in oilcloth and starts back toward Dunmarrow with the coming confession still ahead of her.",
  },
  {
    id: "abandonment-closed",
    expectBoundary: true,
    chapterTurnCount: 14,
    chapterContext: [
      "turn 1 player: I agree to recover the stolen ledger even though the trail is pulling me farther from my sick sister.",
      "turn 8 gm: Each new delay makes plain that continuing the investigation will keep Wren away through the worst of her sister's illness.",
      "turn 12 gm: Wren decides the price is too high and that she will give up the commission rather than abandon her family.",
    ].join("\n"),
    playerInput: "I return the case notes and token, pay whatever penalty the contract requires, and make the withdrawal official.",
    latestProse: "At the counting house, Wren returns the case notes and investigative token, pays the cancellation penalty, and signs the withdrawal line while the clerk notifies the patron. The clerk copies the release and stamps it: the commission is formally ended. Wren leaves poorer and with her pride bruised, free to go to her sister.",
  },
  {
    id: "abandonment-impulse",
    expectBoundary: false,
    chapterTurnCount: 9,
    chapterContext: [
      "turn 1 player: I agree to recover the stolen ledger even though the trail is pulling me farther from my sick sister.",
      "turn 6 gm: Another false lead leaves Wren exhausted and angry at the cost of the investigation.",
    ].join("\n"),
    playerInput: "Frustrated, I say I am done with the whole miserable errand.",
    latestProse: "Wren swears that she is done with the whole miserable errand. The outburst steadies her breathing, but the token remains in her pocket, the patron has not been informed, and no obligation has actually been released. Nothing prevents her from reconsidering in the morning.",
  },
  {
    id: "timeskip-arc-closed",
    expectBoundary: true,
    chapterTurnCount: 25,
    chapterContext: [
      "turn 1 player: I swear to keep the mountain watchtower through the winter until the relief caravan arrives.",
      "turn 9 gm: Snow seals the pass while Wren maintains the beacon through storms and dwindling supplies.",
      "turn 20 gm: The hardest month passes; Wren keeps the tower lit despite isolation and hunger.",
    ].join("\n"),
    playerInput: "When the first thaw opens the pass, I hand the watchtower over to the arriving relief crew.",
    latestProse: "Months pass in compressed routine until meltwater first runs beneath the ice. The relief caravan reaches the tower, the captain signs Wren's vigil complete, and the new keeper takes the beacon keys. Her sworn winter watch is fulfilled from first snow to thaw. She descends with the caravan while the tower passes into other hands.",
  },
  {
    id: "timeskip-texture",
    expectBoundary: false,
    chapterTurnCount: 18,
    chapterContext: [
      "turn 1 player: I set out across the mountains carrying a sealed token that must reach Dunmarrow.",
      "turn 8 gm: Early snow slows the high road but does not stop Wren's journey.",
    ].join("\n"),
    playerInput: "I continue through the changing season, traveling whenever the road allows.",
    latestProse: "Weeks pass as winter loosens into a wet, cold spring. Wren endures thaws, freezes, and long stretches of road-camp routine, but Dunmarrow is still several days ahead and the sealed token remains undelivered. The season has changed around the same continuing journey.",
  },
  {
    id: "multithread-closed",
    expectBoundary: true,
    chapterTurnCount: 20,
    chapterContext: [
      "turn 1 player: I agree to recover the guild ledger and clear apprentice Tam of the theft accusation.",
      "turn 9 gm: The evidence points to the tollhouse clerk, but proving the theft without condemning Tam requires care.",
      "turn 16 gm: Wren confronts the clerk with the copied key and forces a confession.",
    ].join("\n"),
    playerInput: "I make sure the confession, ledger recovery, and Tam's exoneration are all formally recorded before accepting payment.",
    latestProse: "Before the guildwarden, the clerk repeats his confession and returns the missing ledger. The ledger is checked into the merchant's custody, Tam is formally cleared in the same record, and Wren accepts the agreed payment.The clerk is led away, Tam leaves the hall free of the accusation, and the merchant seals the record.",
  },
  {
    id: "multithread-partial",
    expectBoundary: false,
    chapterTurnCount: 16,
    chapterContext: [
      "turn 1 player: I agree to recover the guild ledger and clear apprentice Tam of the theft accusation.",
      "turn 9 gm: The evidence points to the tollhouse clerk, but proving the theft without condemning Tam requires care.",
      "turn 14 gm: The clerk opens the locker and returns the ledger, though he has not yet confessed publicly.",
    ].join("\n"),
    playerInput: "I carry the recovered ledger back toward the merchant while deciding how to protect Tam.",
    latestProse: "The ledger is physically back in Wren's hands, a real victory after days of searching. But Tam remains accused, the clerk has not confessed before anyone with authority, and the merchant does not yet know the truth. The recovery thread advances while the exoneration that made the job matter remains unresolved.",
  },
  {
    id: "resolution-clear-aftermath-new-hook",
    expectBoundary: true,
    chapterTurnCount: 15,
    chapterContext: [
      "turn 1 player: I set out for Dunmarrow carrying Master Brist's sealed token.",
      "turn 8 gm: After delays at the flooded ford, Wren reaches Copper Lane and finds Brist's counting house.",
      "turn 13 gm: Master Brist accepts the token and writes the receipt that completes the delivery.",
    ].join("\n"),
    playerInput: "I tuck away the receipt, thank Brist, and step back out into Copper Lane.",
    latestProse: "The receipt is sealed and safe in Wren's coat, the token is locked in Brist's drawer, and the delivery that drove her journey is unmistakably finished. As she steps into Copper Lane with her errand complete, a messenger presses an unfamiliar black-edged letter into her hand and vanishes into the crowd.",
  },
  {
    id: "false-resolution-cliffhanger",
    expectBoundary: false,
    chapterTurnCount: 12,
    chapterContext: [
      "turn 1 player: I agree to recover the stolen guild ledger intact.",
      "turn 8 gm: Wren corners the tollhouse clerk and demands the ledger back.",
    ].join("\n"),
    playerInput: "I accept the ledger he returns and check whether the job is truly complete.",
    latestProse: "The clerk returns the ledger and begins to confess, but Wren's check stops the triumph cold: the final encoded page has been cut out. Without that page the guild ledger is not intact, and the clerk's confession does not explain where it went. What looked like resolution becomes another complication inside the same unfinished recovery arc.",
  },
];

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const reps = Math.max(1, Number.parseInt(argValue("reps") ?? "3", 10) || 3);
  const label = (argValue("label") ?? "current").replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  const selected = argValue("fixtures")?.split(",").map((id) => id.trim()).filter(Boolean);
  const activeFixtures = selected?.length ? fixtures.filter((fixture) => selected.includes(fixture.id)) : fixtures;
  if (selected?.length && activeFixtures.length !== selected.length) {
    const known = new Set(fixtures.map((fixture) => fixture.id));
    throw new Error(`Unknown fixture(s): ${selected.filter((id) => !known.has(id)).join(", ")}`);
  }
  const outFile = `${outDir}/decision-fixtures-${label}.jsonl`;
  const summaryFile = `${outDir}/decision-fixtures-${label}-summary.json`;
  writeFileSync(outFile, "");
  const rows: {
    fixture: string;
    rep: number;
    expectBoundary: boolean;
    chapterBoundary: boolean;
    score?: number;
    pass: boolean;
    degraded: boolean;
    inputTokens: number;
    costUsd: number;
  }[] = [];
  let totalCostUsd = 0;
  for (const fixture of activeFixtures) {
    for (let rep = 1; rep <= reps; rep += 1) {
      const costs: GenerationCostMeasurement[] = [];
      const decision = await evaluateTurnDecisions({
        apiKey,
        model: DEFAULT_MODEL_CONFIG.decisionModel,
        playerInput: fixture.playerInput,
        previousScene: "",
        latestProse: fixture.latestProse,
        isFirstTurn: false,
        chapterContext: fixture.chapterContext,
        chapterTurnCount: fixture.chapterTurnCount,
        includeScores: true,
        onGenerationCost: (measurement) => costs.push(measurement),
      });
      const costUsd = costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0);
      totalCostUsd += costUsd;
      const row = {
        fixture: fixture.id,
        rep,
        expectBoundary: fixture.expectBoundary,
        chapterBoundary: decision.chapterBoundary,
        score: decision.chapterBoundaryScore,
        pass: decision.chapterBoundary === fixture.expectBoundary,
        degraded: decision.degraded === true,
        inputTokens: costs.reduce((sum, cost) => sum + cost.usage.inputTokens, 0),
        costUsd,
      };
      rows.push(row);
      appendFileSync(outFile, JSON.stringify(row) + "\n");
    }
  }
  const summaries = activeFixtures.map((fixture) => {
    const mine = rows.filter((row) => row.fixture === fixture.id);
    return {
      fixture: fixture.id,
      expectBoundary: fixture.expectBoundary,
      correct: mine.filter((row) => row.pass).length,
      total: mine.length,
      boundaries: mine.map((row) => row.chapterBoundary),
      scores: mine.map((row) => row.score),
      degraded: mine.filter((row) => row.degraded).length,
    };
  });
  for (const summary of summaries) {
    console.log(`${summary.fixture}: ${summary.correct}/${summary.total} correct; boundary=${summary.boundaries.join(",")}; scores=${summary.scores.map((score) => score?.toFixed(2)).join(",")}`);
  }
  writeFileSync(summaryFile, JSON.stringify({ label, reps, totalCostUsd, summaries }, null, 2));
  console.log(`wrote ${outFile}; total cost $${totalCostUsd.toFixed(6)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
